import { FaceLandmarker, FilesetResolver, type FaceLandmarkerResult } from '@mediapipe/tasks-vision';
import { buildObservation, type RawFace } from '../core/features';
import type { Tuning } from '../core/types';
import '../core/global.d';

/**
 * Hidden window: camera -> motion gate -> MediaPipe FaceLandmarker -> small Observation -> main process.
 * Frames stay in this process's memory; nothing is written anywhere and the session blocks all network.
 */

const VIRTUAL_CAM = /virtual|obs|snap camera|manycam|droidcam|nvidia broadcast|xsplit|camo|epoccam|iriun|streamlabs|mmhmm|vcam/i;
const MODEL = 'app://local/models/face_landmarker.task';
const WASM = 'app://local/wasm';

const api = window.sensorApi;
const video = document.getElementById('v') as HTMLVideoElement;
const probe = document.createElement('canvas');
probe.width = 64; probe.height = 48;
const pctx = probe.getContext('2d', { willReadFrequently: true }) as CanvasRenderingContext2D;

let landmarker: FaceLandmarker | null = null;
let stream: MediaStream | null = null;
let running = false;
let virtual = false;
let timer: number | undefined;
let tuning: Tuning = { fps: 12, alwaysDetect: true, maxGapMs: 0 };
let lastSig: Uint8Array | null = null;
let lastVision = 0;
let lastVideoTime = -1;
let appliedFps = 0;

class Fail extends Error { constructor(public kind: 'denied' | 'missing' | 'busy' | 'model' | 'error', m: string) { super(m); } }

async function createLandmarker(): Promise<FaceLandmarker> {
  const fileset = await FilesetResolver.forVisionTasks(WASM);
  const opts = (delegate: 'GPU' | 'CPU') => ({
    baseOptions: { modelAssetPath: MODEL, delegate },
    runningMode: 'VIDEO' as const,
    numFaces: 3,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
    minFaceDetectionConfidence: 0.5,
    minFacePresenceConfidence: 0.5,
    minTrackingConfidence: 0.5
  });
  try {
    return await FaceLandmarker.createFromOptions(fileset, opts('GPU'));
  } catch {
    return await FaceLandmarker.createFromOptions(fileset, opts('CPU'));
  }
}

const constraints = (deviceId?: string): MediaStreamConstraints => ({
  audio: false,
  video: {
    width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 12, max: 30 },
    ...(deviceId ? { deviceId: { exact: deviceId } } : {})
  }
});

async function openCamera(): Promise<MediaStream> {
  let s: MediaStream;
  try {
    s = await navigator.mediaDevices.getUserMedia(constraints());
  } catch (e) {
    const name = (e as DOMException).name;
    if (name === 'NotAllowedError' || name === 'SecurityError') throw new Fail('denied', name);
    if (name === 'NotFoundError' || name === 'OverconstrainedError') throw new Fail('missing', name);
    if (name === 'NotReadableError' || name === 'AbortError') throw new Fail('busy', name);
    throw new Fail('error', String(e));
  }
  // Labels only exist after permission is granted. Prefer a physical camera: virtual ones can blur or
  // replace the background, which would erase anyone standing behind you.
  const cur = (s.getVideoTracks()[0] as MediaStreamTrack).label;
  virtual = VIRTUAL_CAM.test(cur);
  if (virtual) {
    const devs = (await navigator.mediaDevices.enumerateDevices()).filter(d => d.kind === 'videoinput');
    const phys = devs.find(d => !VIRTUAL_CAM.test(d.label));
    if (phys) {
      s.getTracks().forEach(t => t.stop());
      s = await navigator.mediaDevices.getUserMedia(constraints(phys.deviceId));
      virtual = false;
    }
  }
  return s;
}

async function start(): Promise<void> {
  if (running) return;
  running = true;
  try {
    if (!landmarker) {
      try { landmarker = await createLandmarker(); } catch (e) { throw new Fail('model', String(e)); }
    }
    stream = await openCamera();
    video.srcObject = stream;
    await video.play();
  } catch (e) {
    running = false;
    cleanupStream();
    api.ready({ ok: false, reason: e instanceof Fail ? e.kind : 'error' });
    return;
  }
  lastSig = null; lastVideoTime = -1; lastVision = 0; appliedFps = 0;
  api.ready({ ok: true, virtual });
  applyHardwareFps();
  schedule(0);
}

function cleanupStream(): void {
  stream?.getTracks().forEach(t => t.stop());
  stream = null;
  video.srcObject = null;
}

function stop(): void {
  running = false;
  if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
  cleanupStream();
}

function applyHardwareFps(): void {
  const track = stream?.getVideoTracks()[0];
  if (!track || tuning.fps === appliedFps) return;
  appliedFps = tuning.fps;
  track.applyConstraints({ frameRate: { ideal: tuning.fps, max: Math.max(tuning.fps, 15) } }).catch(() => undefined);
}

function schedule(ms: number): void { timer = window.setTimeout(step, ms); }

function step(): void {
  if (!running) return;
  const t0 = performance.now();
  try { frame(t0); } catch (e) { api.fail(String(e)); }
  schedule(Math.max(0, 1000 / tuning.fps - (performance.now() - t0)));
}

function frame(now: number): void {
  // No new frame from the camera: stay silent. The main process watchdog treats silence as blindness.
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;

  const moved = tuning.alwaysDetect ? true : motion();
  if (tuning.alwaysDetect) lastSig = null;

  if (moved || now - lastVision >= tuning.maxGapMs) {
    lastVision = now;
    api.obs(observe(landmarker as FaceLandmarker, now));
  } else {
    api.beat();
  }
}

function observe(lm: FaceLandmarker, now: number) {
  const r: FaceLandmarkerResult = lm.detectForVideo(video, now);
  const faces: RawFace[] = r.faceLandmarks.map((landmarks, i) => ({
    landmarks,
    matrix: r.facialTransformationMatrixes?.[i]?.data,
    blend: r.faceBlendshapes?.[i]?.categories
  }));
  return buildObservation(faces);
}

/** 32x24 block-luma signature diffed against the previous one: microseconds, no inference. */
function motion(): boolean {
  pctx.drawImage(video, 0, 0, 64, 48);
  const px = pctx.getImageData(0, 0, 64, 48).data;
  const sig = new Uint8Array(32 * 24);
  for (let by = 0; by < 24; by++) {
    for (let bx = 0; bx < 32; bx++) {
      let s = 0;
      for (let dy = 0; dy < 2; dy++) {
        for (let dx = 0; dx < 2; dx++) {
          const i = ((by * 2 + dy) * 64 + bx * 2 + dx) * 4;
          s += ((px[i] as number) * 77 + (px[i + 1] as number) * 150 + (px[i + 2] as number) * 29) >> 8;
        }
      }
      sig[by * 32 + bx] = s >> 2;
    }
  }
  const prev = lastSig;
  lastSig = sig;
  if (!prev) return true;
  let n = 0;
  for (let i = 0; i < sig.length; i++) if (Math.abs((sig[i] as number) - (prev[i] as number)) > 10) n++;
  return n >= 10;
}

api.onStart(() => { void start(); });
api.onStop(stop);
api.onTuning(t => { tuning = t; applyHardwareFps(); });
