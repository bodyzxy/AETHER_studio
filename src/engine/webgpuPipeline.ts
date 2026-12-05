import shaderSource from './shaders/colorGrade.wgsl?raw';
import {
  MAX_GPU_NODES,
  SOURCE_PORT_ID,
  compileDagPlan,
  type GradeSceneState,
} from '../types/grading';
import { createIdentityCubeLut, type ParsedCubeLut } from '../utils/cubeLutParser';

export type ActiveBackend = 'WebGPU' | 'WebGL2' | 'Canvas2D';

export interface ScopeTelemetry {
  width: number;
  height: number;
  paradeR: Uint8Array;
  paradeG: Uint8Array;
  paradeB: Uint8Array;
  /** Flattened [96 x 48] luma density matrix for Luma Waveform */
  waveformBins: Uint8Array;
  /** 64-bin normalized RGB Histograms */
  histR: Uint8Array;
  histG: Uint8Array;
  histB: Uint8Array;
  vectorPoints: Float32Array;
}

const VEC4S_PER_NODE = 19;
const HEADER_VEC4S = 7;
const TOTAL_FLOATS = (HEADER_VEC4S + MAX_GPU_NODES * VEC4S_PER_NODE) * 4;

const MASK_SHAPE_ID: Record<string, number> = {
  ellipse: 0,
  rect: 1,
  gradient: 2,
  polygon: 3,
};

function packSceneUniforms(
  scene: GradeSceneState,
  activeLut: ParsedCubeLut,
  frameSeed: number,
): Float32Array<ArrayBuffer> {
  const buf = new ArrayBuffer(TOTAL_FLOATS * 4);
  const out = new Float32Array(buf);

  const plan = compileDagPlan(scene.nodes, scene.outputInputIds);
  const steps = plan.steps.slice(0, MAX_GPU_NODES);

  out[0] = scene.splitPosition;
  out[1] = scene.splitEnabled ? 1 : 0;
  out[2] = steps.length;
  out[3] = frameSeed;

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
  out[6] = activeLut.size;
  out[7] = 0;

  out[8] = activeLut.domainMin[0];
  out[9] = activeLut.domainMin[1];
  out[10] = activeLut.domainMin[2];
  out[11] = scene.transitionType ?? 0;

  out[12] = activeLut.domainMax[0];
  out[13] = activeLut.domainMax[1];
  out[14] = activeLut.domainMax[2];
  out[15] = scene.transitionProgress ?? 1;

  const polyNode =
    steps.find((s) => s.node.id === scene.selectedNodeId && s.node.params.maskShape === 'polygon')?.node ??
    steps.find((s) => s.node.params.maskEnabled && s.node.params.maskShape === 'polygon')?.node;
  const polyPts = polyNode?.params.maskPolygon ?? [
    [0.38, 0.3],
    [0.62, 0.3],
    [0.7, 0.52],
    [0.6, 0.72],
    [0.4, 0.72],
    [0.3, 0.52],
  ];
  out[16] = polyPts[0]?.[0] ?? 0.38;
  out[17] = polyPts[0]?.[1] ?? 0.3;
  out[18] = polyPts[1]?.[0] ?? 0.62;
  out[19] = polyPts[1]?.[1] ?? 0.3;
  out[20] = polyPts[2]?.[0] ?? 0.7;
  out[21] = polyPts[2]?.[1] ?? 0.52;
  out[22] = polyPts[3]?.[0] ?? 0.6;
  out[23] = polyPts[3]?.[1] ?? 0.72;
  out[24] = polyPts[4]?.[0] ?? 0.4;
  out[25] = polyPts[4]?.[1] ?? 0.72;
  out[26] = polyPts[5]?.[0] ?? 0.3;
  out[27] = polyPts[5]?.[1] ?? 0.52;

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    const p = step.node.params;
    const base = HEADER_VEC4S * 4 + i * VEC4S_PER_NODE * 4;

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

    out[base + 36] = MASK_SHAPE_ID[p.maskShape] ?? 0;
    out[base + 37] = p.maskRadiusY;
    out[base + 38] = p.maskAngle;
    out[base + 39] = step.node.id === scene.selectedNodeId ? 1 : 0;

    out[base + 40] = p.qualEnabled ? 1 : 0;
    out[base + 41] = p.qualHueCenter;
    out[base + 42] = p.qualHueWidth;
    out[base + 43] = p.qualSatMin;

    out[base + 44] = p.qualLumMin;
    out[base + 45] = p.qualLumMax;
    out[base + 46] = p.qualSoftness;
    out[base + 47] = p.qualHighlight ? 1 : 0;

    for (let k = 0; k < 8; k++) out[base + 48 + k] = p.hueShift[k];
    for (let k = 0; k < 8; k++) out[base + 56 + k] = p.hueSat[k];
    for (let k = 0; k < 8; k++) out[base + 64 + k] = p.hueLum[k];

    out[base + 72] = p.filmGrain;
    out[base + 73] = p.halation;
    out[base + 74] = p.clarity ?? 0;
    out[base + 75] = p.sharpen ?? 0;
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
precision highp sampler3D;
in vec2 v_uv;
out vec4 outColor;
uniform sampler2D u_tex;
uniform sampler3D u_customLut;
uniform vec4 u_header[7];
uniform vec4 u_nodes[152];

vec3 srgbToLin(vec3 c) {
  return mix(pow((c + 0.055) / 1.055, vec3(2.4)), c / 12.92, lessThanEqual(c, vec3(0.04045)));
}
vec3 linToSrgb(vec3 c) {
  vec3 cl = max(c, vec3(0.0));
  return clamp(mix(1.055 * pow(cl, vec3(1.0 / 2.4)) - 0.055, cl * 12.92, lessThanEqual(cl, vec3(0.0031308))), 0.0, 1.0);
}
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }

