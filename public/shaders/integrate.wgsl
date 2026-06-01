// Predict step (per vertex): store previous position, then either
// prescribe the driven vertex's position (y = restY + A*sin(omega*t)),
// integrate free vertices under gravity, or leave pinned vertices
// (invMass 0) untouched.

@group(0) @binding(0) var<storage, read_write> position: array<vec4f>;
@group(0) @binding(1) var<storage, read_write> prevPosition: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> velocity: array<vec4f>;
@group(0) @binding(3) var<storage, read> invMass: array<f32>;
@group(0) @binding(4) var<uniform> sim: Sim;

@compute @workgroup_size(WORKGROUP_SIZE)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= sim.count) { return; }

  let p0 = position[i].xyz;
  prevPosition[i] = vec4f(p0, 0.0);

  var p = p0;
  if (i == sim.drivenIndex) {
    let y = sim.drivenRestY + sim.amplitude * sin(sim.omega * sim.time);
    p = vec3f(sim.drivenRestX, y, sim.drivenRestZ);
  } else if (invMass[i] > 0.0) {
    var v = velocity[i].xyz;
    v = v + vec3f(0.0, sim.gravityY, 0.0) * sim.h;
    p = p + v * sim.h;
  }
  position[i] = vec4f(p, position[i].w);
}
