// Velocity update (per vertex): v = (position - prevPosition) / h. Pinned and
// driven vertices (invMass 0) keep zero velocity.

@group(0) @binding(0) var<storage, read_write> position: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> prevPosition: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> invMass: array<f32>;
@group(0) @binding(4) var<uniform> sim: Sim;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= sim.count) { return; }
  if (invMass[i] == 0.0) {
    velocity[i] = vec4f(0.0);
    return;
  }
  let v = (position[i].xyz - prevPosition[i].xyz) / sim.h;
  velocity[i] = vec4f(v, 0.0);
}
