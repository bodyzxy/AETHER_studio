import shaderSource from './shaders/colorGrade.wgsl?raw';
import type { GradeParams } from '../types/grading';

export type ActiveBackend = 'WebGPU' | 'WebGL2' | 'Canvas2D';

export interface ScopeTelemetry {
  paradeR: Uint8Array;
  paradeG: Uint8Array;
  paradeB: Uint8Array;
  vectorPoints: Float32Array; // packed [u, v] pairs in [-1, 1]
}

function packUniforms(params: GradeParams, width: number, height: number): Float32Array<ArrayBuffer> {
  return new Float32Array([
    params.exposure, params.contrast, params.saturation, params.temperature,
    params.tint, params.highlights, params.shadows, params.lutIntensity,
    params.lift.r, params.lift.g, params.lift.b, params.lift.master,
    params.gamma.r, params.gamma.g, params.gamma.b, params.gamma.master,
    params.gain.r, params.gain.g, params.gain.b, params.gain.master,
    params.curvePoints[0], params.curvePoints[1], params.curvePoints[2], params.curvePoints[3],
    params.curvePoints[4], params.splitPosition, params.splitEnabled ? 1 : 0, params.lutPresetId,
    params.vignette, params.grain, width, height,
  ]);
}

const GLSL_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2((a_pos.x + 1.0) * 0.5, 1.0 - (a_pos.y + 1.0) * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const GLSL_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
uniform vec4 u_primaryA;
uniform vec4 u_primaryB;
uniform vec4 u_lift;
uniform vec4 u_gamma;
uniform vec4 u_gain;
uniform vec4 u_curveA;
uniform vec4 u_curveB;
uniform vec4 u_effects;

vec3 srgbToLin(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, lessThanEqual(c, vec3(0.04045)));
}
vec3 linToSrgb(vec3 c) {
  vec3 cl = max(c, vec3(0.0));
  return clamp(mix(1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, cl * 12.92, lessThanEqual(cl, vec3(0.0031308))), 0.0, 1.0);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }

float curve5(float l) {
  float x = clamp(l, 0.0, 1.0);
  if (x < 0.25) return mix(u_curveA.x, u_curveA.y, smoothstep(0.0, 0.25, x));
  if (x < 0.5) return mix(u_curveA.y, u_curveA.z, smoothstep(0.25, 0.5, x));
  if (x < 0.75) return mix(u_curveA.z, u_curveA.w, smoothstep(0.5, 0.75, x));
  return mix(u_curveA.w, u_curveB.x, smoothstep(0.75, 1.0, x));
}

