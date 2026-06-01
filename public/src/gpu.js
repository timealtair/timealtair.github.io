// WebGPU device/context bring-up. Falls back to the software (SwiftShader)
// adapter so the app also runs in GPU-less / headless environments.

/**
 * @param {HTMLCanvasElement} canvas
 * @returns {Promise<{adapter: GPUAdapter, device: GPUDevice,
 *   context: GPUCanvasContext, format: GPUTextureFormat}>}
 */
export async function initWebGPU(canvas) {
  if (!navigator.gpu) {
    // navigator.gpu is gated on a secure context, so an insecure origin
    // (a LAN IP or hostname over plain http://, or file://) hides it even in
    // a WebGPU-capable browser. Distinguish that remediable case from a
    // browser that genuinely lacks WebGPU.
    if (!window.isSecureContext) {
      throw new Error(
        'WebGPU needs a secure context. Open this page via ' +
        'http://localhost or http://127.0.0.1, or serve it over HTTPS ' +
        '(a LAN IP/hostname over plain http://, or file://, will not work).');
    }
    throw new Error(
      'WebGPU is not supported by this browser (navigator.gpu is missing).');
  }
  let adapter = await navigator.gpu.requestAdapter(
    { powerPreference: 'high-performance' });
  if (!adapter) adapter = await navigator.gpu.requestAdapter(
    { forceFallbackAdapter: true });
  if (!adapter) throw new Error('No WebGPU adapter is available.');

  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  if (!context) {
    throw new Error('Failed to get a WebGPU canvas context.');
  }
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  return { adapter, device, context, format };
}

// Fetch a WGSL (or any text) asset, resolved relative to the caller via
// import.meta.url.
/**
 * @param {string | URL} url
 * @returns {Promise<string>}
 */
export async function loadText(url) {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error('Failed to load ' + url + ' (HTTP ' + res.status + ')');
  }
  return res.text();
}
