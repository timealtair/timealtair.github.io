import { initWebGPU } from './gpu.js';

const canvas = document.getElementById('gpu-canvas');
const messageEl = document.getElementById('message');

// Debug surface read by the automated screenshot harness.
window.__status = { ok: false };

function showMessage(text) {
  messageEl.hidden = false;
  messageEl.textContent = text;
}

async function main() {
  let gpu;
  try {
    gpu = await initWebGPU(canvas);
  } catch (e) {
    showMessage(e.message);
    window.__status = { ok: false, error: e.message };
    return;
  }

  const { device, context, adapter } = gpu;
  window.__status = {
    ok: true,
    adapter: adapter.info ? { vendor: adapter.info.vendor, architecture: adapter.info.architecture } : null,
    frame: 0,
  };

  function frame() {
    const encoder = device.createCommandEncoder();
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: context.getCurrentTexture().createView(),
        clearValue: { r: 0.10, g: 0.18, b: 0.24, a: 1 },
        loadOp: 'clear',
        storeOp: 'store',
      }],
    });
    pass.end();
    device.queue.submit([encoder.finish()]);
    window.__status.frame++;
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
}

main();
