export type SensitivityName = 'strict' | 'balanced' | 'lenient';

export interface Settings {
  enabled: boolean;
  sensitivity: SensitivityName;
  watchViewers: boolean;
  /** Lock Windows after this many minutes with nobody in front of the camera. 0 = never. */
  lockAfterMin: number;
  openAtLogin: boolean;
  /** Show explanatory text on the black screen. Off = a minimal dim mark that tells an onlooker nothing. */
  overlayMessages: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  enabled: true,
  sensitivity: 'strict',
  watchViewers: true,
  lockAfterMin: 0,
  openAtLogin: false,
  overlayMessages: true
};

/** Per-sensitivity limits. `reveal` = consecutive good frames needed to un-hide. */
export const SENS: Record<SensitivityName, { headDeg: number; gaze: number; reveal: number }> = {
  strict: { headDeg: 15, gaze: 0.5, reveal: 6 },
  balanced: { headDeg: 25, gaze: 0.65, reveal: 4 },
  lenient: { headDeg: 40, gaze: 0.8, reveal: 3 }
};

/** What the sensor extracts from one camera frame. No pixels ever leave the sensor. */
export interface Observation {
  /** Faces found in the frame. */
  faces: number;
  /** False if the primary face has no usable pose (treated as looking away). */
  poseKnown: boolean;
  /** Head angles in degrees from the face forward-vector (0 = facing the camera). */
  yaw: number;
  pitch: number;
  /** Eye direction from blendshapes, roughly -1..1 (0 = straight ahead). */
  gazeX: number;
  gazeY: number;
  /** Eyes closed: gaze is unreliable this frame. */
  blink: boolean;
  /** Other faces that are big enough and turned toward the screen. */
  extraViewers: number;
}

export type Reason =
  | 'off' | 'starting' | 'clear' | 'lookingAway' | 'noFace'
  | 'extraViewer' | 'blind' | 'cameraLost' | 'paused';

export const REASON_LABEL: Record<Reason, string> = {
  off: 'PROTECTION OFF',
  starting: 'WARMING UP',
  clear: 'ONLY YOU ARE LOOKING',
  lookingAway: 'YOU LOOKED AWAY',
  noFace: 'NO FACE IN FRAME',
  extraViewer: 'SECOND VIEWER',
  blind: 'DETECTOR BLIND',
  cameraLost: 'CAMERA LOST',
  paused: 'PAUSED'
};

export interface Tuning {
  fps: number;
  /** false = the sensor may skip inference on frames where nothing moved. */
  alwaysDetect: boolean;
  /** With alwaysDetect=false, still run inference at least this often. */
  maxGapMs: number;
}

export type Tier = 'active' | 'calm' | 'away';

export interface Verdict {
  shielded: boolean;
  reason: Reason;
  /** Shield state or reason changed since the previous verdict. */
  changed: boolean;
  /** Absence timer expired: lock the workstation (fires once per absence). */
  lockNow: boolean;
}

export interface Telemetry {
  yawDev: number;
  pitchDev: number;
  gazeDev: number;
  tier: Tier;
}

/** Which black screen to show. */
export type Scene = 'plain' | 'hidden' | 'sideeye' | 'fault';

export function sceneFor(reason: Reason, messages: boolean): Scene {
  if (!messages) return 'plain';
  switch (reason) {
    case 'extraViewer': return 'sideeye';
    case 'cameraLost':
    case 'blind': return 'fault';
    default: return 'hidden';   // lookingAway, noFace, starting
  }
}
