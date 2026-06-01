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
// The gate reproduces git's cleanup (cut the --verbose diff, strip comment
// lines) before checking, so it lints only what git will STORE. Fixtures live
// under gitignored .local so they never show in git status.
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

test('rejects a non-ASCII author line', () => {
  const r = run('Touch up the caf' + ACCENT + ' menu\n');
  assert.equal(r.status, 1);
  assert.match(r.out, /non-ASCII/);
});

// Regression (round-2): git appends its own '#' help/status block (deep
// paths, long branch names) to editor commits and strips it before storing,
// so the gate must reproduce that cleanup and ACCEPT such a commit, not
// reject it on git's own over-length comment lines.
test('accepts an editor commit whose # help block exceeds 79 cols', () => {
  const help = '# On branch master\n# Changes to be committed:\n'
    + '#\tnew file:   ' + 'a/'.repeat(45) + 'file.js\n';
  const r = run('Add a thing\n\n' + help);
  assert.equal(r.status, 0, r.out);
});

test('strips comment lines like git (a #-led line is not linted)', () => {
  assert.equal(run('Subject\n# ' + 'q'.repeat(90) + '\n').status, 0);
});

// The --verbose diff (everything past the scissors line) is git's own and is
// never stored, so it must stay ignored even when its lines are long.
test('ignores the --verbose diff below the scissors line', () => {
  const v = 'Fix a thing\n\n# ------ >8 ------\ndiff --git a/x b/x\n+'
    + 'z'.repeat(120) + '\n';
  assert.equal(run(v).status, 0);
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
