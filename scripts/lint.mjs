// Zero-dependency linter for the repo source. Two rules:
//   1. no line longer than 79 columns (counted in Unicode code points)
//   2. ASCII only (no code point > 0x7F) -- the sole exception is the i18n
//      string store, the sanctioned home for localized (non-ASCII) UI text.
// Scans public/, test/, scripts/, types/ for code files; skips vcs/build
// artifacts. Prints every violation and exits non-zero when anything fails.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { relative, join, extname, sep } from 'node:path';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MAX = 79;
const MAX_BYTES = 1024 * 1024; // tiny source files; cap guards OOM
const DIRS = ['public', 'test', 'scripts', 'types'];
const EXTS = new Set(['.js', '.mjs', '.ts', '.wgsl', '.html', '.css', '.sh']);
const SKIP = new Set(['.git', 'node_modules', '.local']);
const ASCII_EXEMPT = new Set(['public/src/i18n.js']);

function walk(dir, out) {
  let entries;
  try {
    entries = readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const e of entries) {
    const p = join(dir, e.name);
    if (e.isDirectory()) {
      if (!SKIP.has(e.name)) walk(p, out);
    } else if (e.isFile() && EXTS.has(extname(e.name))) {
      out.push(p);
    }
  }
  return out;
}

function hex(cp) {
  return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
}

const files = [];
for (const d of DIRS) walk(join(ROOT, d), files);
files.sort();

const problems = [];
for (const file of files) {
  const rel = relative(ROOT, file).split(sep).join('/');
  const asciiOk = !ASCII_EXEMPT.has(rel);
  let text;
  try {
    if (statSync(file).size > MAX_BYTES) {
      problems.push(`${rel}: file too large to lint (> ${MAX_BYTES} bytes)`);
      continue;
    }
    text = readFileSync(file, 'utf8');
  } catch {
    problems.push(`${rel}: could not read file`);
    continue;
  }
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const chars = [...line];
    if (chars.length > MAX) {
      problems.push(`${rel}:${i + 1}: ${chars.length} cols (max ${MAX})`);
    }
    if (asciiOk) {
      const bad = chars.findIndex((ch) => ch.codePointAt(0) > 0x7f);
      if (bad !== -1) {
        problems.push(`${rel}:${i + 1}:${bad + 1}: non-ASCII ` +
          hex(chars[bad].codePointAt(0)));
      }
    }
  });
}

if (problems.length) {
  for (const p of problems) console.error(p);
  console.error(`lint: ${problems.length} violation(s)`);
  process.exit(1);
}
console.log(`lint: ${files.length} files clean (<=${MAX} cols, ASCII)`);
