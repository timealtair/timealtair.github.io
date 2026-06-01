// Small framework-free helpers (kept pure so they are unit-testable in Node).

/**
 * Coerce to a finite integer clamped to [min, max]. Non-finite input -> min.
 * @param {unknown} value
 * @param {number} min
 * @param {number} max
 * @returns {number}
 */
export function clampInt(value, min, max) {
  const n = Math.trunc(Number(value));
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}
