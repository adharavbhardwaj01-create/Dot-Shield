import test from 'node:test';
import assert from 'node:assert/strict';
import { Engine, type EngineConfig } from '../src/core/engine';
import type { Observation } from '../src/core/types';

const good = (o: Partial<Observation> = {}): Observation => ({
  faces: 1, poseKnown: true, yaw: 0, pitch: 0, gazeX: 0, gazeY: 0, blink: false, extraViewers: 0, ...o
});
const mk = (c: Partial<EngineConfig> = {}) =>
  new Engine({ sensitivity: 'strict', watchViewers: true, lockAfterSec: 0, ...c });

/** Arm and feed good frames at 12 fps until revealed. Returns the time of the last frame. */
function reveal(e: Engine, t0 = 0): number {
  e.arm(t0);
  let t = t0;
  for (let i = 0; i < 20 && e.isShielded; i++) { t += 83; e.ingest(good(), t); }
  assert.equal(e.isShielded, false, 'engine should have revealed');
  return t;
}

test('arming fails closed: shielded until verified', () => {
  const e = mk();
  const v = e.arm(0);
  assert.equal(v.shielded, true);
  assert.equal(v.reason, 'starting');
});

test('reveal needs N good frames AND the dwell time', () => {
  const e = mk();
  e.arm(0);
  // 6 good frames at 50 ms: count satisfied at t=300 but dwell (350 ms) is not
  for (let i = 1; i <= 6; i++) assert.equal(e.ingest(good(), i * 50).shielded, true, `frame ${i}`);
  assert.equal(e.ingest(good(), 350).shielded, false);
});

test('one bad frame hides instantly', () => {
  const e = mk();
  const t = reveal(e);
  const v = e.ingest(good({ yaw: 40 }), t + 83);
  assert.equal(v.shielded, true);
  assert.equal(v.reason, 'lookingAway');
});

test('a single good frame after a hide does not reveal', () => {
  const e = mk();
  let t = reveal(e);
  e.ingest(good({ yaw: 40 }), (t += 83));
  assert.equal(e.ingest(good(), (t += 83)).shielded, true);
});

test('no face protects', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.ingest(good({ faces: 0, poseKnown: false }), t + 83).reason, 'noFace');
});

test('unknown pose fails closed', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.ingest(good({ poseKnown: false }), t + 83).shielded, true);
});

test('second viewer protects, unless watching is off', () => {
  const e = mk();
  let t = reveal(e);
  assert.equal(e.ingest(good({ extraViewers: 1 }), (t += 83)).reason, 'extraViewer');
  const e2 = mk({ watchViewers: false });
  t = reveal(e2);
  assert.equal(e2.ingest(good({ extraViewers: 1 }), t + 83).shielded, false);
});

test('sensitivity changes the limit', () => {
  const strict = mk(); const lenient = mk({ sensitivity: 'lenient' });
  const ts = reveal(strict); const tl = reveal(lenient);
  assert.equal(strict.ingest(good({ yaw: 20 }), ts + 83).shielded, true);
  assert.equal(lenient.ingest(good({ yaw: 20 }), tl + 83).shielded, false);
});

test('gaze away hides even with the head facing the screen', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.ingest(good({ gazeX: 0.8 }), t + 83).reason, 'lookingAway');
});

test('blinks do not trigger the gaze check', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.ingest(good({ gazeX: 0.9, blink: true }), t + 83).shielded, false);
});

test('velocity-aware early hide: fast turn hides before the limit, slow drift does not', () => {
  const fast = mk();
  let t = reveal(fast);
  fast.ingest(good({ yaw: 6 }), (t += 83));
  assert.equal(fast.ingest(good({ yaw: 10 }), (t += 83)).shielded, true, '10 deg < 15 deg limit but turning fast');

  const slow = mk();
  t = reveal(slow);
  for (let i = 1; i <= 24; i++) {
    const v = slow.ingest(good({ yaw: (12 * i) / 24 }), (t += 83));   // 0 -> 12 deg over 2 s
    assert.equal(v.shielded, false, `slow frame ${i}`);
  }
});

test('early hide ignores long gaps between frames (motion-gated sampling)', () => {
  const e = mk();
  let t = reveal(e);
  e.ingest(good({ yaw: 2 }), (t += 83));
  assert.equal(e.ingest(good({ yaw: 10 }), (t += 900)).shielded, false);
});

