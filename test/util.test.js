import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clampInt } from '../public/src/util.js';

// clampInt hardens the debug `advance(n)` hook against unbounded/garbage input
// (a huge or NaN n could otherwise freeze the tab / flood the GPU queue).
test('clampInt clamps, truncates and sanitizes its input', () => {
  assert.equal(clampInt(50, 0, 100000), 50);
  assert.equal(clampInt(-5, 0, 100000), 0);
  assert.equal(clampInt(1e12, 0, 100000), 100000);
  assert.equal(clampInt(3.9, 0, 100000), 3);
  assert.equal(clampInt('42', 0, 100000), 42);
  assert.equal(clampInt(NaN, 0, 100000), 0);
  assert.equal(clampInt(Infinity, 0, 100000), 0);
  assert.equal(clampInt(-Infinity, 0, 100000), 0);
  assert.equal(clampInt(undefined, 0, 100000), 0);
  assert.equal(clampInt('not a number', 0, 100000), 0);
});
