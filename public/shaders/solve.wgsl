// XPBD distance-constraint solve for one color group. Because a color contains
// no two constraints sharing a vertex, the position writes are race-free
// across the dispatch (parallel Gauss-Seidel, no atomics).

struct Constraint { a: u32, b: u32, rest: f32, pad: f32 };
struct ColorRange { start: u32, count: u32, pad0: u32, pad1: u32 };

@group(0) @binding(0) var<storage, read_write> position: array<vec4f>;
@group(0) @binding(1) var<storage, read> invMass: array<f32>;
@group(0) @binding(2) var<storage, read> constraints: array<Constraint>;
@group(0) @binding(3) var<storage, read_write> lambda: array<f32>;
@group(0) @binding(4) var<uniform> sim: Sim;
@group(1) @binding(0) var<uniform> range: ColorRange;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= range.count) { return; }
  let ci = range.start + gid.x;
  let con = constraints[ci];

  let wa = invMass[con.a];
  let wb = invMass[con.b];
  let wsum = wa + wb;
  if (wsum == 0.0) { return; } // both endpoints pinned

  let pa = position[con.a].xyz;
  let pb = position[con.b].xyz;
  let delta = pa - pb;
  let len = length(delta);
  // rejects zero-length and NaN (NaN comparisons are false)
  if (!(len > 1e-8)) { return; }

  let n = delta / len;
  let C = len - con.rest;
  let alphaTilde = sim.compliance / (sim.h * sim.h);
  let dLambda = (-C - alphaTilde * lambda[ci]) / (wsum + alphaTilde);
  lambda[ci] = lambda[ci] + dLambda;

  let corr = dLambda * n;
  position[con.a] = vec4f(pa + wa * corr, position[con.a].w);
  position[con.b] = vec4f(pb - wb * corr, position[con.b].w);
}
