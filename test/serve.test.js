import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { get } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync }
  from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../', import.meta.url));
const SERVE = join(REPO, 'scripts', 'serve.mjs');

/**
 * @param {number} port
 * @param {string} path
 * @returns {Promise<{status: number,
 *   headers: import('node:http').IncomingHttpHeaders, body: string}>}
 */
function httpGet(port, path) {
  return new Promise((res, rej) => {
    const req = get({ host: '127.0.0.1', port, path }, (r) => {
      let body = '';
      r.on('data', (c) => { body += c; });
      r.on('end', () => res({
        status: r.statusCode ?? 0, headers: r.headers, body,
      }));
    });
    req.on('error', rej);
  });
}

/**
 * Start serve.mjs over `root` on an ephemeral port; resolve once it is ready.
 * @param {string} root
 * @returns {Promise<{child: import('node:child_process').ChildProcess,
 *   port: number}>}
 */
function startServer(root) {
  const env = { ...process.env, SERVE_ROOT: root, PORT: '0',
    HOST: '127.0.0.1' };
  const child = spawn(process.execPath, [SERVE], {
    env, stdio: ['ignore', 'pipe', 'inherit'],
  });
  return new Promise((res, rej) => {
    const out = child.stdout;
    if (!out) { rej(new Error('no stdout')); return; }
    let buf = '';
    out.on('data', (c) => {
      buf += c;
      const m = buf.match(/serving at http:\/\/127\.0\.0\.1:(\d+)\//);
      if (m) res({ child, port: Number(m[1]) });
    });
    child.on('error', rej);
    child.on('exit', (code) => rej(new Error('server exited: ' + code)));
  });
}

// The static server roots at one directory; a symlink inside it must never
// let a request read a file outside that directory (it is exposed publicly
// via the cloudflared tunnel, so this is the trust boundary).
test('serve.mjs refuses symlinks that escape the served root', async (t) => {
  mkdirSync(join(REPO, '.local'), { recursive: true });
  const root = mkdtempSync(join(REPO, '.local', 'serve-test-'));
  /** @type {import('node:child_process').ChildProcess | undefined} */
  let child;
  t.after(() => {
    if (child) child.kill('SIGKILL');
    rmSync(root, { recursive: true, force: true });
  });
  writeFileSync(join(root, 'ok.txt'), 'hello');
  symlinkSync(join(REPO, 'package.json'), join(root, 'evil'));
  symlinkSync(REPO, join(root, 'up'));
  const started = await startServer(root);
  child = started.child;
  const port = started.port;

  const ok = await httpGet(port, '/ok.txt');
  assert.equal(ok.status, 200);
  assert.equal(ok.body, 'hello');
  assert.equal(ok.headers['x-frame-options'], 'DENY');
  assert.equal(ok.headers['referrer-policy'], 'no-referrer');
  assert.equal(ok.headers['x-content-type-options'], 'nosniff');

  const evil = await httpGet(port, '/evil');
  assert.equal(evil.status, 403, 'symlink escaping root must be refused');
  const up = await httpGet(port, '/up/package.json');
  assert.equal(up.status, 403, 'dir-symlink escaping root must be refused');
  assert.equal((await httpGet(port, '/nope.txt')).status, 404);
});