test('neutral pose adapts to you, but never drifts toward accepting a look-away', () => {
  const e = mk();
  let t = reveal(e);
  // 9 deg is 60% of the limit: learn it as your neutral
  for (let i = 0; i < 400; i++) e.ingest(good({ yaw: 9 }), (t += 83));
  assert.ok(Math.abs(e.telemetry(t).yawDev) < 1, 'neutral should have followed to ~9');
  // from there, 9 + 16 = 25 is far off neutral
  assert.equal(e.ingest(good({ yaw: 25 }), (t += 83)).shielded, true);

  const e2 = mk();
  t = reveal(e2);
  for (let i = 0; i < 1000; i++) e2.ingest(good({ yaw: 12 }), (t += 83));   // 80% of limit: never learned
  assert.ok(Math.abs(e2.telemetry(t).yawDev - 12) < 0.01);
  assert.equal(e2.ingest(good({ yaw: 16 }), (t += 83)).shielded, true);
});

test('recalibrate snaps neutral to the current pose', () => {
  const e = mk();
  let t = reveal(e);
  e.ingest(good({ yaw: 12, pitch: 8 }), (t += 83));
  e.recalibrate();
  e.ingest(good({ yaw: 12, pitch: 8 }), (t += 83));
  const tele = e.telemetry(t);
  assert.ok(Math.abs(tele.yawDev) < 0.01 && Math.abs(tele.pitchDev) < 0.01);
});

test('frame stall protects (camera unplugged, process hung)', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.tick(t + 1000).shielded, false);
  const v = e.tick(t + 1600);
  assert.equal(v.shielded, true);
  assert.equal(v.reason, 'cameraLost');
});

test('heartbeats keep the watchdog fed', () => {
  const e = mk();
  let t = reveal(e);
  for (let i = 0; i < 20; i++) { t += 500; e.beat(t); assert.equal(e.tick(t).shielded, false); }
});

test('fault protects', () => {
  const e = mk();
  const t = reveal(e);
  assert.equal(e.fault(t + 10).reason, 'blind');
});

test('pause: unshields, ignores frames, re-arms shielded on expiry', () => {
  const e = mk();
  let t = reveal(e);
  assert.equal(e.pause(t).shielded, false);
  assert.equal(e.ingest(good({ yaw: 90 }), (t += 1000)).shielded, false);
  assert.equal(e.tick(t + 9500).reason, 'starting');
  assert.equal(e.isShielded, true);
});

test('togglePause re-arms immediately', () => {
  const e = mk();
  const t = reveal(e);
  e.pause(t);
  assert.equal(e.togglePause(t + 100).shielded, true);
});

test('disarm never leaves the shield up', () => {
  const e = mk();
  e.arm(0);
  assert.equal(e.disarm().shielded, false);
  assert.equal(e.ingest(good({ faces: 0 }), 100).shielded, false);
});

test('absence lock fires once per absence, and again after you return and leave', () => {
  const e = mk({ lockAfterSec: 60 });
  let t = reveal(e);
  let locks = 0;
  for (let i = 0; i < 100; i++) { t += 1000; if (e.ingest(good({ faces: 0, poseKnown: false }), t).lockNow) locks++; }
  assert.equal(locks, 1);
  for (let i = 0; i < 20; i++) e.ingest(good(), (t += 83));
  for (let i = 0; i < 70; i++) { t += 1000; if (e.ingest(good({ faces: 0, poseKnown: false }), t).lockNow) locks++; }
  assert.equal(locks, 2);
});

test('lock is off by default and never fires when lockAfterSec = 0', () => {
  const e = mk();
  let t = reveal(e);
  for (let i = 0; i < 1000; i++) { t += 1000; assert.equal(e.ingest(good({ faces: 0, poseKnown: false }), t).lockNow, false); }
});

test('efficiency tiers: active -> calm -> away', () => {
  const e = mk();
  let t = reveal(e);
  assert.deepEqual(e.tuning(t), { fps: 12, alwaysDetect: true, maxGapMs: 0 });
  t += 4100;
  assert.equal(e.tier(t), 'calm');
  assert.deepEqual(e.tuning(t), { fps: 5, alwaysDetect: false, maxGapMs: 500 });
  // you leave
  e.ingest(good({ faces: 0, poseKnown: false }), t);
  assert.equal(e.tier(t + 1000), 'active');
  assert.equal(e.tier(t + 8100), 'away');
  assert.equal(e.tuning(t + 8100).fps, 2);
  // you come back: instantly back to full rate
  e.ingest(good(), t + 9000);
  assert.equal(e.tier(t + 9000), 'active');
});

test('shielded is never calm', () => {
  const e = mk();
  e.arm(0);
  assert.equal(e.tier(60_000), 'active');
});
