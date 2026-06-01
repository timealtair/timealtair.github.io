// Commit-message gate. Enforces the repo-wide rule on every line of the
// commit message -- no line wider than 79 columns (Unicode code points) and
// ASCII only -- reusing the same checkText as the source linter. Invoked by
// the commit-msg hook with the path to the proposed message file ($1); exits
// non-zero (aborting the commit) and prints each offending line.
//
// Only git's "--verbose" diff is ignored: everything from the "# ... >8 ..."
// scissors line onward is the diff git appends for review and never stores,
// so it is cut before checking. Every other line IS checked, including lines
// starting with '#' -- git keeps those verbatim under the default
// `git commit -m`/`-F` "whitespace" cleanup, so they must be validated. (The
// scissors match assumes git's default '#' comment char.) Bypass any single
// check with `git commit --no-verify`.
import { readFileSync, statSync } from 'node:fs';
import { checkText } from './lintcore.mjs';

const MAX_BYTES = 1024 * 1024; // no real message is this big; guards OOM
const SCISSORS = /^#\s+-{2,}\s+>8\s+-{2,}/;

/** @param {string} msg @returns {never} */
function fail(msg) {
  console.error(`check-commit-msg: ${msg}`);
  process.exit(2);
}

const path = process.argv[2];
if (!path) fail('missing message-file path argument');

let raw;
try {
  const st = statSync(path);
  if (!st.isFile()) fail(`message file is not a regular file: ${path}`);
  if (st.size > MAX_BYTES) fail('message file too large to check');
  raw = readFileSync(path, 'utf8');
} catch {
  fail(`cannot read message file ${path}`);
}

// Drop git's --verbose diff (everything past the scissors); check the rest.
const kept = [];
for (const line of raw.split('\n')) {
  if (SCISSORS.test(line)) break;
  kept.push(line);
}

const violations = checkText(kept.join('\n'));
if (violations.length) {
  console.error('commit message rejected (rule: <=79 cols, ASCII only):');
  for (const v of violations) {
    console.error(`  line ${v.location}: ${v.message}`);
  }
  console.error(`${violations.length} violation(s) -- reword and retry ` +
    '(git commit --amend), or bypass with --no-verify.');
  process.exit(1);
}
