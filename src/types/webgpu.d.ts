// Minimal WebGPU ambient declarations for TypeScript DOM builds without external @webgpu/types
interface GPUAdapter {
  requestDevice(): Promise<GPUDevice>;
}

interface GPU {
  requestAdapter(options?: { powerPreference?: 'low-power' | 'high-performance' }): Promise<GPUAdapter | null>;
  getPreferredCanvasFormat(): string;
}

interface Navigator {
  readonly gpu?: GPU;
}

interface GPUBuffer {
  destroy?(): void;
}

interface GPUTextureView {}

interface GPUTexture {
  createView(): GPUTextureView;
  destroy(): void;
}

interface GPUSampler {}
interface GPUBindGroupLayout {}
interface GPUBindGroup {}
interface GPUShaderModule {}

interface GPURenderPipeline {
  getBindGroupLayout(index: number): GPUBindGroupLayout;
}

interface GPURenderPassEncoder {
  setPipeline(pipeline: GPURenderPipeline): void;
  setBindGroup(index: number, bindGroup: GPUBindGroup): void;
  draw(vertexCount: number): void;
  end(): void;
}

interface GPUCommandEncoder {
  beginRenderPass(descriptor: {
    colorAttachments: Array<{
      view: GPUTextureView;
      clearValue: { r: number; g: number; b: number; a: number };
      loadOp: 'clear' | 'load';
      storeOp: 'store' | 'discard';
    }>;
  }): GPURenderPassEncoder;
  finish(): unknown;
}

interface GPUQueue {
  copyExternalImageToTexture(
    source: { source: TexImageSource },
    destination: { texture: GPUTexture; colorSpace?: string },
    copySize: [number, number],
  ): void;
  writeBuffer(buffer: GPUBuffer, bufferOffset: number, data: BufferSource | ArrayBufferLike, dataOffset?: number, size?: number): void;
  writeTexture(
    destination: { texture: GPUTexture },
    data: BufferSource | ArrayBufferLike,
    dataLayout: { offset?: number; bytesPerRow?: number; rowsPerImage?: number },
    size: [number, number] | [number, number, number],
  ): void;
  submit(commandBuffers: unknown[]): void;
}

interface GPUDevice {
  readonly queue: GPUQueue;
  readonly limits?: { maxTextureDimension2D?: number };
  createShaderModule(descriptor: { code: string }): GPUShaderModule;
  createRenderPipeline(descriptor: unknown): GPURenderPipeline;
  createSampler(descriptor: { magFilter?: string; minFilter?: string; addressModeU?: string; addressModeV?: string; addressModeW?: string }): GPUSampler;
  createBuffer(descriptor: { size: number; usage: number }): GPUBuffer;
  createTexture(descriptor: { size: [number, number] | [number, number, number]; dimension?: '1d' | '2d' | '3d'; format: string; usage: number }): GPUTexture;
  createBindGroup(descriptor: {
    layout: GPUBindGroupLayout;
    entries: Array<{ binding: number; resource: unknown }>;
  }): GPUBindGroup;
  createCommandEncoder(): GPUCommandEncoder;
}

interface GPUCanvasContext {
  configure(config: { device: GPUDevice; format: string; alphaMode?: string; colorSpace?: string }): void;
  getCurrentTexture(): GPUTexture;
}

interface HTMLCanvasElement {
  getContext(contextId: 'webgpu'): GPUCanvasContext | null;
  captureStream(frameRequestRate?: number): MediaStream;
}

declare const GPUBufferUsage: {
  UNIFORM: number;
  COPY_DST: number;
};

declare const GPUTextureUsage: {
  TEXTURE_BINDING: number;
  COPY_DST: number;
  RENDER_ATTACHMENT: number;
};
