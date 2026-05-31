import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createClothMesh } from '../src/mesh.js';

const mesh = createClothMesh(16, 2.0);
const constraints = new Uint32Array(mesh.constraintData); // [a, b, rest(f32), pad] per 16 bytes

// The GPU solver runs all constraints of one color group concurrently and writes
// vertex positions without atomics. That is only race-free if no two constraints
// in a color share a vertex — this is the safety-critical invariant.
test('graph coloring: no two constraints in a color share a vertex', () => {
  for (const { start, count } of mesh.colorRanges) {
    const seen = new Set();
    for (let ci = start; ci < start + count; ci++) {
      const a = constraints[ci * 4], b = constraints[ci * 4 + 1];
      assert.ok(!seen.has(a), `vertex ${a} appears twice in a color group (data race)`);
      assert.ok(!seen.has(b), `vertex ${b} appears twice in a color group (data race)`);
      seen.add(a);
      seen.add(b);
    }
  }
});

test('color ranges are contiguous and cover every constraint exactly once', () => {
  let expected = 0;
  for (const { start, count } of mesh.colorRanges) {
    assert.equal(start, expected);
    expected += count;
  }
  assert.equal(expected, mesh.numConstraints);
});

test('all constraint endpoints are valid, distinct vertex indices', () => {
  for (let ci = 0; ci < mesh.numConstraints; ci++) {
    const a = constraints[ci * 4], b = constraints[ci * 4 + 1];
    assert.ok(a < mesh.vertexCount && b < mesh.vertexCount, `endpoint out of range at ${ci}`);
    assert.notEqual(a, b);
  }
});

test('render indices stay within the vertex buffer (no out-of-bounds fetch)', () => {
  for (let i = 0; i < mesh.indices.length; i++) {
    assert.ok(mesh.indices[i] < mesh.vertexCount);
  }
});

test('only the four corners and the driven vertex are pinned (invMass 0)', () => {
  const pinned = new Set([...mesh.corners, mesh.driven]);
  assert.equal(pinned.size, 5);
  for (let v = 0; v < mesh.vertexCount; v++) {
    assert.equal(mesh.invMass[v], pinned.has(v) ? 0 : 1);
  }
});
