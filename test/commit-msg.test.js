import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdirSync, mkdtempSync, rmSync, existsSync }
  from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Drive the real commit-msg gate (scripts/check-commit-msg.mjs) the way the
// hook does -- node script <message-file> -- and assert exit codes:
//   0 = accept, 1 = reject (non-compliant), 2 = operational error.
// Fixtures live under gitignored .local so they never show in git status.
const root = fileURLToPath(new URL('../', import.meta.url));
const script = join(root, 'scripts', 'check-commit-msg.mjs');
mkdirSync(join(root, '.local'), { recursive: true });
const dir = mkdtempSync(join(root, '.local', 'cmsg-'));
const fixture = join(dir, 'MSG');
after(() => rmSync(dir, { recursive: true, force: true }));

/**
 * @param {string} p
 * @returns {{ status: number|null, signal: string|null, out: string }}
 */
function runPath(p) {
  const r = spawnSync(process.execPath, [script, p],
    { timeout: 8000, encoding: 'utf8' });
  return { status: r.status, signal: r.signal,
    out: String(r.stdout) + String(r.stderr) };
}

/**
 * @param {string} text
 * @returns {{ status: number|null, signal: string|null, out: string }}
 */
function run(text) {
  writeFileSync(fixture, text);
  return runPath(fixture);
}

const ACCENT = String.fromCharCode(0xe9); // U+00E9 (non-ASCII)

test('accepts a clean message', () => {
  assert.equal(run('Add a clean thing\n').status, 0);
});

test('accepts a 79-col line but rejects 80', () => {
  assert.equal(run('b'.repeat(79) + '\n').status, 0);
  const r = run('a'.repeat(80) + '\n');
  assert.equal(r.status, 1);
  assert.match(r.out, /80 cols/);
});

test('rejects a non-ASCII line', () => {
  const r = run('Touch up the caf' + ACCENT + ' menu\n');
  assert.equal(r.status, 1);
  assert.match(r.out, /non-ASCII/);
});

// Regression: '#'-prefixed lines must be checked -- git keeps them verbatim
// under -m/-F (whitespace) cleanup, so they must not bypass the gate.
test('a #-prefixed over-length line does not bypass the gate', () => {
  assert.equal(run('# ' + 'a'.repeat(80) + '\n').status, 1);
});

test('a #-prefixed non-ASCII line does not bypass the gate', () => {
  assert.equal(run('# caf' + ACCENT + ' note\n').status, 1);
});

// The --verbose diff (everything past the scissors line) is git's own and is
// never stored, so it must stay ignored.
test('ignores content past the --verbose scissors line', () => {
  const body = 'Fine subject\n\n# ------ >8 ------\n' + 'x'.repeat(200) + '\n';
  assert.equal(run(body).status, 0);
});

// Regression: a non-regular file (size 0, unbounded read) must be rejected
// fast, never hang the commit.
test('rejects a non-regular file without hanging', (t) => {
  if (!existsSync('/dev/zero')) { t.skip('no /dev/zero'); return; }
  const r = runPath('/dev/zero');
  assert.equal(r.signal, null, 'must not be killed by the timeout (no hang)');
  assert.equal(r.status, 2);
  assert.match(r.out, /not a regular file/);
});

test('exits 2 on a missing path argument', () => {
  const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
  assert.equal(r.status, 2);
});

test('exits 2 on an unreadable message file', () => {
  assert.equal(runPath(join(dir, 'does-not-exist')).status, 2);
});
