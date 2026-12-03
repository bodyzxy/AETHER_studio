import shaderSource from './shaders/colorGrade.wgsl?raw';
import {
  MAX_GPU_NODES,
  SOURCE_PORT_ID,
  compileDagPlan,
  type GradeSceneState,
} from '../types/grading';

export type ActiveBackend = 'WebGPU' | 'WebGL2' | 'Canvas2D';

export interface ScopeTelemetry {
  paradeR: Uint8Array;
  paradeG: Uint8Array;
  paradeB: Uint8Array;
  vectorPoints: Float32Array;
}

const VEC4S_PER_NODE = 9;
const TOTAL_FLOATS = (2 + MAX_GPU_NODES * VEC4S_PER_NODE) * 4; // 74 * 4 = 296 floats

function packSceneUniforms(scene: GradeSceneState): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(TOTAL_FLOATS * 4);
  const out = new Float32Array(buf);

  const plan = compileDagPlan(scene.nodes, scene.outputInputIds);
  const steps = plan.steps.slice(0, MAX_GPU_NODES);

  out[0] = scene.splitPosition;
  out[1] = scene.splitEnabled ? 1 : 0;
  out[2] = steps.length;
  out[3] = scene.grain;

  // Compute Output Sink registers (supports parallel branch merge directly into Output)
  const regLookup = new Map<string, number>();
  regLookup.set(SOURCE_PORT_ID, 0);
  for (const s of steps) {
    regLookup.set(s.node.id, s.outReg);
  }
  const outRegs = scene.outputInputIds
    .map((id) => regLookup.get(id))
    .filter((r): r is number => r !== undefined);

  out[4] = outRegs[0] ?? 0;
  out[5] = outRegs.length > 1 ? outRegs[1] : -1;
  out[6] = 0;
  out[7] = 0;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const p = step.node.params;
    const base = 8 + i * VEC4S_PER_NODE * 4;

    out[base + 0] = p.exposure;
    out[base + 1] = p.contrast;
    out[base + 2] = p.saturation;
    out[base + 3] = p.temperature;

    out[base + 4] = p.tint;
    out[base + 5] = p.highlights;
    out[base + 6] = p.shadows;
    out[base + 7] = p.lutIntensity;

    out[base + 8] = p.lift.r;
    out[base + 9] = p.lift.g;
    out[base + 10] = p.lift.b;
    out[base + 11] = p.lift.master;

    out[base + 12] = p.gamma.r;
    out[base + 13] = p.gamma.g;
    out[base + 14] = p.gamma.b;
    out[base + 15] = p.gamma.master;

    out[base + 16] = p.gain.r;
    out[base + 17] = p.gain.g;
    out[base + 18] = p.gain.b;
    out[base + 19] = p.gain.master;

    out[base + 20] = p.curvePoints[0];
    out[base + 21] = p.curvePoints[1];
    out[base + 22] = p.curvePoints[2];
    out[base + 23] = p.curvePoints[3];

    out[base + 24] = p.curvePoints[4];
    out[base + 25] = p.lutPresetId;
    out[base + 26] = p.mix;
    out[base + 27] = p.vignette;

    const signedFeather = p.maskEnabled ? (p.maskInvert ? -p.maskFeather : p.maskFeather) : 0;
    out[base + 28] = signedFeather;
    out[base + 29] = p.maskX;
    out[base + 30] = p.maskY;
    out[base + 31] = p.maskRadius;

    out[base + 32] = step.inRegA;
    out[base + 33] = step.inRegB;
    out[base + 34] = step.outReg;
    out[base + 35] = step.node.enabled ? 1 : 0;
  }

  return out;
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
uniform vec4 u_global0;
uniform vec4 u_global1;
uniform vec4 u_nodes[72];

