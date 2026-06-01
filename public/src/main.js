import { initWebGPU } from './gpu.js';
import { createClothMesh, readVertex } from './mesh.js';
import { createSimBuffers } from './buffers.js';
import { createSimulator } from './simulate.js';
import { createRenderer } from './render.js';
import { viewProjection } from './math.js';
import { clampInt } from './util.js';

const CONFIG = {
  grid: 32,
  size: 2.0,
  dt: 1 / 60,
  sim: { substeps: 12, amplitude: 0.25, omega: 4.0, compliance: 1e-6, gravity: 9.8 },
  camera: { eye: [2.4, 1.9, 2.8], center: [0, 0, 0], up: [0, 1, 0], fovy: Math.PI / 4, near: 0.1, far: 100 },
};

const canvas = document.getElementById('gpu-canvas');
const messageEl = document.getElementById('message');
window.__status = { ok: false };

function showMessage(text) { messageEl.hidden = false; messageEl.textContent = text; }

async function main() {
  let gpu;
  try {
    gpu = await initWebGPU(canvas);
  } catch (e) {
    showMessage(e.message);
    window.__status = { ok: false, error: e.message };
    return;
  }
  const { device, context, format, adapter } = gpu;

  // Debug/observability hooks (and the buffer read-back they require) are opt-in
  // via "?debug" so they are not part of the default production surface.
  const DEBUG = new URLSearchParams(location.search).has('debug');

  // Surface GPU errors and device loss instead of silently wedging a dead device.
  let running = true;
  device.addEventListener('uncapturederror', (e) => console.error('WebGPU error:', e.error.message));
  device.lost.then((info) => {
    running = false;
    window.__status.ok = false;
    if (info.reason !== 'destroyed') showMessage('WebGPU device lost: ' + info.message);
  });

  const mesh = createClothMesh(CONFIG.grid, CONFIG.size);
  const markerCount = mesh.corners.length + 1; // pinned corners + driven vertex
  const buffers = createSimBuffers(device, mesh, DEBUG);
  const sim = await createSimulator(device, mesh, buffers, CONFIG.sim);
  const renderer = await createRenderer(device, format, markerCount);

  // The canvas fills the window (see css). Size its backing store to the CSS box
  // times devicePixelRatio so rendering stays crisp on HiDPI displays, and keep the
  // depth attachment and camera aspect in sync on resize. The WebGPU swap chain
  // auto-resizes to canvas.width/height, but the depth texture does not.
  const cam = CONFIG.camera;
  let depthTexture, depthView;
  function resize() {
    // The ResizeObserver outlives the device, so honor the same running guard frame()
    // does — once the device is lost, don't touch it (createTexture/writeBuffer would
    // hit a dead device). See the device.lost handler above.
    if (!running) return;
    const dpr = window.devicePixelRatio || 1;
    const maxDim = device.limits.maxTextureDimension2D;
    const w = clampInt(Math.round(canvas.clientWidth * dpr), 1, maxDim);
    const h = clampInt(Math.round(canvas.clientHeight * dpr), 1, maxDim);
    if (w === canvas.width && h === canvas.height && depthView) return;
    canvas.width = w;
    canvas.height = h;

    if (depthTexture) depthTexture.destroy();
    depthTexture = device.createTexture({
      size: [w, h],
      format: renderer.depthFormat,
      usage: GPUTextureUsage.RENDER_ATTACHMENT,
    });
    depthView = depthTexture.createView();

    device.queue.writeBuffer(renderer.cameraBuffer, 0,
      viewProjection(cam.eye, cam.center, cam.up, cam.fovy, w / h, cam.near, cam.far));
  }
  resize();
  new ResizeObserver(resize).observe(canvas);

  // Marker uniforms: pinned corners (tag 0 = red) then the driven vertex (tag 1 = cyan).
  const markerData = new Float32Array(markerCount * 4);
  mesh.corners.forEach((v, i) => {
    const [x, y, z] = readVertex(mesh.positions, v);
    markerData.set([x, y, z, 0], i * 4);
  });
  const drivenSlot = mesh.corners.length * 4;
  markerData[drivenSlot + 0] = mesh.drivenRest[0];
  markerData[drivenSlot + 2] = mesh.drivenRest[2];
  markerData[drivenSlot + 3] = 1;
  const updateMarkers = () => {
    markerData[drivenSlot + 1] = mesh.drivenRest[1] + CONFIG.sim.amplitude * Math.sin(CONFIG.sim.omega * sim.state.time);
    device.queue.writeBuffer(renderer.markersBuffer, 0, markerData);
  };

  window.__status = {
    ok: true,
    adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null,
    grid: mesh.N, vertexCount: mesh.vertexCount, numConstraints: mesh.numConstraints, numColors: mesh.numColors,
    corners: mesh.corners, driven: mesh.driven, frame: 0, time: 0, gravityOn: false,
  };

  // "Включить гравитацию" checkbox toggles the downward gravity force.
  const gravityCheckbox = document.getElementById('gravity');
  const applyGravity = () => {
    sim.setGravity(gravityCheckbox.checked);
    window.__status.gravityOn = gravityCheckbox.checked;
  };
  gravityCheckbox.addEventListener('change', applyGravity);
  applyGravity();

  const stepSim = () => sim.step(CONFIG.dt);
  if (DEBUG) setupDebug(device, buffers, mesh, sim, stepSim);

  function frame() {
    if (!running) return;
    stepSim();
    updateMarkers();

    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0.07, g: 0.08, b: 0.10, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: depthView,
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    pass.setPipeline(renderer.pipeline);
    pass.setBindGroup(0, renderer.bindGroup);
    pass.setVertexBuffer(0, buffers.position);
    pass.setIndexBuffer(buffers.index, 'uint32');
    pass.drawIndexed(mesh.indexCount);
    pass.end();
    device.queue.submit([encoder.finish()]);

    window.__status.frame++;
    window.__status.time = sim.state.time;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

// Read-only position readback used by the automated harness to assert pinning,
// driven-vertex motion and absence of NaNs.
function setupDebug(device, buffers, mesh, sim, stepSim) {
  const size = mesh.positions.byteLength;
  const readback = device.createBuffer({ size, usage: GPUBufferUsage.COPY_DST | GPUBufferUsage.MAP_READ });
  let busy = false;
  window.__debug = {
    // Advance the simulation by n frames without rendering (deterministic stepping).
    advance(n) {
      const frames = clampInt(n, 0, 100000);
      for (let i = 0; i < frames; i++) stepSim();
      return sim.state.time;
    },
    async sample(indices) {
      if (busy) return null;
      busy = true;
      let mapped = false;
      try {
        const encoder = device.createCommandEncoder();
        encoder.copyBufferToBuffer(buffers.position, 0, readback, 0, size);
        device.queue.submit([encoder.finish()]);
        await readback.mapAsync(GPUMapMode.READ);
        mapped = true;
        const arr = new Float32Array(readback.getMappedRange().slice(0));
        let nan = false;
        for (let i = 0; i < arr.length; i++) { if (!Number.isFinite(arr[i])) { nan = true; break; } }
        const positions = {};
        for (const idx of indices) positions[idx] = readVertex(arr, idx);
        return { time: sim.state.time, nan, positions };
      } finally {
        if (mapped) readback.unmap();
        busy = false;
      }
    },
  };
}

main().catch((e) => {
  showMessage(e.message);
  window.__status = { ok: false, error: e.message };
});