vec3 filmLut(vec3 c, int id) {
  float lum = luma(c);
  if (id == 1) {
    return mix(vec3(c.r * 0.92, c.g * 1.01, c.b * 1.07), vec3(c.r * 1.08, c.g * 1.01, c.b * 0.90), smoothstep(0.15, 0.75, lum));
  } else if (id == 2) {
    float rm = clamp((c.r - max(c.g, c.b)) * 3.5, 0.0, 1.0);
    return mix(vec3(pow(lum, 0.95)), c * vec3(1.14, 0.95, 0.95), rm * 0.85);
  } else if (id == 3) {
    return mix(vec3(c.r * 0.95 + 0.015, c.g * 1.02, c.b * 1.11), c * vec3(1.04, 0.98, 1.06), smoothstep(0.3, 0.9, lum));
  } else if (id == 4) {
    vec3 des = mix(vec3(lum), c, 0.42);
    return clamp((des - 0.5) * 1.28 + 0.5, 0.0, 1.0);
  }
  return c;
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  if (u_curveB.z > 0.5 && v_uv.x < u_curveB.y) {
    outColor = src;
    return;
  }
  vec3 col = srgbToLin(src.rgb) * exp2(u_primaryA.x);
  col *= vec3(1.0 + u_primaryA.w * 0.18, 1.0 - u_primaryB.x * 0.14, 1.0 - u_primaryA.w * 0.18);
  vec3 liftOff = u_lift.rgb + u_lift.w;
  vec3 gainM = max(vec3(0.05), 1.0 + u_gain.rgb + u_gain.w);
  vec3 gamP = max(vec3(0.2), 1.0 / (1.0 + u_gamma.rgb + u_gamma.w));
  col = pow(max(col * gainM + liftOff * 0.25, vec3(0.0)), gamP);

  float lp = luma(col);
  col *= 1.0 + u_primaryB.z * (1.0 - smoothstep(0.0, 0.45, lp)) * 0.65 + u_primaryB.y * smoothstep(0.55, 1.0, lp) * 0.55;
  col = max(0.18 * pow(max(col / 0.18, vec3(0.0001)), vec3(u_primaryA.y)), vec3(0.0));

  vec3 g = linToSrgb(mix(col, aces(col), 0.35));
  float ld = luma(g);
  if (ld > 0.0001) g *= (curve5(ld) / ld);
  g = mix(vec3(luma(g)), g, u_primaryA.z);
  int lid = int(floor(u_curveB.w + 0.5));
  if (lid > 0 && u_primaryB.w > 0.001) g = mix(g, filmLut(g, lid), u_primaryB.w);
  if (u_effects.x > 0.001) {
    float dist = distance(v_uv, vec2(0.5)) * 1.4142;
    g *= 1.0 - smoothstep(0.45, 1.2, dist) * u_effects.x * 0.72;
  }
  outColor = vec4(clamp(g, 0.0, 1.0), src.a);
}`;

export class GpuGradingRenderer {
  public backend: ActiveBackend = 'Canvas2D';
  private canvas: HTMLCanvasElement;

  // WebGPU state
  private gpuDevice: GPUDevice | null = null;
  private gpuContext: GPUCanvasContext | null = null;
  private gpuPipeline: GPURenderPipeline | null = null;
  private gpuSampler: GPUSampler | null = null;
  private gpuUniformBuffer: GPUBuffer | null = null;
  private gpuTexture: GPUTexture | null = null;
  private gpuBindGroup: GPUBindGroup | null = null;
  private texWidth = 0;
  private texHeight = 0;

  // WebGL2 fallback state
  private gl: WebGL2RenderingContext | null = null;
  private glProgram: WebGLProgram | null = null;
  private glTex: WebGLTexture | null = null;

  // Scope sampling scratch canvas
  private scopeCanvas: HTMLCanvasElement;
  private scopeCtx: CanvasRenderingContext2D | null;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.scopeCanvas = document.createElement('canvas');
    this.scopeCanvas.width = 96;
    this.scopeCanvas.height = 54;
    this.scopeCtx = this.scopeCanvas.getContext('2d', { willReadFrequently: true });
  }

  async init(): Promise<ActiveBackend> {
    if (typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (adapter) {
          this.gpuDevice = await adapter.requestDevice();
          this.gpuContext = this.canvas.getContext('webgpu');
          if (this.gpuContext) {
            const format = navigator.gpu.getPreferredCanvasFormat();
            this.gpuContext.configure({ device: this.gpuDevice, format, alphaMode: 'premultiplied' });
            const module = this.gpuDevice.createShaderModule({ code: shaderSource });
            this.gpuPipeline = this.gpuDevice.createRenderPipeline({
              layout: 'auto',
              vertex: { module, entryPoint: 'vs_main' },
              fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
              primitive: { topology: 'triangle-list' },
            });
            this.gpuSampler = this.gpuDevice.createSampler({ magFilter: 'linear', minFilter: 'linear' });
            this.gpuUniformBuffer = this.gpuDevice.createBuffer({
              size: 32 * 4,
              usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST,
            });
            this.backend = 'WebGPU';
            return this.backend;
          }
        }
      } catch {
        // Fall through to WebGL2
      }
    }

    const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true });
    if (gl) {
      this.gl = gl;
      this.initWebGL2(gl);
      this.backend = 'WebGL2';
      return this.backend;
    }

    this.backend = 'Canvas2D';
    return this.backend;
  }

  private initWebGL2(gl: WebGL2RenderingContext) {
    const compile = (type: number, src: string) => {
      const sh = gl.createShader(type)!;
      gl.shaderSource(sh, src);
      gl.compileShader(sh);
      return sh;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl.VERTEX_SHADER, GLSL_VS));
    gl.attachShader(prog, compile(gl.FRAGMENT_SHADER, GLSL_FS));
    gl.linkProgram(prog);
    this.glProgram = prog;

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.glTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.glTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  renderFrame(source: TexImageSource, sourceWidth: number, sourceHeight: number, params: GradeParams): ScopeTelemetry | null {
    if (sourceWidth === 0 || sourceHeight === 0) return null;

    if (this.backend === 'WebGPU' && this.gpuDevice && this.gpuContext && this.gpuPipeline && this.gpuUniformBuffer && this.gpuSampler) {
      if (!this.gpuTexture || this.texWidth !== sourceWidth || this.texHeight !== sourceHeight) {
        this.gpuTexture?.destroy();
        this.gpuTexture = this.gpuDevice.createTexture({
          size: [sourceWidth, sourceHeight],
          format: 'rgba8unorm',
          usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
        });
        this.texWidth = sourceWidth;
        this.texHeight = sourceHeight;
        this.gpuBindGroup = this.gpuDevice.createBindGroup({
          layout: this.gpuPipeline.getBindGroupLayout(0),
          entries: [
            { binding: 0, resource: this.gpuSampler },
            { binding: 1, resource: this.gpuTexture.createView() },
            { binding: 2, resource: { buffer: this.gpuUniformBuffer } },
          ],
        });
      }

      this.gpuDevice.queue.copyExternalImageToTexture(
        { source },
        { texture: this.gpuTexture },
        [sourceWidth, sourceHeight],
      );
      const uniforms = packUniforms(params, this.canvas.width, this.canvas.height);
      this.gpuDevice.queue.writeBuffer(this.gpuUniformBuffer, 0, uniforms.buffer, uniforms.byteOffset, uniforms.byteLength);

      const encoder = this.gpuDevice.createCommandEncoder();
      const pass = encoder.beginRenderPass({
        colorAttachments: [{
          view: this.gpuContext.getCurrentTexture().createView(),
          clearValue: { r: 0.08, g: 0.09, b: 0.1, a: 1 },
          loadOp: 'clear',
          storeOp: 'store',
        }],
      });
      pass.setPipeline(this.gpuPipeline);
      pass.setBindGroup(0, this.gpuBindGroup!);
      pass.draw(6);
      pass.end();
      this.gpuDevice.queue.submit([encoder.finish()]);
    } else if (this.backend === 'WebGL2' && this.gl && this.glProgram && this.glTex) {
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.glProgram);
      gl.bindTexture(gl.TEXTURE_2D, this.glTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      const u = packUniforms(params, this.canvas.width, this.canvas.height);
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_primaryA'), u.subarray(0, 4));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_primaryB'), u.subarray(4, 8));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_lift'), u.subarray(8, 12));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_gamma'), u.subarray(12, 16));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_gain'), u.subarray(16, 20));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_curveA'), u.subarray(20, 24));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_curveB'), u.subarray(24, 28));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_effects'), u.subarray(28, 32));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    }

    return this.sampleScopesFromCanvas();
  }

  private sampleScopesFromCanvas(): ScopeTelemetry | null {
    if (!this.scopeCtx) return null;
    const w = this.scopeCanvas.width;
    const h = this.scopeCanvas.height;
    try {
      this.scopeCtx.drawImage(this.canvas, 0, 0, w, h);
      const img = this.scopeCtx.getImageData(0, 0, w, h).data;
      const paradeR = new Uint8Array(w);
      const paradeG = new Uint8Array(w);
      const paradeB = new Uint8Array(w);
      const vectorPoints = new Float32Array(w * h * 2);
      let vp = 0;

      for (let x = 0; x < w; x++) {
        let sumR = 0;
        let sumG = 0;
        let sumB = 0;
        for (let y = 0; y < h; y++) {
          const idx = (y * w + x) * 4;
          const r = img[idx];
          const g = img[idx + 1];
          const b = img[idx + 2];
          sumR += r;
          sumG += g;
          sumB += b;
          if ((x + y) % 2 === 0) {
            const cb = -0.1687 * (r / 255) - 0.3313 * (g / 255) + 0.5 * (b / 255);
            const cr = 0.5 * (r / 255) - 0.4187 * (g / 255) - 0.0813 * (b / 255);
            vectorPoints[vp++] = cb * 2.0;
            vectorPoints[vp++] = -cr * 2.0;
          }
        }
        paradeR[x] = Math.round(sumR / h);
        paradeG[x] = Math.round(sumG / h);
        paradeB[x] = Math.round(sumB / h);
      }
      return { paradeR, paradeG, paradeB, vectorPoints: vectorPoints.subarray(0, vp) };
    } catch {
      return null;
    }
  }
}