vec3 srgbToLin(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, lessThanEqual(c, vec3(0.04045)));
}
vec3 linToSrgb(vec3 c) {
  vec3 cl = max(c, vec3(0.0));
  return clamp(mix(1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, cl * 12.92, lessThanEqual(cl, vec3(0.0031308))), 0.0, 1.0);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

float curve5(float l, vec4 v5, vec4 v6) {
  float x = clamp(l, 0.0, 1.0);
  if (x < 0.25) return mix(v5.x, v5.y, smoothstep(0.0, 0.25, x));
  if (x < 0.5) return mix(v5.y, v5.z, smoothstep(0.25, 0.5, x));
  if (x < 0.75) return mix(v5.z, v5.w, smoothstep(0.5, 0.75, x));
  return mix(v5.w, v6.x, smoothstep(0.75, 1.0, x));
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

vec3 evalNode(vec3 srcSrgb, int idx) {
  int b = idx * 9;
  vec4 v0 = u_nodes[b];
  vec4 v1 = u_nodes[b + 1];
  vec4 v2 = u_nodes[b + 2];
  vec4 v3 = u_nodes[b + 3];
  vec4 v4 = u_nodes[b + 4];
  vec4 v5 = u_nodes[b + 5];
  vec4 v6 = u_nodes[b + 6];
  vec4 v7 = u_nodes[b + 7];

  vec3 col = srgbToLin(srcSrgb) * exp2(v0.x);
  col *= vec3(1.0 + v0.w * 0.18, 1.0 - v1.x * 0.14, 1.0 - v0.w * 0.18);

  vec3 liftOff = v2.rgb + v2.w;
  vec3 gamP = max(vec3(0.2), 1.0 / (1.0 + v3.rgb + v3.w));
  vec3 gainM = max(vec3(0.05), 1.0 + v4.rgb + v4.w);
  col = pow(max(col * gainM + liftOff * 0.25, vec3(0.0)), gamP);

  float lp = luma(col);
  col *= 1.0 + v1.z * (1.0 - smoothstep(0.0, 0.45, lp)) * 0.65 + v1.y * smoothstep(0.55, 1.0, lp) * 0.55;
  col = max(0.18 * pow(max(col / 0.18, vec3(0.0001)), vec3(v0.y)), vec3(0.0));

  vec3 outC = linToSrgb(col);
  float ld = luma(outC);
  if (ld > 0.0001) outC *= (curve5(ld, v5, v6) / ld);
  outC = mix(vec3(luma(outC)), outC, v0.z);

  int lid = int(floor(v6.y + 0.5));
  if (lid > 0 && v1.w > 0.001) outC = mix(outC, filmLut(outC, lid), v1.w);

  if (v6.w > 0.001) {
    float dist = distance(v_uv, vec2(0.5)) * 1.4142;
    outC *= 1.0 - smoothstep(0.45, 1.2, dist) * v6.w * 0.72;
  }

  float alpha = v6.z;
  if (abs(v7.x) > 0.001) {
    float f = abs(v7.x);
    float d = length(vec2((v_uv.x - v7.y) * 1.7777, v_uv.y - v7.z));
    float inside = 1.0 - smoothstep(max(0.01, v7.w - f * 0.5), v7.w + f * 0.5, d);
    if (v7.x < 0.0) inside = 1.0 - inside;
    alpha *= inside;
  }

  return clamp(mix(srcSrgb, outC, clamp(alpha, 0.0, 1.0)), 0.0, 1.0);
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  if (u_global0.y > 0.5 && v_uv.x < u_global0.x) {
    outColor = src;
    return;
  }

  vec3 regs[9];
  regs[0] = src.rgb;
  int count = min(int(floor(u_global0.z + 0.5)), 8);

  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    vec4 route = u_nodes[i * 9 + 8];
    int regA = clamp(int(floor(route.x + 0.5)), 0, 8);
    int regB = int(floor(route.y + 0.5));
    int outR = clamp(int(floor(route.z + 0.5)), 1, 8);
    bool enabled = route.w > 0.5;

    vec3 baseCol = regs[regA];
    if (regB >= 0 && regB <= 8) {
      baseCol = mix(baseCol, regs[regB], 0.5);
    }
    regs[outR] = enabled ? evalNode(baseCol, i) : baseCol;
  }

  int outA = clamp(int(floor(u_global1.x + 0.5)), 0, 8);
  int outB = int(floor(u_global1.y + 0.5));
  vec3 finalCol = regs[outA];
  if (outB >= 0 && outB <= 8) {
    finalCol = mix(finalCol, regs[outB], 0.5);
  }
  outColor = vec4(finalCol, src.a);
}`;

export class GpuGradingRenderer {
  public backend: ActiveBackend = 'Canvas2D';
  private canvas: HTMLCanvasElement;

  private gpuDevice: GPUDevice | null = null;
  private gpuContext: GPUCanvasContext | null = null;
  private gpuPipeline: GPURenderPipeline | null = null;
  private gpuSampler: GPUSampler | null = null;
  private gpuUniformBuffer: GPUBuffer | null = null;
  private gpuTexture: GPUTexture | null = null;
  private gpuBindGroup: GPUBindGroup | null = null;
  private texWidth = 0;
  private texHeight = 0;

  private gl: WebGL2RenderingContext | null = null;
  private glProgram: WebGLProgram | null = null;
  private glTex: WebGLTexture | null = null;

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
              size: TOTAL_FLOATS * 4,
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

  renderFrame(source: TexImageSource, sourceWidth: number, sourceHeight: number, scene: GradeSceneState): ScopeTelemetry | null {
    if (sourceWidth === 0 || sourceHeight === 0) return null;
    const scale = Math.min(1, 1920 / Math.max(sourceWidth, sourceHeight));
    const targetW = Math.max(2, Math.round(sourceWidth * scale));
    const targetH = Math.max(2, Math.round(sourceHeight * scale));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    const uniforms = packSceneUniforms(scene);

    if (this.backend === 'WebGPU' && this.gpuDevice && this.gpuContext && this.gpuPipeline && this.gpuUniformBuffer && this.gpuSampler) {
      try {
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
        return this.sampleScopesFromCanvas();
      } catch {
        // If WebGPU fails texture import on a given driver/video frame, drop down safely to WebGL2/2D
        const gl = this.canvas.getContext('webgl2', { preserveDrawingBuffer: true });
        if (gl) {
          this.gl = gl;
          this.initWebGL2(gl);
          this.backend = 'WebGL2';
        } else {
          this.backend = 'Canvas2D';
        }
      }
    }

    if (this.backend === 'WebGL2' && this.gl && this.glProgram && this.glTex) {
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.glProgram);
      gl.bindTexture(gl.TEXTURE_2D, this.glTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_global0'), uniforms.subarray(0, 4));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_global1'), uniforms.subarray(4, 8));
      gl.uniform4fv(gl.getUniformLocation(this.glProgram, 'u_nodes'), uniforms.subarray(8));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else {
      const ctx2d = this.canvas.getContext('2d');
      if (ctx2d && (source instanceof HTMLVideoElement || source instanceof HTMLImageElement || source instanceof HTMLCanvasElement)) {
        ctx2d.drawImage(source, 0, 0, this.canvas.width, this.canvas.height);
      }
    }

    return this.sampleScopesFromCanvas();
  }

  /**
   * Renders a full-quality graded frame onto a dedicated preserveDrawingBuffer canvas
   * and exports it as a Blob, guaranteeing non-blank PNG/JPEG/WebP capture even under WebGPU.
   */
  async captureGradedBlob(
    source: TexImageSource,
    sourceWidth: number,
    sourceHeight: number,
    scene: GradeSceneState,
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp' = 'image/png',
    quality = 0.96,
  ): Promise<Blob | null> {
    if (sourceWidth === 0 || sourceHeight === 0) return null;

    const exportCanvas = document.createElement('canvas');
    exportCanvas.width = sourceWidth;
    exportCanvas.height = sourceHeight;

    const gl = exportCanvas.getContext('webgl2', { preserveDrawingBuffer: true });
    if (gl) {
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

      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      const uniforms = packSceneUniforms(scene);
      gl.viewport(0, 0, sourceWidth, sourceHeight);
      gl.useProgram(prog);
      gl.uniform4fv(gl.getUniformLocation(prog, 'u_global0'), uniforms.subarray(0, 4));
      gl.uniform4fv(gl.getUniformLocation(prog, 'u_global1'), uniforms.subarray(4, 8));
      gl.uniform4fv(gl.getUniformLocation(prog, 'u_nodes'), uniforms.subarray(8));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
      gl.finish();
    } else {
      const ctx = exportCanvas.getContext('2d');
      if (ctx && (source instanceof HTMLVideoElement || source instanceof HTMLImageElement || source instanceof HTMLCanvasElement)) {
        ctx.drawImage(source, 0, 0, sourceWidth, sourceHeight);
      }
    }

    return new Promise((resolve) => {
      exportCanvas.toBlob((blob) => resolve(blob), mimeType, quality);
    });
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
