import test from 'node:test';
import assert from 'node:assert/strict';
import { sceneFor } from '../src/core/types';

test('second viewer gets the side-eye screen', () => assert.equal(sceneFor('extraViewer', true), 'sideeye'));
test('looking away / no face / warming up get the hidden screen', () => {
  for (const r of ['lookingAway', 'noFace', 'starting'] as const) assert.equal(sceneFor(r, true), 'hidden');
});
test('camera problems get the fault screen', () => {
  assert.equal(sceneFor('cameraLost', true), 'fault');
  assert.equal(sceneFor('blind', true), 'fault');
});
test('messages off: always the minimal screen, whatever the reason', () => {
  for (const r of ['extraViewer', 'lookingAway', 'noFace', 'cameraLost'] as const) assert.equal(sceneFor(r, false), 'plain');
});
