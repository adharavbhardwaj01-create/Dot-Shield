import type { Observation, Reason, Scene, Settings, Tuning } from './types';

export type CameraState = 'idle' | 'starting' | 'running' | 'denied' | 'missing' | 'busy' | 'model' | 'error';

export interface SensorReady {
  ok: boolean;
  reason?: 'denied' | 'missing' | 'busy' | 'model' | 'error';
  virtual?: boolean;
}

/** Exposed to the hidden sensor window (window.sensorApi). */
export interface SensorApi {
  onStart(cb: () => void): void;
  onStop(cb: () => void): void;
  onTuning(cb: (t: Tuning) => void): void;
  ready(r: SensorReady): void;
  obs(o: Observation): void;
  beat(): void;
  fail(msg: string): void;
}

export interface UiState {
  settings: Settings;
  camera: CameraState;
  shielded: boolean;
  paused: boolean;
  reason: Reason;
  word: string;
  subtitle: string;
  yawDev: number;
  pitchDev: number;
  gazeDev: number;
  tier: string;
  fps: number;
  virtualCam: boolean;
  limitDeg: number;
  gazeLimit: number;
}

export type UiAction = 'recalibrate' | 'pause' | 'quit' | 'camera-settings';

/** Exposed to the tray popover (window.uiApi). */
export interface UiApi {
  onState(cb: (s: UiState) => void): void;
  get(): Promise<UiState>;
  set(patch: Partial<Settings>): void;
  act(a: UiAction): void;
  /** Tell the main process how tall the content is so the window can fit it. */
  resize(h: number): void;
}

/** Exposed to the black overlay windows (window.overlayApi). */
export interface OverlayApi {
  onScene(cb: (s: Scene) => void): void;
}
