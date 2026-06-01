// Shared simulation uniform, prepended to every compute shader so the
// layout is defined once. All-scalar (4-byte aligned) to avoid vec3
// padding surprises.
struct Sim {
  h: f32,            // substep timestep
  time: f32,         // accumulated simulation time
  gravityY: f32,     // 0 when gravity disabled, else -g
  amplitude: f32,    // driven-vertex sine amplitude A
  omega: f32,        // driven-vertex sine angular frequency omega
  drivenRestX: f32,
  drivenRestY: f32,
  drivenRestZ: f32,
  compliance: f32,   // XPBD inverse stiffness (0 = rigid PBD)
  count: u32,        // vertex count
  drivenIndex: u32,  // index of the position-driven vertex
  pad0: u32,
};
