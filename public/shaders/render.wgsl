// Draws the cloth from the live position buffer with cheap two-sided flat
// shading (face normal from screen-space derivatives), so wave crests read
// clearly.

struct Camera { viewProj: mat4x4<f32> };

@group(0) @binding(0) var<uniform> cam: Camera;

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

@fragment
fn fs(@location(0) world: vec3f) -> @location(0) vec4f {
  let faceDir = cross(dpdx(world), dpdy(world));
  let n = select(vec3f(0.0, 1.0, 0.0), normalize(faceDir),
    dot(faceDir, faceDir) > 1e-12);
  let lightDir = normalize(vec3f(0.4, 0.85, 0.35));
  let diff = abs(dot(n, lightDir)); // two-sided: both faces lit

  let base = vec3f(0.22, 0.45, 0.88);
  let col = base * (0.25 + 0.75 * diff);
  return vec4f(col, 1.0);
}
