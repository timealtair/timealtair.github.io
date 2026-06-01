// Shared core for the two line-level rules this repo enforces everywhere:
//   1. no line longer than 79 columns (counted in Unicode code points)
//   2. ASCII only (no code point > 0x7F)
// Used by the source linter (scripts/lint.mjs) and the commit-message gate
// (scripts/check-commit-msg.mjs) so both apply the identical rule from a
// single place -- change the rule here and every caller follows.

export const MAX_COLS = 79;

/**
 * Render a code point as the U+XXXX form the linters report.
 * @param {number} cp
 * @returns {string}
 */
export function hex(cp) {
  return 'U+' + cp.toString(16).toUpperCase().padStart(4, '0');
}

/**
 * Check one text blob line by line against the width + ASCII rules. Returns
 * one entry per offending line: `col` is null for a width violation, or the
 * 1-based column of the first non-ASCII code point. Line/column are 1-based.
 * @param {string} text
 * @param {{ maxCols?: number, ascii?: boolean }} [opts]
 * @returns {Array<{ line: number, col: number | null, message: string }>}
 */
export function checkText(text, opts = {}) {
  const maxCols = opts.maxCols ?? MAX_COLS;
  const ascii = opts.ascii ?? true;
  const out = [];
  const lines = text.split('\n');
  lines.forEach((raw, i) => {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    const chars = [...line];
    if (chars.length > maxCols) {
      out.push({ line: i + 1, col: null,
        message: `${chars.length} cols (max ${maxCols})` });
    }
    if (ascii) {
      const bad = chars.findIndex((ch) => ch.codePointAt(0) > 0x7f);
      if (bad !== -1) {
        out.push({ line: i + 1, col: bad + 1,
          message: `non-ASCII ${hex(chars[bad].codePointAt(0))}` });
      }
    }
  });
  return out;
}
