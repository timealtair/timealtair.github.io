// Triangulated square grid: N×N vertices lying flat in the XZ plane (y = 0),
// each cell split into two triangles. Y is "up"/"down" (gravity + driven axis).
//
// Single source of truth for cloth topology. Positions are stored as vec4 per
// vertex (xyz + padding) so the same buffer is a valid array<vec4f> for the
// compute solver and a 16-byte-stride vertex buffer for rendering.

export function createClothMesh(N, size) {
  const half = size / 2;
  const step = size / (N - 1);

  const positions = new Float32Array(N * N * 4);
  for (let r = 0; r < N; r++) {
    for (let c = 0; c < N; c++) {
      const i = (r * N + c) * 4;
      positions[i + 0] = -half + c * step; // x
      positions[i + 1] = 0;                // y
      positions[i + 2] = -half + r * step; // z
      positions[i + 3] = 0;                // padding
    }
  }

  const indices = new Uint32Array((N - 1) * (N - 1) * 6);
  let k = 0;
  for (let r = 0; r < N - 1; r++) {
    for (let c = 0; c < N - 1; c++) {
      const i0 = r * N + c, i1 = r * N + c + 1, i2 = (r + 1) * N + c, i3 = (r + 1) * N + c + 1;
      indices[k++] = i0; indices[k++] = i2; indices[k++] = i1;
      indices[k++] = i1; indices[k++] = i2; indices[k++] = i3;
    }
  }

  const corners = [0, N - 1, N * (N - 1), N * N - 1];
  const mid = Math.floor((N - 1) / 2);
  const driven = mid * N + mid; // interior vertex nearest the center

  return {
    N, size, positions, indices, corners, driven,
    vertexCount: N * N,
    indexCount: indices.length,
  };
}
