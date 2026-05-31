import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const read = (p) => readFileSync(root + p, 'utf8');

test('index.html ships a Content-Security-Policy and referrer policy', () => {
  const html = read('index.html');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /name="referrer"/);
});

test('client source uses no dangerous DOM/eval sinks', () => {
  const files = ['src/main.js', 'src/gpu.js', 'src/render.js', 'src/simulate.js', 'src/buffers.js', 'src/mesh.js', 'src/math.js', 'src/util.js'];
  for (const f of files) {
    const code = read(f);
    assert.doesNotMatch(code, /\binnerHTML\b/, `${f} uses innerHTML`);
    assert.doesNotMatch(code, /\beval\s*\(/, `${f} uses eval()`);
    assert.doesNotMatch(code, /document\.write/, `${f} uses document.write`);
    assert.doesNotMatch(code, /new Function\s*\(/, `${f} uses new Function`);
  }
});

test('debug read-back surface is gated behind the ?debug flag', () => {
  const main = read('src/main.js');
  assert.match(main, /const DEBUG = new URLSearchParams/);
  assert.match(main, /if \(DEBUG\) setupDebug/);
});
