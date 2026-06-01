import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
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

test('node tarball checksum uses an exact (non-regex) filename match', () => {
  assert.match(read('scripts/with-node.sh'), /awk -v f="\$pkg\.tar\.gz"/);
});

test('cloudflared is version-pinned and checksum-verified before exec', () => {
  const bg = read('scripts/serve-bg.sh');
  assert.doesNotMatch(bg, /latest\/download/,
    'must pin a version, not latest/download');
  assert.match(bg, /CF_VERSION=/);
  assert.match(bg, /cf_expected/);
  assert.match(bg, /sha256_of/);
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
  assert.match(bg, /chmod 600/);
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
