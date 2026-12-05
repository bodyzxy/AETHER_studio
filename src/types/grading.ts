export type ToolDockTab = 'light' | 'balance' | 'curves' | 'hsl' | 'lut' | 'mask';

export type NodeKind = 'primary' | 'balance' | 'curve' | 'hsl' | 'lut' | 'window';

export type MaskShape = 'ellipse' | 'rect' | 'gradient' | 'polygon';

export type EyedropperMode = 'whiteBalance' | 'qualifier' | null;

export type EightBand = [number, number, number, number, number, number, number, number];

export const SOURCE_PORT_ID = '__SOURCE__';
export const OUTPUT_PORT_ID = '__OUTPUT__';
export const MAX_GPU_NODES = 8;

export interface ColorWheelVec {
  r: number;
  g: number;
  b: number;
  master: number;
}

export interface NodeGradeParams {
  exposure: number;       // -2.0 .. 2.0 EV
  contrast: number;       // 0.5 .. 1.8
  saturation: number;     // 0.0 .. 2.0
  temperature: number;    // -1.0 .. 1.0
  tint: number;           // -1.0 .. 1.0
  highlights: number;     // -1.0 .. 1.0
  shadows: number;        // -1.0 .. 1.0
  lutIntensity: number;   // 0.0 .. 1.0
  lift: ColorWheelVec;
  gamma: ColorWheelVec;
  gain: ColorWheelVec;
  curvePoints: [number, number, number, number, number];
  lutPresetId: number;    // 0..4 built-in, 100 = active custom .cube LUT
  customLutId?: string;
  vignette: number;       // 0.0 .. 1.0
  mix: number;            // 0.0 .. 1.0

  // Full Power Window Mask System
  maskEnabled: boolean;
  maskShape: MaskShape;
  maskInvert: boolean;
  maskX: number;          // 0.0 .. 1.0
  maskY: number;          // 0.0 .. 1.0
  maskRadius: number;     // radiusX / width (0.06 .. 0.90)
  maskRadiusY: number;    // radiusY / height (0.06 .. 0.90)
  maskAngle: number;      // radians (-PI .. PI)
  maskFeather: number;    // 0.01 .. 0.65
  maskPolygon: [number, number][]; // Up to 6 vertices in [0..1] UV space

  // HSL Color Qualifier (Secondary Matte)
  qualEnabled: boolean;
  qualHueCenter: number;  // 0.0 .. 1.0
  qualHueWidth: number;   // 0.02 .. 0.45
  qualSatMin: number;     // 0.0 .. 0.9
  qualLumMin: number;     // 0.0 .. 0.9
  qualLumMax: number;     // 0.1 .. 1.0
  qualSoftness: number;   // 0.01 .. 0.3
  qualHighlight: boolean; // Matte preview mode

  // HSL Secondary 8-Band Grading (Red, Orange, Yellow, Green, Cyan, Blue, Purple, Magenta)
  hueShift: EightBand;    // -0.25 .. 0.25
  hueSat: EightBand;      // 0.0 .. 2.0 (default 1.0)
  hueLum: EightBand;      // -0.5 .. 0.5 (default 0.0)

  // Film Texture Effects & GPU Clarity Enhancement
  filmGrain: number;      // 0.0 .. 1.0
  halation: number;       // 0.0 .. 1.0
  clarity: number;        // -0.5 .. 1.0 (local micro-contrast)
  sharpen: number;        // 0.0 .. 1.0 (CAS adaptive sharpening)
}

export interface GradeNode {
  id: string;
  name: string;
  kind: NodeKind;
  enabled: boolean;
  /** Unbounded 2D world coordinates on infinite node canvas */
  x: number;
  y: number;
  /** One or more upstream sources (SOURCE_PORT_ID or node IDs) */
  inputIds: string[];
  params: NodeGradeParams;
}

export interface CompiledGpuNodeStep {
  node: GradeNode;
  /** Register index for output: 1..8 */
  outReg: number;
  /** Primary input register index: 0 = Source, 1..8 = prior node */
  inRegA: number;
  /** Optional secondary branch merge register (-1 = unused) */
  inRegB: number;
}

export interface CompiledDagPlan {
  steps: CompiledGpuNodeStep[];
  /** Final register index routed to Output Sink (0 = raw ungraded Source) */
  outputReg: number;
  /** Set of node IDs that actively sit on a valid Source -> Output path */
  activePathIds: Set<string>;
}

