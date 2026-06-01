// Commit-message gate. Enforces the repo rule -- every stored line <=79
// columns (Unicode code points) and ASCII only -- reusing checkText. The
// commit-msg hook passes the proposed message file ($1); a violation exits
// non-zero and aborts the commit.
//
// git hands the hook the message BEFORE cleanup, so reproduce git's cleanup
// first: cut the "--verbose" diff (from the "# ... >8 ..." scissors line,
// never stored), then `git stripspace --strip-comments` to drop git's comment
// /help block exactly as git would (config-aware) -- else a routine editor
// commit whose "# Changes to be committed" paths exceed 79 cols is wrongly
// rejected. Accepted residue (matches git's cleanup ambiguity, --no-verify to
// skip): a '#'-led or literal-scissors line typed into a `git commit -m`/`-F`
// message is not checked (-m/-F keep such lines under "whitespace" cleanup).
import { readFileSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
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

// Cut the --verbose diff (everything from the scissors line on).
let body = '';
for (const line of raw.split('\n')) {
  if (SCISSORS.test(line)) break;
  body += line + '\n';
}

// Drop comment/help lines the way git's default cleanup does (config-aware),
// so we lint only what git will store. Fall back to a literal '#' strip if
// git is somehow unavailable -- the gate must never depend on the network.
let cleaned;
try {
  cleaned = execFileSync('git', ['stripspace', '--strip-comments'],
    { input: body, encoding: 'utf8', timeout: 5000, maxBuffer: 4 << 20 });
} catch {
  cleaned = body.split('\n').filter((l) => !l.startsWith('#')).join('\n');
}

const violations = checkText(cleaned);
if (violations.length) {
  console.error('commit message rejected (rule: <=79 cols, ASCII only):');
  for (const v of violations) {
    console.error(`  line ${v.location}: ${v.message}`);
  }
  console.error(`${violations.length} violation(s) -- reword and retry ` +
    '(git commit --amend), or bypass with --no-verify.');
  process.exit(1);
}
