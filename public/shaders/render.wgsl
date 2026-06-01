// Draws the cloth from the live position buffer with cheap two-sided flat
// shading (face normal from screen-space derivatives), so wave crests read
// clearly. Marker uniforms paint the four pinned corners red and the driven
// vertex cyan (matching the task's reference image).

struct Camera { viewProj: mat4x4<f32> };
struct Markers { pos: array<vec4f, MARKER_COUNT> }; // xyz = world position, w = tag (0 corner, 1 driven)

@group(0) @binding(0) var<uniform> cam: Camera;
@group(0) @binding(1) var<uniform> markers: Markers;

struct VSOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
};

@vertex
fn vs(@location(0) pos: vec3f) -> VSOut {
  var o: VSOut;
  o.clip = cam.viewProj * vec4f(pos, 1.0);
  o.world = pos;
  return o;
}

const MARKER_RADIUS: f32 = 0.07;

@fragment
fn fs(@location(0) world: vec3f) -> @location(0) vec4f {
  let faceDir = cross(dpdx(world), dpdy(world));
  let n = select(vec3f(0.0, 1.0, 0.0), normalize(faceDir), dot(faceDir, faceDir) > 1e-12);
  let lightDir = normalize(vec3f(0.4, 0.85, 0.35));
  let diff = abs(dot(n, lightDir)); // two-sided: both faces lit

  var base = vec3f(0.22, 0.45, 0.88);
  for (var i = 0u; i < MARKER_COUNT; i = i + 1u) {
    let m = markers.pos[i];
    if (distance(world, m.xyz) < MARKER_RADIUS) {
      base = select(vec3f(0.95, 0.22, 0.20), vec3f(0.20, 0.95, 1.0), m.w > 0.5);
    }
  }
  let col = base * (0.25 + 0.75 * diff);
  return vec4f(col, 1.0);
}
