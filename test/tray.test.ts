import test from 'node:test';
import assert from 'node:assert/strict';
import { renderTrayBitmap } from '../src/main/tray-icon';

test('tray bitmap: size, transparent corners, opaque centre', () => {
  const b = renderTrayBitmap(32, { fg: [255, 255, 255], centerRed: false });
  assert.equal(b.length, 32 * 32 * 4);
  assert.equal(b[3], 0);                                  // corner alpha
  const c = (16 * 32 + 16) * 4;
  assert.equal(b[c + 3], 255);                            // centre is inside the middle dot
  assert.deepEqual([b[c + 2], b[c + 1], b[c]], [255, 255, 255]);
});

test('tray bitmap: red centre when shielding, other dots unchanged', () => {
  const b = renderTrayBitmap(32, { fg: [255, 255, 255], centerRed: true });
  const c = (16 * 32 + 16) * 4;
  assert.deepEqual([b[c + 2], b[c + 1], b[c]], [215, 25, 33]);
  const left = (16 * 32 + Math.round(16 - 32 * 0.28)) * 4;
  assert.deepEqual([b[left + 2], b[left + 1], b[left]], [255, 255, 255]);
});
