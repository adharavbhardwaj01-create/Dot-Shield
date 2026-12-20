import { SENS, REASON_LABEL } from './types';
import type { Observation, Reason, SensitivityName, Telemetry, Tier, Tuning, Verdict } from './types';

export interface EngineConfig {
  sensitivity: SensitivityName;
  watchViewers: boolean;
  /** 0 = never lock. */
  lockAfterSec: number;
}

const REVEAL_DWELL_MS = 350;       // minimum time shielded before a reveal is allowed
const STALL_MS = 1500;             // no frames for this long = blind = protect
const CALM_AFTER_MS = 4000;        // visible and unchanged this long -> calm tier
const AWAY_AFTER_MS = 8000;        // nobody in front for this long -> away tier
const PREDICT_S = 0.15;            // look-ahead for velocity-aware early hide
const EARLY_MIN_RATIO = 0.6;       // only consider early hide once 60% of the way to the limit
const EARLY_MIN_SPEED = 1.5;       // limit-fractions per second
const LEARN_BELOW = 0.7;           // learn neutral pose only from clearly-facing frames
const LEARN_RATE = 0.02;

/**
 * Pure decision logic: no timers, no I/O. Time is always passed in, so every behaviour is unit-testable.
 * Safety asymmetry (kept from kv4u/safescreen): ONE bad frame hides; revealing needs several good frames
 * and a dwell. Flicker toward "protected" is an annoyance, flicker toward "visible" is a privacy failure.
 */
export class Engine {
  private cfg: EngineConfig;
  private armed = false;
  private shielded = false;
  private reason: Reason = 'off';
  private dirty = false;
  private lockPending = false;
  private lockLatched = false;
  private pausedUntil: number | null = null;
  private goodStreak = 0;
  private shieldedSince = 0;
  private lastChange = 0;
  private lastFrame = 0;
  private absentSince: number | null = null;
  private neutral = { yaw: 0, pitch: 0, gx: 0, gy: 0 };
  private raw = { yaw: 0, pitch: 0, gx: 0, gy: 0 };
  private tele = { yawDev: 0, pitchDev: 0, gazeDev: 0 };
  private lastRatio = 0;
  private lastRatioT = 0;

  constructor(cfg: EngineConfig) { this.cfg = { ...cfg }; }

  configure(p: Partial<EngineConfig>): void { this.cfg = { ...this.cfg, ...p }; }

  get isShielded(): boolean { return this.shielded; }
  get isArmed(): boolean { return this.armed; }
  get isPaused(): boolean { return this.pausedUntil !== null; }
  get currentReason(): Reason { return this.reason; }
  get reasonLabel(): string { return REASON_LABEL[this.reason]; }
  get limits() { return SENS[this.cfg.sensitivity]; }

  // ---- lifecycle ----

  /** Start protecting. Fails closed: shielded until a face has been seen and verified. */
  arm(now: number): Verdict {
    this.armed = true;
    this.pausedUntil = null;
    this.lastFrame = now;
    this.lastChange = now;
    this.absentSince = null;
    this.lockLatched = false;
    this.lastRatioT = 0;
    this.protect('starting', now);
    return this.verdict();
  }

  /** Stop protecting (camera off, sleep, lock, or user turned it off). Never leaves the shield up. */
  disarm(): Verdict {
    this.armed = false;
    this.pausedUntil = null;
    this.absentSince = null;
    this.setShield(false, 'off');
    return this.verdict();
  }

  beat(now: number): void { this.lastFrame = now; }

  /** Camera or detector reported an error. */
  fault(now: number): Verdict {
    if (!this.armed) return this.verdict();
    this.protect('blind', now);
    return this.verdict();
  }

  pause(now: number, ms = 10_000): Verdict {
    if (!this.armed) return this.verdict();
    this.pausedUntil = now + ms;
    this.setShield(false, 'paused');
    return this.verdict();
  }

  togglePause(now: number): Verdict {
    if (this.pausedUntil !== null) { this.pausedUntil = null; this.lastFrame = now; this.protect('starting', now); return this.verdict(); }
    return this.pause(now);
  }

  recalibrate(): void {
    this.neutral = { ...this.raw };
  }

  // ---- inputs ----

