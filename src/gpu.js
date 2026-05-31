// WebGPU device/context bring-up. Falls back to the software (SwiftShader)
// adapter so the app also runs in GPU-less / headless environments.

export async function initWebGPU(canvas) {
  if (!navigator.gpu) {
    throw new Error('WebGPU is not supported by this browser (navigator.gpu is missing).');
  }
  let adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
  if (!adapter) adapter = await navigator.gpu.requestAdapter({ forceFallbackAdapter: true });
  if (!adapter) throw new Error('No WebGPU adapter is available.');

  const device = await adapter.requestDevice();
  const context = canvas.getContext('webgpu');
  const format = navigator.gpu.getPreferredCanvasFormat();
  context.configure({ device, format, alphaMode: 'opaque' });

  return { adapter, device, context, format };
}

// Fetch a WGSL (or any text) asset, resolved relative to the caller via import.meta.url.
export async function loadText(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error('Failed to load ' + url + ' (HTTP ' + res.status + ')');
  return res.text();
}
