import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Repo layout: app assets live under public/ (the served docroot); tests
// live in test/.
const root = fileURLToPath(new URL('../public/', import.meta.url));
/** @param {string} p */
const read = (p) => readFileSync(root + p, 'utf8');

test('index.html ships a strict Content-Security-Policy and referrer policy',
  () => {
  const html = read('index.html');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /script-src 'self'/);
  assert.match(html, /connect-src 'self'/);
  assert.match(html, /base-uri 'none'/);
  assert.match(html, /name="referrer" content="no-referrer"/);
});

test('client source uses no dangerous DOM/eval sinks', () => {
  const files = [
    'src/main.js', 'src/gpu.js', 'src/render.js', 'src/simulate.js',
    'src/buffers.js', 'src/mesh.js', 'src/math.js', 'src/util.js',
  ];
  for (const f of files) {
    const code = read(f);
    assert.doesNotMatch(code, /\binnerHTML\b/, `${f} uses innerHTML`);
    assert.doesNotMatch(code, /\beval\s*\(/, `${f} uses eval()`);
    assert.doesNotMatch(code, /document\.write/, `${f} uses document.write`);
    assert.doesNotMatch(code, /new Function\s*\(/, `${f} uses new Function`);
  }
});

test('debug read-back surface and COPY_SRC are gated behind the ?debug flag',
  () => {
  const main = read('src/main.js');
  assert.match(main, /const DEBUG = new URLSearchParams/);
  assert.match(main, /if \(DEBUG\) setupDebug/);
  // The read-back-enabling buffer usage must be coupled to the same debug
  // flag.
  assert.match(read('src/buffers.js'), /debug \? GPUBufferUsage\.COPY_SRC/);
});

test('resize() honors the running guard so it never touches a lost GPU ' +
  'device', () => {
  const main = read('src/main.js');
  // The device-loss handler clears `running` precisely to stop operating
  // on a dead device.
  assert.match(main, /device\.lost\.then[\s\S]*?running = false/,
    'device.lost must clear running');
  // resize() is driven by a ResizeObserver that outlives the device, so it
  // must early-return on !running BEFORE any device access
  // (limits/createTexture/writeBuffer), exactly as frame() does - otherwise
  // a resize after device loss calls into a dead device.
  const m = main.match(/function resize\(\)\s*\{([\s\S]*?)\n  \}/);
  assert.ok(m, 'resize() function not found');
  // ignore comment prose when locating real code
  const code = m[1].replace(/\/\/.*$/gm, '');
  const guardIdx = code.search(/if \(!running\)\s*return/);
  const deviceIdx = code.search(/device\./);
  assert.ok(guardIdx !== -1, 'resize() must early-return on !running');
  assert.ok(deviceIdx !== -1 && guardIdx < deviceIdx,
    'the !running guard must precede device access in resize()');
});
