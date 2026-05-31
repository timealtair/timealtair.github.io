import { loadText } from './gpu.js';

// Render pipeline that consumes the position buffer as a 16-byte-stride vertex
// buffer (xyz + pad) and draws the indexed triangle grid with a depth buffer.

export async function createRenderer(device, format, depthFormat = 'depth24plus') {
  const code = await loadText(new URL('../shaders/render.wgsl', import.meta.url));
  const module = device.createShaderModule({ code });

  const cameraBuffer = device.createBuffer({
    size: 64, // one mat4x4<f32>
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const markersBuffer = device.createBuffer({
    size: 5 * 16, // 5 × vec4f (4 corners + driven)
    usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
  });

  const pipeline = device.createRenderPipeline({
    layout: 'auto',
    vertex: {
      module,
      entryPoint: 'vs',
      buffers: [{ arrayStride: 16, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }],
    },
    fragment: { module, entryPoint: 'fs', targets: [{ format }] },
    primitive: { topology: 'triangle-list', cullMode: 'none' },
    depthStencil: { format: depthFormat, depthWriteEnabled: true, depthCompare: 'less' },
  });

  const bindGroup = device.createBindGroup({
    layout: pipeline.getBindGroupLayout(0),
    entries: [
      { binding: 0, resource: { buffer: cameraBuffer } },
      { binding: 1, resource: { buffer: markersBuffer } },
    ],
  });

  return { pipeline, bindGroup, cameraBuffer, markersBuffer, depthFormat };
}
