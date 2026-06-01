import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync }
  from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Source-level guards for the bootstrap/serve tooling's security controls --
// the shell scripts are not unit-importable, so assert the controls stay in
// place so a future edit cannot silently drop them.
const root = fileURLToPath(new URL('../', import.meta.url));
/** @param {string} p @returns {string} */
const read = (p) => readFileSync(root + p, 'utf8');

test('downloads are HTTPS-only (no protocol downgrade on redirect)', () => {
  const lib = read('scripts/lib.sh');
  assert.match(lib, /--proto '=https'/);
  assert.match(lib, /--proto-redir '=https'/);
  assert.match(lib, /--https-only/);
});

test('downloads abort a stalled transfer (network timeout)', () => {
  const lib = read('scripts/lib.sh');
  // curl and wget both cap connection setup...
  assert.match(lib, /--connect-timeout/);
  // ...and abort a no-progress transfer (curl --speed-time, wget read).
  assert.match(lib, /--speed-time/);
  assert.match(lib, /--read-timeout/);
  // wget retries are capped so a stall cannot loop ~20x (default --tries).
  assert.match(lib, /--tries=/);
});

test('node tarball checksum uses an exact (non-regex) filename match', () => {
  const wn = read('scripts/with-node.sh');
  assert.match(wn, /awk -v f="\$pkg\.tar\.gz" '\$2 == f/);
  assert.doesNotMatch(wn, /\$2 ~ f/);
  // self-bootstraps; never sources node from a fixed preinstalled location.
  assert.doesNotMatch(wn, /\.tools\/node/);
});

test('cloudflared is version-pinned and checksum-verified before exec', () => {
  const bg = read('scripts/serve-bg.sh');
  assert.doesNotMatch(bg, /latest\/download/,
    'must pin a version, not latest/download');
  assert.match(bg, /CF_VERSION=/);
  // the download path verifies before the atomic move...
  assert.match(bg, /sha256_of "\$tmp".*!= "\$want"/);
  // ...and the cached binary is re-verified against the pin on use.
  assert.match(bg,
    /-x "\$LOCAL\/bin\/cloudflared"[\s\S]{0,80}sha256_of "\$LOCAL\/bin/);
  // every cloudflared is the verified .local copy -- no unverified PATH or
  // ~/.tools fallback.
  assert.doesNotMatch(bg, /command -v cloudflared/);
  assert.doesNotMatch(bg, /\.tools\/cloudflared/);
});

test('dep install ignores lifecycle scripts and requires the lockfile', () => {
  const ed = read('scripts/ensure-deps.sh');
  assert.match(ed, /npm ci[^\n]*--ignore-scripts/);
  assert.doesNotMatch(ed, /npm install/);
  assert.match(ed, /package-lock\.json/);
});

test('devDependencies are exact-pinned (no caret/range)', () => {
  const pkg = JSON.parse(read('package.json'));
  for (const [name, spec] of Object.entries(pkg.devDependencies || {})) {
    assert.match(String(spec), /^\d+\.\d+\.\d+$/, `${name} must be exact`);
  }
});

test('stop validates the pid is ours before a process-group kill', () => {
  const bg = read('scripts/serve-bg.sh');
  assert.match(bg, /\/proc\/\$pid\/cmdline/);
  assert.match(bg, /grep -qF/);
  assert.match(bg, /chmod 600/);
});

/** @param {number} pid @returns {boolean} */
function alive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test('stop refuses to group-kill a foreign pid', async (t) => {
  const pidfile = join(root, '.local', 'serve.pid');
  if (existsSync(pidfile)) { t.skip('a server is running'); return; }
  mkdirSync(join(root, '.local'), { recursive: true });
  const victim = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1e9)']);
  await new Promise((r) => victim.once('spawn', () => r(undefined)));
  writeFileSync(pidfile, String(victim.pid));
  t.after(() => {
    victim.kill('SIGKILL');
    rmSync(pidfile, { force: true });
  });
  spawnSync('sh', [join(root, 'scripts', 'serve-bg.sh'), 'stop']);
  assert.ok(victim.pid !== undefined && alive(victim.pid),
    'a foreign pid (cmdline lacks serve.mjs) must survive make stop');
});

test('the public tunnel prints an exposure warning', () => {
  assert.match(read('scripts/serve-bg.sh'), /WARNING:.*PUBLIC/);
});

test('lint caps file size so a huge file cannot OOM the tooling', () => {
  const fixture = join(root, 'scripts', 'zz-lint-big.js');
  writeFileSync(fixture, 'x'.repeat(1024 * 1024 + 16));
  try {
    const r = spawnSync(process.execPath, [join(root, 'scripts/lint.mjs')]);
    const out = String(r.stdout) + String(r.stderr);
    assert.equal(r.status, 1, 'lint should flag the oversized file');
    assert.match(out, /too large/);
  } finally {
    rmSync(fixture, { force: true });
  }
});
