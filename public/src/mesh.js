// Triangulated square grid: NxN vertices lying flat in the XZ plane (y = 0),
// each cell split into two triangles. Y is "up"/"down" (gravity + driven
// axis).
//
// Single source of truth for cloth topology: vertex positions, render indices,
// inverse masses (0 = pinned/driven), XPBD distance constraints, and a graph
// coloring of those constraints so the GPU solver can process each color group
// without two constraints ever touching the same vertex concurrently.
//
// Positions are stored as vec4 per vertex (xyz + padding) so the same
// buffer is a valid array<vec4f> for the compute solver and a
// 16-byte-stride vertex buffer for rendering.

/**
 * @typedef {object} ColorRange
 * @property {number} start
 * @property {number} count
 */

/**
 * @typedef {object} Mesh
 * @property {number} N
 * @property {Float32Array} positions
 * @property {Uint32Array} indices
 * @property {Float32Array} invMass
 * @property {number[]} corners
 * @property {number} driven
 * @property {number[]} drivenRest
 * @property {ArrayBuffer} constraintData
 * @property {ColorRange[]} colorRanges
 * @property {number} numConstraints
 * @property {number} numColors
 * @property {number} vertexCount
 * @property {number} indexCount
 */

/**
 * @param {number} N
 * @param {number} size
 * @returns {Mesh}
 */
export function createClothMesh(N, size) {
  const half = size / 2;
  const step = size / (N - 1);

  const positions = new Float32Array(N * N * 4);
  const invMass = new Float32Array(N * N);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const v = r * N + c;
      positions[v * 4 + 0] = -half + c * step; // x
      positions[v * 4 + 1] = 0;                // y
      positions[v * 4 + 2] = -half + r * step; // z
      positions[v * 4 + 3] = 0;                // padding
      invMass[v] = 1;
    }
  }

  const indices = new Uint32Array((N - 1) * (N - 1) * 6);
  let k = 0;
  for (let r = 0; r < N - 1; r++) {
    for (let c = 0; c < N - 1; c++) {
      const i0 = r * N + c, i1 = r * N + c + 1;
      const i2 = (r + 1) * N + c, i3 = (r + 1) * N + c + 1;
      indices[k++] = i0; indices[k++] = i2; indices[k++] = i1;
      indices[k++] = i1; indices[k++] = i2; indices[k++] = i3;
    }
  }

  const corners = [0, N - 1, N * (N - 1), N * N - 1];
  const mid = Math.floor((N - 1) / 2);
  const driven = mid * N + mid; // interior vertex nearest the center
  for (const v of corners) invMass[v] = 0;
  invMass[driven] = 0;

  const drivenRest = readVertex(positions, driven);

  const { constraintData, colorRanges, numConstraints, numColors } =
    buildConstraints(N, positions);

  return {
    N, positions, indices, invMass, corners, driven, drivenRest,
    constraintData, colorRanges, numConstraints, numColors,
    vertexCount: N * N, indexCount: indices.length,
  };
}

/**
 * Reads a vertex's xyz from a vec4-stride (16-byte) position array.
 * @param {Float32Array | number[]} arr
 * @param {number} v
 * @returns {number[]}
 */
export function readVertex(arr, v) {
  return [arr[v * 4], arr[v * 4 + 1], arr[v * 4 + 2]];
}

// Structural (horizontal/vertical neighbors) + shear (both diagonals) distance
// constraints, greedy-colored and packed sorted-by-color into 16-byte records.
/**
 * @param {number} N
 * @param {Float32Array} positions
 * @returns {{constraintData: ArrayBuffer, colorRanges: ColorRange[],
 *   numConstraints: number, numColors: number}}
 */
function buildConstraints(N, positions) {
  /** @type {{a: number, b: number, rest: number}[]} */
  const raw = [];
  /** @param {number} a @param {number} b */
  const add = (a, b) => {
    const dx = positions[a * 4] - positions[b * 4];
    const dy = positions[a * 4 + 1] - positions[b * 4 + 1];
    const dz = positions[a * 4 + 2] - positions[b * 4 + 2];
    raw.push({ a, b, rest: Math.hypot(dx, dy, dz) });
  };
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const v = r * N + c;
      if (c + 1 < N) add(v, v + 1);                 // structural horizontal
      if (r + 1 < N) add(v, v + N);                 // structural vertical
      if (c + 1 < N && r + 1 < N) {
        add(v, v + N + 1);                          // shear "\"
        add(v + 1, v + N);                          // shear "/"
      }
    }
  }

  // Greedy graph coloring: a constraint cannot share a color with any other
  // constraint that touches either of its two vertices.
  const usedColors = Array.from({ length: N * N }, () => new Set());
  const color = new Int32Array(raw.length);
  let numColors = 0;
  for (let i = 0; i < raw.length; i++) {
    const { a, b } = raw[i];
    let col = 0;
    while (usedColors[a].has(col) || usedColors[b].has(col)) col++;
    color[i] = col;
    usedColors[a].add(col);
    usedColors[b].add(col);
    if (col + 1 > numColors) numColors = col + 1;
  }

  // Pack sorted by color; record each color's [start, count] range.
  const order = [...raw.keys()].sort((x, y) => color[x] - color[y]);
  const constraintData = new ArrayBuffer(raw.length * 16);
  const u = new Uint32Array(constraintData);
  const f = new Float32Array(constraintData);
  const counts = new Array(numColors).fill(0);
  order.forEach((ri, slot) => {
    const c = raw[ri];
    u[slot * 4 + 0] = c.a;
    u[slot * 4 + 1] = c.b;
    f[slot * 4 + 2] = c.rest;
    f[slot * 4 + 3] = 0;
    counts[color[ri]]++;
  });

  const colorRanges = [];
  let start = 0;
  for (let c = 0; c < numColors; c++) {
    colorRanges.push({ start, count: counts[c] });
    start += counts[c];
  }

  return {
    constraintData, colorRanges, numConstraints: raw.length, numColors,
  };
}
