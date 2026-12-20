import test from 'node:test';
import assert from 'node:assert/strict';
import { buildObservation, faceArea, forwardAngles, gazeFromBlendshapes, type RawFace } from '../src/core/features';

/** Column-major 4x4 from a rotation about Y (yaw) then X (pitch), optional uniform scale. */
function rot(yawDeg: number, pitchDeg = 0, scale = 1, flipZ = false): number[] {
  const y = (yawDeg * Math.PI) / 180, p = (pitchDeg * Math.PI) / 180;
  const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p);
  const Ry = [[cy, 0, sy], [0, 1, 0], [-sy, 0, cy]];
  const Rx = [[1, 0, 0], [0, cp, -sp], [0, sp, cp]];
  const R = Ry.map((row, i) => [0, 1, 2].map(j => row[0]! * Rx[0]![j]! + row[1]! * Rx[1]![j]! + row[2]! * Rx[2]![j]!));
  const m = new Array(16).fill(0);
  for (let c = 0; c < 3; c++) for (let r = 0; r < 3; r++) m[c * 4 + r] = R[r]![c]! * scale;
  if (flipZ) { m[8] = -m[8]!; m[9] = -m[9]!; m[10] = -m[10]!; }
  m[15] = 1;
  return m;
}

const box = (cx: number, cy: number, w: number, h = w) =>
  [{ x: cx - w / 2, y: cy - h / 2 }, { x: cx + w / 2, y: cy + h / 2 }, { x: cx, y: cy }];

test('forwardAngles: identity is facing the camera', () => {
  const a = forwardAngles(rot(0))!;
  assert.ok(Math.abs(a.yaw) < 1e-9 && Math.abs(a.pitch) < 1e-9);
});

test('forwardAngles recovers yaw and pitch magnitudes', () => {
  assert.ok(Math.abs(Math.abs(forwardAngles(rot(30))!.yaw) - 30) < 1e-6);
  assert.ok(Math.abs(Math.abs(forwardAngles(rot(0, 20))!.pitch) - 20) < 1e-6);
});

test('forwardAngles is immune to the +Z / -Z convention and to scale', () => {
  const a = forwardAngles(rot(0, 0, 1, true))!;
  assert.ok(Math.abs(a.yaw) < 1e-9 && Math.abs(a.pitch) < 1e-9);
  const b = forwardAngles(rot(25, 0, 3.7, true))!;
  assert.ok(Math.abs(Math.abs(b.yaw) - 25) < 1e-6);
});

test('forwardAngles rejects garbage', () => {
  assert.equal(forwardAngles([]), null);
  assert.equal(forwardAngles(new Array(16).fill(NaN)), null);
  assert.equal(forwardAngles(new Array(16).fill(0)), null);
});

test('forwardAngles at profile is ~90', () => {
  assert.ok(Math.abs(forwardAngles(rot(89))!.yaw) > 85);
});

test('gaze: both eyes toward the same side add up; blink flag', () => {
  const g = gazeFromBlendshapes([
    { categoryName: 'eyeLookOutLeft', score: 0.6 }, { categoryName: 'eyeLookInRight', score: 0.6 },
    { categoryName: 'eyeBlinkLeft', score: 0.1 }, { categoryName: 'eyeBlinkRight', score: 0.1 }
  ]);
  assert.ok(Math.abs(g.gazeX - 0.6) < 1e-9);
  assert.equal(g.blink, false);
  const opposite = gazeFromBlendshapes([
    { categoryName: 'eyeLookOutLeft', score: 0.6 }, { categoryName: 'eyeLookOutRight', score: 0.6 }
  ]);
  assert.ok(Math.abs(opposite.gazeX) < 1e-9, 'diverging eyes cancel');
  assert.equal(gazeFromBlendshapes([{ categoryName: 'eyeBlinkLeft', score: 0.9 }, { categoryName: 'eyeBlinkRight', score: 0.8 }]).blink, true);
  assert.deepEqual(gazeFromBlendshapes(undefined), { gazeX: 0, gazeY: 0, blink: false });
});

test('faceArea', () => {
  assert.ok(Math.abs(faceArea(box(0.5, 0.5, 0.4, 0.5)) - 0.2) < 1e-9);
  assert.equal(faceArea([]), 0);
});

const owner: RawFace = { landmarks: box(0.5, 0.5, 0.4, 0.5), matrix: rot(0) };

test('no faces', () => {
  const o = buildObservation([]);
  assert.equal(o.faces, 0);
  assert.equal(o.poseKnown, false);
});

test('single face is the primary', () => {
  const o = buildObservation([owner]);
  assert.equal(o.faces, 1);
  assert.equal(o.extraViewers, 0);
  assert.equal(o.poseKnown, true);
});

test('largest face is primary regardless of order', () => {
  const small: RawFace = { landmarks: box(0.8, 0.3, 0.1), matrix: rot(0) };
  const o = buildObservation([small, { ...owner, matrix: rot(33) }]);
  assert.ok(Math.abs(Math.abs(o.yaw) - 33) < 1e-6);
  assert.equal(o.extraViewers, 1);
});

test('second face facing the screen counts; side-on passer-by does not', () => {
  const facing: RawFace = { landmarks: box(0.8, 0.3, 0.12), matrix: rot(10) };
  const sideOn: RawFace = { landmarks: box(0.8, 0.3, 0.12), matrix: rot(80) };
  assert.equal(buildObservation([owner, facing]).extraViewers, 1);
  assert.equal(buildObservation([owner, sideOn]).extraViewers, 0);
});

test('tiny specks are ignored, unknown-pose second face counts (fail closed)', () => {
  const speck: RawFace = { landmarks: box(0.9, 0.1, 0.02), matrix: rot(0) };
  assert.equal(buildObservation([owner, speck]).extraViewers, 0);
  const noPose: RawFace = { landmarks: box(0.8, 0.3, 0.12) };
  assert.equal(buildObservation([owner, noPose]).extraViewers, 1);
});

test('primary with no matrix is poseKnown=false', () => {
  assert.equal(buildObservation([{ landmarks: box(0.5, 0.5, 0.4) }]).poseKnown, false);
});