vec3 rgbToHsl(vec3 c) {
  float maxC = max(c.r, max(c.g, c.b));
  float minC = min(c.r, min(c.g, c.b));
  float l = (maxC + minC) * 0.5;
  float d = maxC - minC;
  if (d < 0.0001) return vec3(0.0, 0.0, l);
  float s = d / (1.0 - abs(2.0 * l - 1.0) + 0.0001);
  float h = 0.0;
  if (maxC == c.r) h = mod((c.g - c.b) / d, 6.0);
  else if (maxC == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(fract(h / 6.0), clamp(s, 0.0, 1.0), clamp(l, 0.0, 1.0));
}

float hueToRgb(float p, float q, float tIn) {
  float t = fract(tIn);
  if (t < 1.0 / 6.0) return p + (q - p) * 6.0 * t;
  if (t < 0.5) return q;
  if (t < 2.0 / 3.0) return p + (q - p) * (2.0 / 3.0 - t) * 6.0;
  return p;
}

vec3 hslToRgb(vec3 hsl) {
  if (hsl.y < 0.0001) return vec3(hsl.z);
  float q = hsl.z < 0.5 ? hsl.z * (1.0 + hsl.y) : hsl.z + hsl.y - hsl.z * hsl.y;
  float p = 2.0 * hsl.z - q;
  return clamp(vec3(hueToRgb(p, q, hsl.x + 1.0 / 3.0), hueToRgb(p, q, hsl.x), hueToRgb(p, q, hsl.x - 1.0 / 3.0)), 0.0, 1.0);
}

float getBandVal(vec4 a, vec4 b, int idx) {
  if (idx == 0) return a.x;
  if (idx == 1) return a.y;
  if (idx == 2) return a.z;
  if (idx == 3) return a.w;
  if (idx == 4) return b.x;
  if (idx == 5) return b.y;
  if (idx == 6) return b.z;
  return b.w;
}

vec3 applyHslSecondary(vec3 c, int b) {
  float hSum = dot(abs(u_nodes[b+12]), vec4(1.0)) + dot(abs(u_nodes[b+13]), vec4(1.0));
  float sSum = dot(abs(u_nodes[b+14] - vec4(1.0)), vec4(1.0)) + dot(abs(u_nodes[b+15] - vec4(1.0)), vec4(1.0));
  float lSum = dot(abs(u_nodes[b+16]), vec4(1.0)) + dot(abs(u_nodes[b+17]), vec4(1.0));
  if (hSum + sSum + lSum < 0.002) return c;
  vec3 hsl = rgbToHsl(c);
  float w = smoothstep(0.0, 0.08, hsl.y);
  if (w < 0.001) return c;
  float pos = hsl.x * 8.0;
  int i0 = int(floor(pos)) % 8;
  int i1 = (i0 + 1) % 8;
  float t = smoothstep(0.0, 1.0, fract(pos));

  float dH = mix(getBandVal(u_nodes[b+12], u_nodes[b+13], i0), getBandVal(u_nodes[b+12], u_nodes[b+13], i1), t);
  float dS = mix(getBandVal(u_nodes[b+14], u_nodes[b+15], i0), getBandVal(u_nodes[b+14], u_nodes[b+15], i1), t);
  float dL = mix(getBandVal(u_nodes[b+16], u_nodes[b+17], i0), getBandVal(u_nodes[b+16], u_nodes[b+17], i1), t);

  hsl.x = fract(hsl.x + dH * w);
  hsl.y = clamp(hsl.y * mix(1.0, dS, w), 0.0, 1.0);
  hsl.z = clamp(hsl.z + dL * 0.45 * w, 0.0, 1.0);
  return hslToRgb(hsl);
}

float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

float curve5(float l, vec4 v5, vec4 v6) {
  float x = clamp(l, 0.0, 1.0);
  if (x < 0.25) return mix(v5.x, v5.y, x * 4.0);
  if (x < 0.5) return mix(v5.y, v5.z, (x - 0.25) * 4.0);
  if (x < 0.75) return mix(v5.z, v5.w, (x - 0.5) * 4.0);
  return mix(v5.w, v6.x, (x - 0.75) * 4.0);
}

vec3 filmLut(vec3 c, int id) {
  if (id == 100) {
    vec3 dMin = u_header[2].rgb;
    vec3 dMax = u_header[3].rgb;
    vec3 normC = clamp((c - dMin) / max(dMax - dMin, vec3(0.001)), 0.0, 1.0);
    float sz = max(2.0, u_header[1].z);
    vec3 lutUv = (normC * (sz - 1.0) + 0.5) / sz;
    return texture(u_customLut, lutUv).rgb;
  }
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

float distSeg(vec2 p, vec2 a, vec2 b) {
  vec2 ab = b - a;
  float len2 = dot(ab, ab);
  if (len2 < 0.000001) return distance(p, a);
  return distance(p, a + ab * clamp(dot(p - a, ab) / len2, 0.0, 1.0));
}

float evalPoly(vec2 uv, float feather) {
  vec2 poly[6];
  poly[0] = u_header[4].xy; poly[1] = u_header[4].zw;
  poly[2] = u_header[5].xy; poly[3] = u_header[5].zw;
  poly[4] = u_header[6].xy; poly[5] = u_header[6].zw;
  bool inside = false;
  float minD = 10.0;
  for (int i = 0; i < 6; i++) {
    int j = (i + 5) % 6;
    vec2 vi = poly[i];
    vec2 vj = poly[j];
    if (((vi.y > uv.y) != (vj.y > uv.y)) && (uv.x < (vj.x - vi.x) * (uv.y - vi.y) / ((vj.y - vi.y) + 0.00001) + vi.x)) {
      inside = !inside;
    }
    minD = min(minD, distSeg(uv, vi, vj));
  }
  float f = max(0.01, feather * 0.25);
  float ef = smoothstep(0.0, f, minD) * 0.5;
  return inside ? (0.5 + ef) : (0.5 - ef);
}

float evalMask(vec4 v7, vec4 v9) {
  if (abs(v7.x) < 0.001) return 1.0;
  float feather = abs(v7.x);
  int shape = int(floor(v9.x + 0.5));
  float cosA = cos(v9.z);
  float sinA = sin(v9.z);
  float val = 1.0;

  if (shape == 0) {
    float dx = (v_uv.x - v7.y) * 1.7777;
    float dy = v_uv.y - v7.z;
    vec2 r = vec2(dx * cosA + dy * sinA, -dx * sinA + dy * cosA);
    float ed = length(r / vec2(max(0.02, v7.w), max(0.02, v9.y)));
    float f = max(0.01, feather * 1.4);
    val = 1.0 - smoothstep(1.0 - f * 0.5, 1.0 + f * 0.5, ed);
  } else if (shape == 1) {
    float dx = (v_uv.x - v7.y) * 1.7777;
    float dy = v_uv.y - v7.z;
    vec2 r = vec2(dx * cosA + dy * sinA, -dx * sinA + dy * cosA);
    vec2 q = abs(r) - vec2(max(0.02, v7.w), max(0.02, v9.y));
    float sd = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
    float f = max(0.005, feather * 0.5);
    val = 1.0 - smoothstep(-f, f, sd);
  } else if (shape == 2) {
    float proj = (v_uv.x - v7.y) * cosA + (v_uv.y - v7.z) * sinA;
    float f = max(0.02, feather);
    val = smoothstep(-f, f, proj);
  } else {
    val = evalPoly(v_uv, feather);
  }
  if (v7.x < 0.0) val = 1.0 - val;
  return clamp(val, 0.0, 1.0);
}

float evalQual(vec3 src, vec4 v10, vec4 v11) {
  if (v10.x < 0.5) return 1.0;
  vec3 hsl = rgbToHsl(src);
  float soft = max(0.005, v11.z);
  float hd = abs(hsl.x - v10.y);
  hd = min(hd, 1.0 - hd);
  float hw = v10.z * 0.5;
  float hM = 1.0 - smoothstep(hw, hw + soft, hd);
  float sM = smoothstep(v10.w - soft, v10.w + soft, hsl.y);
  float lM = smoothstep(v11.x - soft, v11.x + soft, hsl.z) * (1.0 - smoothstep(v11.y - soft, v11.y + soft, hsl.z));
  return clamp(hM * sM * lM, 0.0, 1.0);
}

vec3 evalNode(vec3 srcSrgb, int idx) {
  int b = idx * 19;
  vec4 v0 = u_nodes[b];
  vec4 v1 = u_nodes[b + 1];
  vec4 v2 = u_nodes[b + 2];
  vec4 v3 = u_nodes[b + 3];
  vec4 v4 = u_nodes[b + 4];
  vec4 v5 = u_nodes[b + 5];
  vec4 v6 = u_nodes[b + 6];
  vec4 v7 = u_nodes[b + 7];
  vec4 v9 = u_nodes[b + 9];
  vec4 v10 = u_nodes[b + 10];
  vec4 v11 = u_nodes[b + 11];
  vec4 v18 = u_nodes[b + 18];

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
  outC = applyHslSecondary(outC, b);

  int lid = int(floor(v6.y + 0.5));
  if (lid > 0 && v1.w > 0.001) outC = mix(outC, filmLut(outC, lid), v1.w);

  if (abs(v18.z) > 0.001 || v18.w > 0.001) {
    vec2 texel = vec2(1.0) / max(vec2(textureSize(u_tex, 0)), vec2(1.0));
    float lCenter = luma(texture(u_tex, v_uv).rgb);

    if (v18.w > 0.001) {
      float lN = luma(texture(u_tex, v_uv + vec2(0.0, -texel.y)).rgb);
      float lS = luma(texture(u_tex, v_uv + vec2(0.0, texel.y)).rgb);
      float lW = luma(texture(u_tex, v_uv + vec2(-texel.x, 0.0)).rgb);
      float lE = luma(texture(u_tex, v_uv + vec2(texel.x, 0.0)).rgb);
      float mn = min(lCenter, min(min(lN, lS), min(lW, lE)));
      float mx = max(lCenter, max(max(lN, lS), max(lW, lE)));
      float avg4 = 0.25 * (lN + lS + lW + lE);
      float noiseGate = smoothstep(0.015, 0.065, mx - mn);
      float antiRing = clamp(min(mn, 1.0 - mx) * 2.0 + 0.08, 0.0, 1.0);
      float detailDelta = (lCenter - avg4) * v18.w * 2.2 * noiseGate * antiRing;
      outC = clamp(outC + vec3(detailDelta), 0.0, 1.0);
    }

    if (abs(v18.z) > 0.001) {
      vec2 wide = texel * 4.5;
      float b1 = luma(texture(u_tex, v_uv + vec2(wide.x, wide.y)).rgb);
      float b2 = luma(texture(u_tex, v_uv + vec2(-wide.x, wide.y)).rgb);
      float b3 = luma(texture(u_tex, v_uv + vec2(wide.x, -wide.y)).rgb);
      float b4 = luma(texture(u_tex, v_uv + vec2(-wide.x, -wide.y)).rgb);
      float lBlur = 0.25 * (b1 + b2 + b3 + b4);
      float midW = max(0.15, 1.0 - abs(lCenter - 0.5) * 1.4);
      float clarDelta = (lCenter - lBlur) * v18.z * 0.85 * midW;
      outC = clamp(outC + vec3(clarDelta), 0.0, 1.0);
    }
  }

  if (v18.y > 0.001) {
    vec2 rOff = vec2(0.006, 0.010);
    vec3 t1 = texture(u_tex, v_uv + vec2(rOff.x, 0.0)).rgb;
    vec3 t2 = texture(u_tex, v_uv - vec2(rOff.x, 0.0)).rgb;
    vec3 t3 = texture(u_tex, v_uv + vec2(0.0, rOff.y)).rgb;
    vec3 t4 = texture(u_tex, v_uv - vec2(0.0, rOff.y)).rgb;
    float excess = max(0.0, luma((t1 + t2 + t3 + t4) * 0.25) - 0.70);
    outC = clamp(outC + vec3(1.0, 0.24, 0.07) * excess * v18.y * 1.4, 0.0, 1.0);
  }

  if (v18.x > 0.001) {
    vec2 sUv = v_uv * vec2(960.0, 540.0) + vec2(u_header[0].w * 13.7, u_header[0].w * 7.3);
    float ns = hash12(sUv) - 0.5;
    float mw = max(0.2, 1.0 - abs(luma(outC) - 0.5) * 1.4);
    outC = clamp(outC + vec3(ns * v18.x * 0.14 * mw), 0.0, 1.0);
  }

  if (v6.w > 0.001) {
    float dist = distance(v_uv, vec2(0.5)) * 1.4142;
    outC *= 1.0 - smoothstep(0.45, 1.2, dist) * v6.w * 0.72;
  }

  float matte = evalMask(v7, v9) * evalQual(srcSrgb, v10, v11);
  if (v11.w > 0.5 && v9.w > 0.5) {
    return clamp(mix(vec3(luma(srcSrgb) * 0.22), outC, matte), 0.0, 1.0);
  }
  return clamp(mix(srcSrgb, outC, clamp(v6.z * matte, 0.0, 1.0)), 0.0, 1.0);
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  if (u_header[0].y > 0.5 && v_uv.x < u_header[0].x) {
    outColor = src;
    return;
  }

  vec3 regs[9];
  regs[0] = src.rgb;
  int count = min(int(floor(u_header[0].z + 0.5)), 8);

  for (int i = 0; i < 8; i++) {
    if (i >= count) break;
    vec4 route = u_nodes[i * 19 + 8];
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

  int outA = clamp(int(floor(u_header[1].x + 0.5)), 0, 8);
  int outB = int(floor(u_header[1].y + 0.5));
  vec3 finalCol = regs[outA];
  if (outB >= 0 && outB <= 8) {
    finalCol = mix(finalCol, regs[outB], 0.5);
  }
  int trType = int(floor(u_header[2].w + 0.5));
  float trProg = clamp(u_header[3].w, 0.0, 1.0);
  if (trType == 1 || trType == 2) {
    finalCol *= smoothstep(0.0, 1.0, trProg);
  } else if (trType == 3) {
    finalCol = mix(vec3(1.0), finalCol, smoothstep(0.0, 1.0, trProg));
  }
  outColor = vec4(finalCol, src.a);
}`;

export interface GpuRendererOptions {
  forceWebGL2?: boolean;
  preserveDrawingBuffer?: boolean;
  maxRenderDim?: number;
}

export class GpuGradingRenderer {
  public backend: ActiveBackend = 'Canvas2D';
  private canvas: HTMLCanvasElement;
  private options: GpuRendererOptions;

  private gpuDevice: GPUDevice | null = null;
  private gpuContext: GPUCanvasContext | null = null;
  private gpuPipeline: GPURenderPipeline | null = null;
  private gpuSampler: GPUSampler | null = null;
  private gpuUniformBuffer: GPUBuffer | null = null;
  private gpuTexture: GPUTexture | null = null;
  private gpuLutTex: GPUTexture | null = null;
  private gpuBindGroup: GPUBindGroup | null = null;
  private texWidth = 0;
  private texHeight = 0;
  private maxTextureDim = 4096;
  private uploadedLutKey = '';

  private gl: WebGL2RenderingContext | null = null;
  private glProgram: WebGLProgram | null = null;
  private glTex: WebGLTexture | null = null;
  private glLutTex: WebGLTexture | null = null;
  private glUniTex: WebGLUniformLocation | null = null;
  private glUniLut: WebGLUniformLocation | null = null;
  private glUniHeader: WebGLUniformLocation | null = null;
  private glUniNodes: WebGLUniformLocation | null = null;

  private activeLut: ParsedCubeLut = createIdentityCubeLut(2);
  private frameCounter = 0;
  private cachedUniforms: Float32Array<ArrayBuffer> | null = null;
  private cachedSceneRef: GradeSceneState | null = null;
  private cachedUniformLutKey = '';
  private cachedHasGrain = false;

  private scopeCanvas: HTMLCanvasElement;
  private scopeCtx: CanvasRenderingContext2D | null;

  constructor(canvas: HTMLCanvasElement, options: GpuRendererOptions = {}) {
    this.canvas = canvas;
    this.options = options;
    this.scopeCanvas = document.createElement('canvas');
    this.scopeCanvas.width = 64;
    this.scopeCanvas.height = 36;
    this.scopeCtx = this.scopeCanvas.getContext('2d', { willReadFrequently: true });
  }

  public dispose() {
    this.gpuTexture?.destroy();
    this.gpuLutTex?.destroy();
    this.gpuUniformBuffer?.destroy?.();
    if (this.gl) {
      if (this.glTex) this.gl.deleteTexture(this.glTex);
      if (this.glLutTex) this.gl.deleteTexture(this.glLutTex);
      if (this.glProgram) this.gl.deleteProgram(this.glProgram);
    }
  }

  public setCustomLut(lut: ParsedCubeLut | null) {
    const next = lut ?? createIdentityCubeLut(2);
    if (this.activeLut.id === next.id && this.activeLut.size === next.size) return;
    this.activeLut = next;
    this.uploadedLutKey = '';
    this.cachedUniforms = null;
  }

  async init(): Promise<ActiveBackend> {
    if (!this.options.forceWebGL2 && typeof navigator !== 'undefined' && 'gpu' in navigator && navigator.gpu) {
      try {
        const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
        if (adapter) {
          this.gpuDevice = await adapter.requestDevice();
          const testCanvas = document.createElement('canvas');
          testCanvas.width = 2;
          testCanvas.height = 2;
          const testTex = this.gpuDevice.createTexture({
            size: [2, 2],
            format: 'rgba8unorm',
            usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
          });
          this.gpuDevice.queue.copyExternalImageToTexture({ source: testCanvas }, { texture: testTex }, [2, 2]);
          testTex.destroy();

          this.gpuContext = this.canvas.getContext('webgpu');
          if (this.gpuContext) {
            const format = navigator.gpu.getPreferredCanvasFormat();
            this.gpuContext.configure({ device: this.gpuDevice, format, alphaMode: 'premultiplied' });
            this.maxTextureDim = Math.min(8192, this.gpuDevice.limits?.maxTextureDimension2D || 4096);
            const module = this.gpuDevice.createShaderModule({ code: shaderSource });
            this.gpuPipeline = this.gpuDevice.createRenderPipeline({
              layout: 'auto',
              vertex: { module, entryPoint: 'vs_main' },
              fragment: { module, entryPoint: 'fs_main', targets: [{ format }] },
              primitive: { topology: 'triangle-list' },
            });
            this.gpuSampler = this.gpuDevice.createSampler({
              magFilter: 'linear',
              minFilter: 'linear',
              addressModeU: 'clamp-to-edge',
              addressModeV: 'clamp-to-edge',
              addressModeW: 'clamp-to-edge',
            });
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

    const gl = this.canvas.getContext('webgl2', {
      preserveDrawingBuffer: Boolean(this.options.preserveDrawingBuffer),
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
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
    this.glUniTex = gl.getUniformLocation(prog, 'u_tex');
    this.glUniLut = gl.getUniformLocation(prog, 'u_customLut');
    this.glUniHeader = gl.getUniformLocation(prog, 'u_header');
    this.glUniNodes = gl.getUniformLocation(prog, 'u_nodes');

    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'a_pos');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);

    this.maxTextureDim = Math.min(8192, (gl.getParameter(gl.MAX_TEXTURE_SIZE) as number) || 4096);
    const prefersP3 = typeof window !== 'undefined' && window.matchMedia?.('(color-gamut: p3)').matches;
    if (prefersP3) {
      try {
        if ('drawingBufferColorSpace' in gl) (gl as WebGL2RenderingContext & { drawingBufferColorSpace: string }).drawingBufferColorSpace = 'display-p3';
        if ('unpackColorSpace' in gl) (gl as WebGL2RenderingContext & { unpackColorSpace: string }).unpackColorSpace = 'display-p3';
      } catch {
        // Fallback to default sRGB
      }
    }

    this.glTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.glTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);

    this.glLutTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_3D, this.glLutTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
  }

  private ensureWebGpuTextures(sourceWidth: number, sourceHeight: number) {
    if (!this.gpuDevice || !this.gpuPipeline || !this.gpuSampler || !this.gpuUniformBuffer) return;

    let rebuildBindGroup = false;
    if (!this.gpuTexture || this.texWidth !== sourceWidth || this.texHeight !== sourceHeight) {
      this.gpuTexture?.destroy();
      this.gpuTexture = this.gpuDevice.createTexture({
        size: [sourceWidth, sourceHeight],
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST | GPUTextureUsage.RENDER_ATTACHMENT,
      });
      this.texWidth = sourceWidth;
      this.texHeight = sourceHeight;
      rebuildBindGroup = true;
    }

    const lutKey = `${this.activeLut.id}-${this.activeLut.size}`;
    if (!this.gpuLutTex || this.uploadedLutKey !== lutKey) {
      const sz = this.activeLut.size;
      this.gpuLutTex?.destroy();
      this.gpuLutTex = this.gpuDevice.createTexture({
        size: [sz, sz, sz],
        dimension: '3d',
        format: 'rgba8unorm',
        usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST,
      });
      this.gpuDevice.queue.writeTexture(
        { texture: this.gpuLutTex },
        this.activeLut.rgba8,
        { bytesPerRow: sz * 4, rowsPerImage: sz },
        [sz, sz, sz],
      );
      this.uploadedLutKey = lutKey;
      rebuildBindGroup = true;
    }

    if (rebuildBindGroup && this.gpuTexture && this.gpuLutTex) {
      this.gpuBindGroup = this.gpuDevice.createBindGroup({
        layout: this.gpuPipeline.getBindGroupLayout(0),
        entries: [
          { binding: 0, resource: this.gpuSampler },
          { binding: 1, resource: this.gpuTexture.createView() },
          { binding: 2, resource: { buffer: this.gpuUniformBuffer } },
          { binding: 3, resource: this.gpuLutTex.createView() },
        ],
      });
    }
  }

  public clear() {
    if (this.backend === 'WebGPU' && this.gpuDevice && this.gpuContext) {
      try {
        const encoder = this.gpuDevice.createCommandEncoder();
        const pass = encoder.beginRenderPass({
          colorAttachments: [{
            view: this.gpuContext.getCurrentTexture().createView(),
            clearValue: { r: 0, g: 0, b: 0, a: 0 },
            loadOp: 'clear',
            storeOp: 'store',
          }],
        });
        pass.end();
        this.gpuDevice.queue.submit([encoder.finish()]);
      } catch {
        // Ignore transient swapchain clear failure
      }
    } else if (this.backend === 'WebGL2' && this.gl) {
      this.gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      this.gl.clearColor(0, 0, 0, 0);
      this.gl.clear(this.gl.COLOR_BUFFER_BIT);
    } else {
      const ctx2d = this.canvas.getContext('2d');
      ctx2d?.clearRect(0, 0, this.canvas.width, this.canvas.height);
    }
  }

  renderFrame(
    source: TexImageSource,
    sourceWidth: number,
    sourceHeight: number,
    scene: GradeSceneState,
    sampleScopes = false,
  ): ScopeTelemetry | null {
    if (sourceWidth === 0 || sourceHeight === 0) return null;
    this.frameCounter = (this.frameCounter + 1) % 1000;
    const dpr = typeof window !== 'undefined' ? Math.min(2, window.devicePixelRatio || 1) : 1;
    const displayMax = Math.max(1920, Math.round((this.canvas.clientWidth || 1280) * dpr));
    const maxRenderDim = this.options.maxRenderDim
      ? Math.min(this.maxTextureDim, this.options.maxRenderDim)
      : Math.min(this.maxTextureDim, Math.min(2560, displayMax));
    const scale = Math.min(1, maxRenderDim / Math.max(sourceWidth, sourceHeight));
    const targetW = Math.max(2, Math.round(sourceWidth * scale));
    const targetH = Math.max(2, Math.round(sourceHeight * scale));
    if (this.canvas.width !== targetW || this.canvas.height !== targetH) {
      this.canvas.width = targetW;
      this.canvas.height = targetH;
    }
    const lutCacheKey = `${this.activeLut.id}-${this.activeLut.size}`;
    let uniforms = this.cachedUniforms;
    if (
      !uniforms ||
      this.cachedSceneRef !== scene ||
      this.cachedUniformLutKey !== lutCacheKey ||
      this.cachedHasGrain
    ) {
      uniforms = packSceneUniforms(scene, this.activeLut, this.frameCounter);
      this.cachedUniforms = uniforms;
      this.cachedSceneRef = scene;
      this.cachedUniformLutKey = lutCacheKey;
      this.cachedHasGrain = scene.nodes.some((n) => n.enabled && n.params.filmGrain > 0.001);
    }

    if (this.backend === 'WebGPU' && this.gpuDevice && this.gpuContext && this.gpuPipeline && this.gpuUniformBuffer) {
      try {
        this.ensureWebGpuTextures(sourceWidth, sourceHeight);
        if (this.gpuTexture && this.gpuBindGroup) {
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
          pass.setBindGroup(0, this.gpuBindGroup);
          pass.draw(6);
          pass.end();
          this.gpuDevice.queue.submit([encoder.finish()]);
          return sampleScopes ? this.sampleScopesFromCanvas() : null;
        }
      } catch {
        // Skip transient external-image copy error without bricking the WebGPU canvas context
        return null;
      }
    }

    if (this.backend === 'WebGL2' && this.gl && this.glProgram && this.glTex && this.glLutTex) {
      const gl = this.gl;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.useProgram(this.glProgram);

      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, this.glTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.uniform1i(this.glUniTex, 0);

      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, this.glLutTex);
      if (this.uploadedLutKey !== lutCacheKey) {
        const sz = this.activeLut.size;
        gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, sz, sz, sz, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.activeLut.rgba8);
        this.uploadedLutKey = lutCacheKey;
      }
      gl.uniform1i(this.glUniLut, 1);

      gl.uniform4fv(this.glUniHeader, uniforms.subarray(0, HEADER_VEC4S * 4));
      gl.uniform4fv(this.glUniNodes, uniforms.subarray(HEADER_VEC4S * 4));
      gl.drawArrays(gl.TRIANGLES, 0, 6);
    } else {
      const ctx2d = this.canvas.getContext('2d');
      if (ctx2d && (source instanceof HTMLVideoElement || source instanceof HTMLImageElement || source instanceof HTMLCanvasElement)) {
        ctx2d.drawImage(source, 0, 0, this.canvas.width, this.canvas.height);
      }
    }

    return sampleScopes ? this.sampleScopesFromCanvas() : null;
  }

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
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);

      const lutTex = gl.createTexture();
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_3D, lutTex);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_R, gl.CLAMP_TO_EDGE);
      const sz = this.activeLut.size;
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGBA, sz, sz, sz, 0, gl.RGBA, gl.UNSIGNED_BYTE, this.activeLut.rgba8);

      const uniforms = packSceneUniforms(scene, this.activeLut, 1);
      gl.viewport(0, 0, sourceWidth, sourceHeight);
      gl.useProgram(prog);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_tex'), 0);
      gl.uniform1i(gl.getUniformLocation(prog, 'u_customLut'), 1);
      gl.uniform4fv(gl.getUniformLocation(prog, 'u_header'), uniforms.subarray(0, HEADER_VEC4S * 4));
      gl.uniform4fv(gl.getUniformLocation(prog, 'u_nodes'), uniforms.subarray(HEADER_VEC4S * 4));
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
    return this.sampleScopesFromSource(this.canvas);
  }

  public sampleScopesFromSource(source: CanvasImageSource): ScopeTelemetry | null {
    if (!this.scopeCtx) return null;
    const w = this.scopeCanvas.width;
    const h = this.scopeCanvas.height;
    try {
      this.scopeCtx.drawImage(source, 0, 0, w, h);
      const img = this.scopeCtx.getImageData(0, 0, w, h).data;
      const paradeR = new Uint8Array(w);
      const paradeG = new Uint8Array(w);
      const paradeB = new Uint8Array(w);
      const waveformBins = new Uint8Array(w * h);
      const histR = new Uint8Array(64);
      const histG = new Uint8Array(64);
      const histB = new Uint8Array(64);
      const rawHR = new Uint16Array(64);
      const rawHG = new Uint16Array(64);
      const rawHB = new Uint16Array(64);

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

          // Luma Waveform density bin
          const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
          const binY = Math.max(0, Math.min(h - 1, h - 1 - Math.floor((lum / 255) * (h - 1))));
          const wIdx = binY * w + x;
          if (waveformBins[wIdx] < 245) waveformBins[wIdx] += 18;

          // RGB Histogram 64-bin
          rawHR[r >> 2] += 1;
          rawHG[g >> 2] += 1;
          rawHB[b >> 2] += 1;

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

      let maxH = 1;
      for (let i = 0; i < 64; i++) {
        maxH = Math.max(maxH, rawHR[i], rawHG[i], rawHB[i]);
      }
      for (let i = 0; i < 64; i++) {
        histR[i] = Math.min(255, Math.round((rawHR[i] / maxH) * 255));
        histG[i] = Math.min(255, Math.round((rawHG[i] / maxH) * 255));
        histB[i] = Math.min(255, Math.round((rawHB[i] / maxH) * 255));
      }

      return {
        width: w,
        height: h,
        paradeR,
        paradeG,
        paradeB,
        waveformBins,
        histR,
        histG,
        histB,
        vectorPoints: vectorPoints.subarray(0, vp),
      };
    } catch {
      return null;
    }
  }
}
