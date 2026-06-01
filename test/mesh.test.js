import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClothMesh } from '../public/src/mesh.js';

// Cover the production grid (32) plus a small even and an odd N - greedy
// coloring is topology-dependent, so a bug can hide at one size and not
// another.
const GRIDS = [8, 16, 31, 32];

for (const N of GRIDS) {
  const mesh = createClothMesh(N, 2.0);
  // [a, b, rest, pad] per 16 bytes
  const constraints = new Uint32Array(mesh.constraintData);

  test(`N=${N}: mesh is non-empty and has the expected constraint count`,
    () => {
    assert.equal(mesh.vertexCount, N * N);
    assert.ok(mesh.numConstraints > 0);
    assert.ok(mesh.colorRanges.length > 0);
    assert.ok(mesh.indices.length > 0);
    // structural 2N(N-1) + shear 2(N-1)^2
    assert.equal(mesh.numConstraints, 2 * N * (N - 1) + 2 * (N - 1) * (N - 1));
  });

  // The GPU solver runs all constraints of one color group concurrently and
  // writes vertex positions without atomics - race-free only if no two
  // constraints in a color share a vertex. This is the safety-critical
  // invariant.
  test(`N=${N}: no two constraints in a color share a vertex`, () => {
    let checked = 0;
    for (const { start, count } of mesh.colorRanges) {
      const seen = new Set();
      for (let ci = start; ci < start + count; ci++) {
        const a = constraints[ci * 4], b = constraints[ci * 4 + 1];
        assert.ok(!seen.has(a),
          `vertex ${a} appears twice in a color group (data race)`);
        assert.ok(!seen.has(b),
          `vertex ${b} appears twice in a color group (data race)`);
        seen.add(a);
        seen.add(b);
        checked++;
      }
    }
    // every constraint was colored exactly once
    assert.equal(checked, mesh.numConstraints);
  });

  test(`N=${N}: color ranges partition every constraint exactly once`, () => {
    let expected = 0;
    for (const { start, count } of mesh.colorRanges) {
      assert.equal(start, expected);
      expected += count;
    }
    assert.equal(expected, mesh.numConstraints);
  });

  test(`N=${N}: constraint endpoints are valid, distinct vertex indices`,
    () => {
    for (let ci = 0; ci < mesh.numConstraints; ci++) {
      const a = constraints[ci * 4], b = constraints[ci * 4 + 1];
      assert.ok(a < mesh.vertexCount && b < mesh.vertexCount,
        `endpoint out of range at ${ci}`);
      assert.notEqual(a, b);
    }
  });

  test(`N=${N}: render indices stay within the vertex buffer`, () => {
    for (let i = 0; i < mesh.indices.length; i++) {
      assert.ok(mesh.indices[i] < mesh.vertexCount);
    }
  });

  test(`N=${N}: only the four corners and the driven vertex are pinned ` +
    `(invMass 0)`, () => {
    const pinned = new Set([...mesh.corners, mesh.driven]);
    assert.equal(pinned.size, 5);
    for (let v = 0; v < mesh.vertexCount; v++) {
      assert.equal(mesh.invMass[v], pinned.has(v) ? 0 : 1);
    }
  });
}
