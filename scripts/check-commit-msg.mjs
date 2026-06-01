// Commit-message gate. Enforces the repo-wide rule on every line of the
// commit message -- no line wider than 79 columns (Unicode code points) and
// ASCII only -- reusing the same checkText as the source linter. Invoked by
// the commit-msg hook with the path to the proposed message file ($1); exits
// non-zero (aborting the commit) and prints each offending line.
//
// git's own scaffolding is ignored exactly the way git strips it: everything
// from the "# ... >8 ..." scissors line onward (the --verbose diff) is cut,
// then remaining comment lines (those starting with '#') are dropped. A
// message line that itself starts with '#' is therefore not checked -- the
// same line git drops under its default editor cleanup.
// ('#' is git's default core.commentChar, which this repo does not change.)
import { readFileSync, statSync } from 'node:fs';
import { checkText } from './lintcore.mjs';

const MAX_BYTES = 1024 * 1024; // no real message is this big; guards OOM
const SCISSORS = /^#\s+-{2,}\s+>8\s+-{2,}/;

/** @param {string} msg @returns {string} */
function fail(msg) {
  console.error(`check-commit-msg: ${msg}`);
  process.exit(2);
}

const path = process.argv[2];
if (!path) fail('missing message-file path argument');

let raw;
try {
  if (statSync(path).size > MAX_BYTES) fail('message file too large to check');
  raw = readFileSync(path, 'utf8');
} catch {
  fail(`cannot read message file ${path}`);
}

// Keep only the lines git would keep, then check them.
const kept = [];
for (const line of raw.split('\n')) {
  if (SCISSORS.test(line)) break;
  if (line.startsWith('#')) continue;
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
