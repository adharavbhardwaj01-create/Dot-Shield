import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize } from '../src/main/settings';

test('sanitize keeps valid known keys only', () => {
  assert.deepEqual(sanitize({ enabled: false, sensitivity: 'balanced', lockAfterMin: 5, evil: 1 }),
    { enabled: false, sensitivity: 'balanced', lockAfterMin: 5 });
});
test('sanitize drops invalid values and non-objects', () => {
  assert.deepEqual(sanitize({ enabled: 'yes', sensitivity: 'max', lockAfterMin: 7, openAtLogin: 1 }), {});
  assert.deepEqual(sanitize(null), {});
  assert.deepEqual(sanitize('x'), {});
});

test('sanitize accepts overlayMessages as a boolean only', () => {
  assert.deepEqual(sanitize({ overlayMessages: false }), { overlayMessages: false });
  assert.deepEqual(sanitize({ overlayMessages: 'no' }), {});
});