export interface GradeSceneState {
  nodes: GradeNode[];
  /** Node IDs connected into Final Output Sink (supports parallel branch merge into Output) */
  outputInputIds: string[];
  selectedNodeId: string;
  splitEnabled: boolean;
  splitPosition: number;
  grain: number;
  /** Active transition overlay: 0 = none, 1 = dissolve fade, 2 = dipBlack, 3 = dipWhite */
  transitionType?: number;
  /** 0.0 at cut seam -> 1.0 fully settled */
  transitionProgress?: number;
}

export interface ClipItem {
  id: string;
  name: string;
  subtitle: string;
  codec: string;
  fps: string;
  durationSec: number;
  isVideo: boolean;
  srcUrl?: string;
  thumbnailUrl?: string;
  palette: [string, string, string];
  defaultNodes?: GradeNode[];
  defaultOutputInputs?: string[];
}

export type TransitionKind = 'none' | 'dissolve' | 'dipBlack' | 'dipWhite';

export interface SegmentTransition {
  kind: TransitionKind;
  durationSec: number; // 0.2 .. 2.0
}

export interface GradeKeyframe {
  id: string;
  /** Offset in seconds relative to segment start (timeline duration domain) */
  timeOffset: number;
  exposure: number;
  contrast: number;
  saturation: number;
  maskX: number;
  maskY: number;
  maskRadius: number;
}

export interface VideoSegment {
  id: string;
  trackId: string;
  clipId: string;
  name: string;
  srcUrl?: string;
  isVideo: boolean;
  /** Start time on the timeline (for overlay tracks; main track flows sequentially) */
  timelineStart: number;
  /** Maximum source duration (seconds) so trim handles stay within bounds */
  maxSourceDuration: number;
  /** Trim window inside source media (seconds) */
  sourceIn: number;
  sourceOut: number;
  /** Playback speed multiplier: 0.25x .. 4.0x */
  playbackRate: number;
  /** Detached audio flag */
  audioDetached: boolean;
  muted: boolean;
  volume: number;       // 0.0 .. 2.0
  fadeInSec: number;    // 0.0 .. 3.0
  fadeOutSec: number;   // 0.0 .. 3.0
  transitionIn: SegmentTransition;
  keyframes: GradeKeyframe[];
  palette: [string, string, string];
  waveform: number[];
  thumbnails?: string[];
  nodes: GradeNode[];
  outputInputIds: string[];
}

export interface AudioSegment {
  id: string;
  trackId: string;
  name: string;
  srcUrl?: string;
  timelineStart: number;
  maxSourceDuration: number;
  sourceIn: number;
  sourceOut: number;
  playbackRate: number;
  muted: boolean;
  volume: number;       // 0.0 .. 2.0
  fadeInSec: number;    // 0.0 .. 3.0
  fadeOutSec: number;   // 0.0 .. 3.0
  waveform: number[];
}

export interface TimelineTrackMeta {
  id: string;
  name: string;
  kind: 'video' | 'audio';
  isMain?: boolean;
  visible: boolean;
  muted: boolean;
}

export interface LutPreset {
  id: number;
  name: string;
  tag: string;
  previewStops: [string, string, string];
}

export function createDefaultNodeParams(overrides?: Partial<NodeGradeParams>): NodeGradeParams {
  return {
    exposure: 0,
    contrast: 1,
    saturation: 1,
    temperature: 0,
    tint: 0,
    highlights: 0,
    shadows: 0,
    lutIntensity: 0.85,
    lift: { r: 0, g: 0, b: 0, master: 0 },
    gamma: { r: 0, g: 0, b: 0, master: 0 },
    gain: { r: 0, g: 0, b: 0, master: 0 },
    curvePoints: [0, 0.25, 0.5, 0.75, 1],
    lutPresetId: 0,
    vignette: 0,
    mix: 1,
    maskEnabled: false,
    maskShape: 'ellipse',
    maskInvert: false,
    maskX: 0.5,
    maskY: 0.48,
    maskRadius: 0.28,
    maskRadiusY: 0.28,
    maskAngle: 0,
    maskFeather: 0.22,
    maskPolygon: [
      [0.38, 0.3],
      [0.62, 0.3],
      [0.7, 0.52],
      [0.6, 0.72],
      [0.4, 0.72],
      [0.3, 0.52],
    ],
    qualEnabled: false,
    qualHueCenter: 0.08,
    qualHueWidth: 0.14,
    qualSatMin: 0.18,
    qualLumMin: 0.08,
    qualLumMax: 0.95,
    qualSoftness: 0.08,
    qualHighlight: false,
    hueShift: [0, 0, 0, 0, 0, 0, 0, 0],
    hueSat: [1, 1, 1, 1, 1, 1, 1, 1],
    hueLum: [0, 0, 0, 0, 0, 0, 0, 0],
    filmGrain: 0,
    halation: 0,
    clarity: 0,
    sharpen: 0,
    ...overrides,
  };
}

