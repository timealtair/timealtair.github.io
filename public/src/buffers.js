// Allocates and uploads all GPU buffers derived from a cloth mesh. New WebGPU
// buffers are zero-initialized by the spec, so velocity/lambda start at zero.

export const SIM_UNIFORM_SIZE = 48; // Sim struct: 12 x 4 bytes

export function createSimBuffers(device, mesh, debug = false) {
  const STORAGE = GPUBufferUsage.STORAGE;
  const COPY_DST = GPUBufferUsage.COPY_DST;
  const UNIFORM = GPUBufferUsage.UNIFORM;
  const n = mesh.vertexCount;

  // Position doubles as a render vertex buffer and a compute storage buffer.
  // COPY_SRC (read-back for debug/verification) is granted only in debug mode.
  const position = device.createBuffer({
    size: mesh.positions.byteLength,
    usage: GPUBufferUsage.VERTEX | STORAGE | COPY_DST |
      (debug ? GPUBufferUsage.COPY_SRC : 0),
  });
  device.queue.writeBuffer(position, 0, mesh.positions);

  const index = device.createBuffer({
    size: mesh.indices.byteLength, usage: GPUBufferUsage.INDEX | COPY_DST,
  });
  device.queue.writeBuffer(index, 0, mesh.indices);

  const prevPosition = device.createBuffer({
    size: n * 16, usage: STORAGE | COPY_DST,
  });
  device.queue.writeBuffer(prevPosition, 0, mesh.positions);

  const velocity = device.createBuffer({
    size: n * 16, usage: STORAGE | COPY_DST,
  });

  const invMass = device.createBuffer({
    size: n * 4, usage: STORAGE | COPY_DST,
  });
  device.queue.writeBuffer(invMass, 0, mesh.invMass);

  const constraints = device.createBuffer({
    size: mesh.constraintData.byteLength, usage: STORAGE | COPY_DST,
  });
  device.queue.writeBuffer(constraints, 0, mesh.constraintData);

  // Lambda is cleared (COPY_DST) to zero at the start of every substep.
  const lambda = device.createBuffer({
    size: Math.max(16, mesh.numConstraints * 4), usage: STORAGE | COPY_DST,
  });

  const simUniform = device.createBuffer({
    size: SIM_UNIFORM_SIZE, usage: UNIFORM | COPY_DST,
  });

  // One small uniform per color holding its [start, count] range.
  const colorRanges = mesh.colorRanges.map((range) => {
    const buffer = device.createBuffer({
      size: 16, usage: UNIFORM | COPY_DST,
    });
    device.queue.writeBuffer(
      buffer, 0, new Uint32Array([range.start, range.count, 0, 0]));
    return buffer;
  });

  return {
    position, index, prevPosition, velocity, invMass, constraints, lambda,
    simUniform, colorRanges,
  };
}
