import { loadText } from './gpu.js';
import { SIM_UNIFORM_SIZE } from './buffers.js';

// XPBD cloth solver on the GPU. Each frame is split into `substeps` substeps
// (small-steps XPBD), and each substep runs: clear lambda -> predict ->
// solve every color group -> finalize velocities.

const WORKGROUP = 256;

/**
 * @typedef {object} SimConfig
 * @property {number} substeps
 * @property {number} amplitude
 * @property {number} omega
 * @property {number} compliance
 * @property {number} gravity
 */

/**
 * @typedef {object} Simulator
 * @property {(dt: number) => void} step
 * @property {(enabled: boolean) => void} setGravity
 * @property {{time: number, gravityY: number}} state
 */

/**
 * @param {GPUDevice} device
 * @param {import('./mesh.js').Mesh} mesh
 * @param {import('./buffers.js').SimBuffers} buffers
 * @param {SimConfig} config
 * @returns {Promise<Simulator>}
 */
export async function createSimulator(device, mesh, buffers, config) {
  const dir = new URL('../shaders/', import.meta.url);
  // Inject WORKGROUP_SIZE so the JS dispatch math and the WGSL @workgroup_size
  // derive from one constant.
  const preamble = `const WORKGROUP_SIZE = ${WORKGROUP}u;\n` +
    await loadText(new URL('sim_common.wgsl', dir));
  /** @param {string} file */
  const moduleFrom = async (file) =>
    device.createShaderModule({
      code: preamble + '\n' + await loadText(new URL(file, dir)),
    });
  const integrateModule = await moduleFrom('integrate.wgsl');
  const solveModule = await moduleFrom('solve.wgsl');
  const finalizeModule = await moduleFrom('finalize.wgsl');

  /** @param {number} binding @param {GPUBufferBindingType} type */
  const entry = (binding, type) =>
    ({ binding, visibility: GPUShaderStage.COMPUTE, buffer: { type } });
  // integrate + finalize share this layout
  // (position, prev, velocity, invMass, sim).
  const simLayout = device.createBindGroupLayout({
    entries: [
      entry(0, 'storage'), entry(1, 'storage'), entry(2, 'storage'),
      entry(3, 'read-only-storage'), entry(4, 'uniform'),
    ],
  });
  const solveLayout0 = device.createBindGroupLayout({
    entries: [
      entry(0, 'storage'), entry(1, 'read-only-storage'),
      entry(2, 'read-only-storage'), entry(3, 'storage'), entry(4, 'uniform'),
    ],
  });
  const solveLayout1 = device.createBindGroupLayout({
    entries: [entry(0, 'uniform')],
  });

  /** @param {GPUBindGroupLayout[]} layouts @param {GPUShaderModule} module */
  const pipe = (layouts, module) =>
    device.createComputePipeline({
      layout: device.createPipelineLayout({ bindGroupLayouts: layouts }),
      compute: { module, entryPoint: 'main' },
    });
  const integratePipeline = pipe([simLayout], integrateModule);
  const finalizePipeline = pipe([simLayout], finalizeModule);
  const solvePipeline = pipe([solveLayout0, solveLayout1], solveModule);

  const simBindGroup = device.createBindGroup({
    layout: simLayout,
    entries: [
      { binding: 0, resource: { buffer: buffers.position } },
      { binding: 1, resource: { buffer: buffers.prevPosition } },
      { binding: 2, resource: { buffer: buffers.velocity } },
      { binding: 3, resource: { buffer: buffers.invMass } },
      { binding: 4, resource: { buffer: buffers.simUniform } },
    ],
  });
  const solveBindGroup = device.createBindGroup({
    layout: solveLayout0,
    entries: [
      { binding: 0, resource: { buffer: buffers.position } },
      { binding: 1, resource: { buffer: buffers.invMass } },
      { binding: 2, resource: { buffer: buffers.constraints } },
      { binding: 3, resource: { buffer: buffers.lambda } },
      { binding: 4, resource: { buffer: buffers.simUniform } },
    ],
  });
  const colorBindGroups = buffers.colorRanges.map((buffer) =>
    device.createBindGroup({
      layout: solveLayout1, entries: [{ binding: 0, resource: { buffer } }],
    }));

  const state = { time: 0, gravityY: 0 };

  const uniformData = new ArrayBuffer(SIM_UNIFORM_SIZE);
  const uf = new Float32Array(uniformData);
  const uu = new Uint32Array(uniformData);
  // Constant fields are written once; only h/time/gravityY change at runtime.
  uf[3] = config.amplitude;
  uf[4] = config.omega;
  uf[5] = mesh.drivenRest[0];
  uf[6] = mesh.drivenRest[1];
  uf[7] = mesh.drivenRest[2];
  uf[8] = config.compliance;
  uu[9] = mesh.vertexCount;
  uu[10] = mesh.driven;

  const vertexGroups = Math.ceil(mesh.vertexCount / WORKGROUP);
  const colorGroups = mesh.colorRanges.map(
    (r) => Math.max(1, Math.ceil(r.count / WORKGROUP)));

  /** @param {number} dt */
  function step(dt) {
    const h = dt / config.substeps;
    uf[0] = h;
    uf[2] = state.gravityY;
    for (let s = 0; s < config.substeps; s++) {
      state.time += h;
      uf[1] = state.time;
      device.queue.writeBuffer(buffers.simUniform, 0, uniformData);

      const encoder = device.createCommandEncoder();
      encoder.clearBuffer(buffers.lambda);

      let pass = encoder.beginComputePass();
      pass.setPipeline(integratePipeline);
      pass.setBindGroup(0, simBindGroup);
      pass.dispatchWorkgroups(vertexGroups);
      pass.end();

      pass = encoder.beginComputePass();
      pass.setPipeline(solvePipeline);
      pass.setBindGroup(0, solveBindGroup);
      for (let c = 0; c < colorBindGroups.length; c++) {
        pass.setBindGroup(1, colorBindGroups[c]);
        pass.dispatchWorkgroups(colorGroups[c]);
      }
      pass.end();

      pass = encoder.beginComputePass();
      pass.setPipeline(finalizePipeline);
      pass.setBindGroup(0, simBindGroup);
      pass.dispatchWorkgroups(vertexGroups);
      pass.end();

      device.queue.submit([encoder.finish()]);
    }
  }

  /** @param {boolean} enabled */
  function setGravity(enabled) {
    state.gravityY = enabled ? -config.gravity : 0;
  }

  return { step, setGravity, state };
}
