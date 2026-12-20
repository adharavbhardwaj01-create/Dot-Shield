import type { Observation } from './types';

const DEG = 180 / Math.PI;

export interface RawFace {
  /** Normalised landmarks (x,y in 0..1). */
  landmarks: { x: number; y: number }[];
  /** 4x4 face->camera transform, column-major (MediaPipe facialTransformationMatrix). */
  matrix?: ArrayLike<number>;
  blend?: { categoryName: string; score: number }[];
}

/**
 * Head angles from the face's forward vector (3rd column of the rotation part).
 * Using |z| makes this immune to the +Z/-Z convention of the canonical face model:
 * a face looking at the camera is (0,0) either way. Uniform scale cancels in the normalisation.
 */
export function forwardAngles(m: ArrayLike<number>): { yaw: number; pitch: number } | null {
  if (m.length < 11) return null;
  const x = m[8] as number, y = m[9] as number, z = m[10] as number;
  const len = Math.hypot(x, y, z);
  if (!Number.isFinite(len) || len < 1e-6) return null;
  return {
    yaw: Math.atan2(x / len, Math.abs(z) / len) * DEG,
    pitch: Math.atan2(y / len, Math.abs(z) / len) * DEG
  };
}

/** Eye direction + blink from the 52 ARKit-style blendshapes. */
export function gazeFromBlendshapes(cats: { categoryName: string; score: number }[] | undefined) {
  const g = new Map<string, number>();
  for (const c of cats ?? []) g.set(c.categoryName, c.score);
  const v = (k: string) => g.get(k) ?? 0;
  const gazeX = ((v('eyeLookOutLeft') - v('eyeLookInLeft')) + (v('eyeLookInRight') - v('eyeLookOutRight'))) / 2;
  const gazeY = ((v('eyeLookUpLeft') + v('eyeLookUpRight')) - (v('eyeLookDownLeft') + v('eyeLookDownRight'))) / 2;
  const blink = (v('eyeBlinkLeft') + v('eyeBlinkRight')) / 2 > 0.5;
  return { gazeX, gazeY, blink };
}

export function faceArea(lm: { x: number; y: number }[]): number {
  if (lm.length === 0) return 0;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of lm) {
    if (p.x < x0) x0 = p.x; if (p.x > x1) x1 = p.x;
    if (p.y < y0) y0 = p.y; if (p.y > y1) y1 = p.y;
  }
  return (x1 - x0) * (y1 - y0);
}

export const EXTRA_MIN_ABS_AREA = 0.0008;
export const EXTRA_MIN_REL_AREA = 0.04;
export const EXTRA_MAX_YAW = 65;

export function buildObservation(faces: RawFace[]): Observation {
  if (faces.length === 0) {
    return { faces: 0, poseKnown: false, yaw: 0, pitch: 0, gazeX: 0, gazeY: 0, blink: false, extraViewers: 0 };
  }
  const areas = faces.map(f => faceArea(f.landmarks));
  let pi = 0;
  for (let i = 1; i < faces.length; i++) if ((areas[i] as number) > (areas[pi] as number)) pi = i;
  const primary = faces[pi] as RawFace;
  const pArea = areas[pi] as number;

  // A second face only counts if it is big enough to be real AND turned toward the screen.
  // Side-on passers-by are ignored; an unknown pose is treated as looking (fail closed).
  let extras = 0;
  faces.forEach((f, i) => {
    if (i === pi) return;
    const a = areas[i] as number;
    if (a < EXTRA_MIN_ABS_AREA || a < pArea * EXTRA_MIN_REL_AREA) return;
    const ang = f.matrix ? forwardAngles(f.matrix) : null;
    if (ang === null || Math.abs(ang.yaw) < EXTRA_MAX_YAW) extras++;
  });

  const ang = primary.matrix ? forwardAngles(primary.matrix) : null;
  const gz = gazeFromBlendshapes(primary.blend);
  return {
    faces: faces.length,
    poseKnown: ang !== null,
    yaw: ang?.yaw ?? 0,
    pitch: ang?.pitch ?? 0,
    gazeX: gz.gazeX,
    gazeY: gz.gazeY,
    blink: gz.blink,
    extraViewers: extras
  };
}