  ingest(o: Observation, now: number): Verdict {
    if (!this.armed) return this.verdict();
    this.lastFrame = now;
    if (this.pausedUntil !== null) {
      if (now < this.pausedUntil) return this.verdict();
      this.pausedUntil = null;
      this.protect('starting', now);   // re-arm: shield until we have seen you again
    }

    const s = this.limits;
    const tol = s.headDeg;
    let bad: Reason | null = null;

    if (o.faces === 0) {
      bad = 'noFace';
      this.lastRatioT = 0;
      if (this.absentSince === null) this.absentSince = now;
    } else {
      this.absentSince = null;
      this.lockLatched = false;
      if (!o.poseKnown) {
        bad = 'lookingAway';
        this.lastRatioT = 0;
      } else {
        this.raw.yaw = o.yaw; this.raw.pitch = o.pitch;
        const yawDev = o.yaw - this.neutral.yaw;
        const pitchDev = o.pitch - this.neutral.pitch;
        this.tele.yawDev = yawDev; this.tele.pitchDev = pitchDev;

        // Eyes: skip on blinks (blendshapes are garbage with closed lids), hold the last value.
        let gx = 0, gy = 0;
        if (!o.blink) {
          this.raw.gx = o.gazeX; this.raw.gy = o.gazeY;
          gx = o.gazeX - this.neutral.gx;
          gy = o.gazeY - this.neutral.gy;
          this.tele.gazeDev = Math.hypot(gx, gy);
        }

        const headRatio = Math.max(Math.abs(yawDev) / tol, Math.abs(pitchDev) / (tol * 0.9));
        const gazeRatio = this.tele.gazeDev / s.gaze;

        // Velocity-aware early hide: a fast turn that WILL cross the limit within ~150 ms hides now.
        let early = false;
        if (this.lastRatioT > 0) {
          const dt = (now - this.lastRatioT) / 1000;
          if (dt >= 0.03 && dt <= 0.5) {
            const v = (headRatio - this.lastRatio) / dt;
            early = headRatio > EARLY_MIN_RATIO && v > EARLY_MIN_SPEED && headRatio + v * PREDICT_S > 1;
          }
        }
        this.lastRatio = headRatio;
        this.lastRatioT = now;

        if (headRatio > 1 || gazeRatio > 1 || early) {
          bad = 'lookingAway';
        } else if (this.cfg.watchViewers && o.extraViewers > 0) {
          bad = 'extraViewer';
        } else if (headRatio < LEARN_BELOW && gazeRatio < LEARN_BELOW) {
          this.neutral.yaw += LEARN_RATE * yawDev;
          this.neutral.pitch += LEARN_RATE * pitchDev;
          if (!o.blink) { this.neutral.gx += LEARN_RATE * gx; this.neutral.gy += LEARN_RATE * gy; }
        }
      }
    }

    this.checkLock(now);

    if (bad !== null) {
      this.protect(bad, now);
    } else {
      this.goodStreak++;
      if (this.shielded && this.goodStreak >= s.reveal && now - this.shieldedSince >= REVEAL_DWELL_MS) {
        this.setShield(false, 'clear');
        this.lastChange = now;
      }
    }
    return this.verdict();
  }

  /** Call ~4x/s. Handles stalls, pause expiry and the absence lock. */
  tick(now: number): Verdict {
    if (!this.armed) return this.verdict();
    if (this.pausedUntil !== null && now >= this.pausedUntil) {
      this.pausedUntil = null;
      this.lastFrame = now;
      this.protect('starting', now);
    }
    if (this.pausedUntil === null && now - this.lastFrame > STALL_MS) this.protect('cameraLost', now);
    this.checkLock(now);
    return this.verdict();
  }

  // ---- outputs ----

  tier(now: number): Tier {
    if (this.absentSince !== null && now - this.absentSince > AWAY_AFTER_MS) return 'away';
    if (!this.shielded && now - this.lastChange > CALM_AFTER_MS) return 'calm';
    return 'active';
  }

  /**
   * Efficiency governor. active: 12 fps, inference every frame. calm: 5 fps, inference only on motion
   * (or every 0.5 s). away: 2 fps, motion-gated, inference at least every second.
   */
  tuning(now: number): Tuning {
    switch (this.tier(now)) {
      case 'away': return { fps: 2, alwaysDetect: false, maxGapMs: 1000 };
      case 'calm': return { fps: 5, alwaysDetect: false, maxGapMs: 500 };
      default: return { fps: 12, alwaysDetect: true, maxGapMs: 0 };
    }
  }

  telemetry(now: number): Telemetry {
    return { ...this.tele, tier: this.tier(now) };
  }

  // ---- internals ----

  private checkLock(now: number): void {
    const sec = this.cfg.lockAfterSec;
    if (sec > 0 && this.absentSince !== null && !this.lockLatched && now - this.absentSince >= sec * 1000) {
      this.lockLatched = true;
      this.lockPending = true;
    }
  }

  private protect(r: Reason, now: number): void {
    this.goodStreak = 0;
    if (!this.shielded) {
      this.shieldedSince = now;
      this.lastChange = now;
    }
    this.setShield(true, r);
  }

  private setShield(on: boolean, r: Reason): void {
    if (this.shielded !== on || this.reason !== r) this.dirty = true;
    this.shielded = on;
    this.reason = r;
  }

  private verdict(): Verdict {
    const v: Verdict = { shielded: this.shielded, reason: this.reason, changed: this.dirty, lockNow: this.lockPending };
    this.dirty = false;
    this.lockPending = false;
    return v;
  }
}