export function createDefaultNodes(): GradeNode[] {
  return [
    {
      id: 'node-1',
      name: '一级基础调色',
      kind: 'primary',
      enabled: true,
      x: 260,
      y: 120,
      inputIds: [SOURCE_PORT_ID],
      params: createDefaultNodeParams(),
    },
  ];
}

export function createNodeTemplate(
  kind: NodeKind,
  count: number,
  x: number,
  y: number,
  inputIds: string[],
): GradeNode {
  const labels: Record<NodeKind, string> = {
    primary: '曝光平衡节点',
    balance: '色彩平衡轮',
    curve: '电影样条曲线',
    hsl: 'HSL 二级调色',
    lut: '胶片 LUT 节点',
    window: '局部 Power Window',
  };
  const overrides: Partial<NodeGradeParams> =
    kind === 'lut'
      ? { lutPresetId: 2, lutIntensity: 0.75 }
      : kind === 'window'
        ? { maskEnabled: true, exposure: 0.25, vignette: 0 }
        : kind === 'curve'
          ? { curvePoints: [0.0, 0.21, 0.52, 0.79, 1.0] }
          : {};

  return {
    id: `node-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    name: `${labels[kind]} ${count}`,
    kind,
    enabled: true,
    x,
    y,
    inputIds,
    params: createDefaultNodeParams(overrides),
  };
}

/**
 * Strictly compiles ONLY nodes that lie on a connected path from SOURCE_PORT_ID -> outputInputIds.
 * Disconnected nodes or dead-end branches do NOT alter the rendered output.
 */
export function compileDagPlan(nodes: GradeNode[], outputInputIds: string[]): CompiledDagPlan {
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));

  // 1. Forward reachability from SOURCE_PORT_ID
  const reachableFromSource = new Set<string>();
  let changed = true;
  while (changed) {
    changed = false;
    for (const n of nodes) {
      if (reachableFromSource.has(n.id)) continue;
      const hasLiveInput = n.inputIds.some(
        (id) => id === SOURCE_PORT_ID || reachableFromSource.has(id),
      );
      if (hasLiveInput) {
        reachableFromSource.add(n.id);
        changed = true;
      }
    }
  }

  // 2. Backward reachability from Output Sink
  const activePathIds = new Set<string>();
  const queue = outputInputIds.filter((id) => id !== SOURCE_PORT_ID && reachableFromSource.has(id));
  for (const id of queue) activePathIds.add(id);

  let qi = 0;
  while (qi < queue.length) {
    const cur = nodeMap.get(queue[qi++]);
    if (!cur) continue;
    for (const upId of cur.inputIds) {
      if (upId !== SOURCE_PORT_ID && reachableFromSource.has(upId) && !activePathIds.has(upId)) {
        activePathIds.add(upId);
        queue.push(upId);
      }
    }
  }

  // 3. Topological sort of activePathIds (Kahn's algorithm)
  const inDegree = new Map<string, number>();
  const adj = new Map<string, string[]>();
  for (const id of activePathIds) {
    const n = nodeMap.get(id)!;
    const validUps = n.inputIds.filter((up) => up !== SOURCE_PORT_ID && activePathIds.has(up));
    inDegree.set(id, validUps.length);
    for (const up of validUps) {
      const list = adj.get(up) ?? [];
      list.push(id);
      adj.set(up, list);
    }
  }

  const ready: string[] = [];
  for (const [id, deg] of inDegree) {
    if (deg === 0) ready.push(id);
  }

  const topo: GradeNode[] = [];
  while (ready.length > 0 && topo.length < MAX_GPU_NODES) {
    const id = ready.shift()!;
    const n = nodeMap.get(id);
    if (n) topo.push(n);
    for (const nextId of adj.get(id) ?? []) {
      const nextDeg = (inDegree.get(nextId) ?? 1) - 1;
      inDegree.set(nextId, nextDeg);
      if (nextDeg === 0) ready.push(nextId);
    }
  }

  // 4. Assign GPU registers (0 = Source, 1..8 = node outputs)
  const regMap = new Map<string, number>();
  regMap.set(SOURCE_PORT_ID, 0);

  const steps: CompiledGpuNodeStep[] = topo.map((node, idx) => {
    const outReg = idx + 1;
    regMap.set(node.id, outReg);
    const validRegs = node.inputIds
      .map((id) => regMap.get(id))
      .filter((r): r is number => r !== undefined);

    const inRegA = validRegs[0] ?? 0;
    const inRegB = validRegs.length > 1 ? validRegs[1] : -1;
    return { node, outReg, inRegA, inRegB };
  });

  // Determine Output Sink register
  const outRegs = outputInputIds
    .map((id) => regMap.get(id))
    .filter((r): r is number => r !== undefined);

  // If output directly receives Source, or has no valid connected path, outputReg = 0
  const outputReg = outRegs.length > 0 ? outRegs[outRegs.length - 1] : 0;

  return { steps, outputReg, activePathIds };
}

export function getSegmentTimelineDuration(seg: Pick<VideoSegment, 'sourceIn' | 'sourceOut' | 'playbackRate'>): number {
  return Math.max(0.2, (seg.sourceOut - seg.sourceIn) / Math.max(0.25, seg.playbackRate || 1));
}

/**
 * Linearly interpolates keyframe animation values at `localTime` (seconds into the segment).
 */
export function interpolateKeyframes(
  keyframes: GradeKeyframe[],
  localTime: number,
): Partial<Pick<NodeGradeParams, 'exposure' | 'contrast' | 'saturation' | 'maskX' | 'maskY' | 'maskRadius'>> | null {
  if (keyframes.length === 0) return null;
  const sorted = [...keyframes].sort((a, b) => a.timeOffset - b.timeOffset);
  if (localTime <= sorted[0].timeOffset) {
    const k = sorted[0];
    return { exposure: k.exposure, contrast: k.contrast, saturation: k.saturation, maskX: k.maskX, maskY: k.maskY, maskRadius: k.maskRadius };
  }
  if (localTime >= sorted[sorted.length - 1].timeOffset) {
    const k = sorted[sorted.length - 1];
    return { exposure: k.exposure, contrast: k.contrast, saturation: k.saturation, maskX: k.maskX, maskY: k.maskY, maskRadius: k.maskRadius };
  }
  for (let i = 0; i < sorted.length - 1; i++) {
    const a = sorted[i];
    const b = sorted[i + 1];
    if (localTime >= a.timeOffset && localTime <= b.timeOffset) {
      const span = Math.max(0.0001, b.timeOffset - a.timeOffset);
      const t = (localTime - a.timeOffset) / span;
      const lerp = (x: number, y: number) => x + (y - x) * t;
      return {
        exposure: lerp(a.exposure, b.exposure),
        contrast: lerp(a.contrast, b.contrast),
        saturation: lerp(a.saturation, b.saturation),
        maskX: lerp(a.maskX, b.maskX),
        maskY: lerp(a.maskY, b.maskY),
        maskRadius: lerp(a.maskRadius, b.maskRadius),
      };
    }
  }
  return null;
}

export const LUT_PRESETS: LutPreset[] = [
  { id: 0, name: 'Rec.709 直出', tag: 'Neutral', previewStops: ['#2b3036', '#7b8794', '#e4e9ee'] },
  { id: 1, name: 'Kodak 2383 暖银', tag: 'Cinema', previewStops: ['#16262e', '#9a6e51', '#f3dec2'] },
  { id: 2, name: '银盐极简正红', tag: 'Editorial', previewStops: ['#1b1d20', '#8d949d', '#e6192e'] },
  { id: 3, name: 'Tokyo 霓虹冷调', tag: 'Urban', previewStops: ['#0d1f2d', '#3e7fa3', '#e0d6ff'] },
  { id: 4, name: 'Bleach 漂白银灰', tag: 'Gritty', previewStops: ['#18191b', '#696e73', '#cfd5dc'] },
];
