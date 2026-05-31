import { initWebGPU } from './gpu.js';
import { createClothMesh } from './mesh.js';
import { createRenderer } from './render.js';
import { viewProjection } from './math.js';

const CONFIG = {
  grid: 32,
  size: 2.0,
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

  const mesh = createClothMesh(CONFIG.grid, CONFIG.size);

  const positionBuffer = device.createBuffer({
    size: mesh.positions.byteLength,
    usage: GPUBufferUsage.VERTEX | GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(positionBuffer, 0, mesh.positions);

  const indexBuffer = device.createBuffer({
    size: mesh.indices.byteLength,
    usage: GPUBufferUsage.INDEX | GPUBufferUsage.COPY_DST,
  });
  device.queue.writeBuffer(indexBuffer, 0, mesh.indices);

  const renderer = await createRenderer(device, format);

  const depthTexture = device.createTexture({
    size: [canvas.width, canvas.height],
    format: renderer.depthFormat,
    usage: GPUTextureUsage.RENDER_ATTACHMENT,
  });

  const aspect = canvas.width / canvas.height;
  const cam = CONFIG.camera;
  const viewProj = viewProjection(cam.eye, cam.center, cam.up, cam.fovy, aspect, cam.near, cam.far);
  device.queue.writeBuffer(renderer.cameraBuffer, 0, viewProj);

  window.__status = {
    ok: true,
    adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null,
    grid: mesh.N, vertexCount: mesh.vertexCount, indexCount: mesh.indexCount,
    corners: mesh.corners, driven: mesh.driven, frame: 0,
  };

  function frame() {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0.07, g: 0.08, b: 0.10, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
      depthStencilAttachment: {
        view: depthTexture.createView(),
        depthClearValue: 1.0,
        depthLoadOp: 'clear',
        depthStoreOp: 'store',
      },
    });
    pass.setPipeline(renderer.pipeline);
    pass.setBindGroup(0, renderer.bindGroup);
    pass.setVertexBuffer(0, positionBuffer);
    pass.setIndexBuffer(indexBuffer, 'uint32');
    pass.drawIndexed(mesh.indexCount);
    pass.end();
    device.queue.submit([encoder.finish()]);
    window.__status.frame++;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main();
