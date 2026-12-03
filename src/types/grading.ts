export type ToolDockTab = 'light' | 'balance' | 'curves' | 'lut' | 'mask';

export type NodeKind = 'primary' | 'balance' | 'curve' | 'lut' | 'window';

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
  lutPresetId: number;    // 0..4
  vignette: number;       // 0.0 .. 1.0
  mix: number;            // 0.0 .. 1.0
  maskEnabled: boolean;
  maskInvert: boolean;
  maskX: number;          // 0.0 .. 1.0
  maskY: number;          // 0.0 .. 1.0
  maskRadius: number;     // 0.08 .. 0.85
  maskFeather: number;    // 0.02 .. 0.65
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
  palette: [string, string, string];
  defaultNodes?: GradeNode[];
  defaultOutputInputs?: string[];
}

export interface VideoSegment {
  id: string;
  clipId: string;
  name: string;
  srcUrl?: string;
  isVideo: boolean;
  /** Trim window inside source media (seconds) */
  sourceIn: number;
  sourceOut: number;
  /** Detached audio flag */
  audioDetached: boolean;
  muted: boolean;
  volume: number;
  palette: [string, string, string];
  waveform: number[];
  /** Extracted filmstrip data-URLs for frame-level visual editing */
  thumbnails?: string[];
  /** Independent color grading node graph for THIS segment */
  nodes: GradeNode[];
  outputInputIds: string[];
}

export interface AudioSegment {
  id: string;
  name: string;
  srcUrl?: string;
  /** Timeline start offset (seconds) — freely movable! */
  timelineStart: number;
  sourceIn: number;
  sourceOut: number;
  muted: boolean;
  volume: number;
  waveform: number[];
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
    maskInvert: false,
    maskX: 0.5,
    maskY: 0.48,
    maskRadius: 0.28,
    maskFeather: 0.22,
    ...overrides,
  };
}

export function createDefaultNodes(): GradeNode[] {
  return [
    {
      id: 'node-1',
      name: '一级曝光平衡',
      kind: 'primary',
      enabled: true,
      x: 240,
      y: 120,
      inputIds: [SOURCE_PORT_ID],
      params: createDefaultNodeParams({
        exposure: 0.08,
        contrast: 1.06,
        highlights: -0.08,
        shadows: 0.1,
      }),
    },
    {
      id: 'node-2',
      name: '色彩与电影曲线',
      kind: 'curve',
      enabled: true,
      x: 490,
      y: 120,
      inputIds: ['node-1'],
      params: createDefaultNodeParams({
        temperature: 0.05,
        saturation: 1.05,
        curvePoints: [0.0, 0.22, 0.51, 0.78, 1.0],
      }),
    },
    {
      id: 'node-3',
      name: '胶片 LUT 风格',
      kind: 'lut',
      enabled: true,
      x: 740,
      y: 120,
      inputIds: ['node-2'],
      params: createDefaultNodeParams({
        lutPresetId: 1,
        lutIntensity: 0.68,
        vignette: 0.12,
      }),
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

export const LUT_PRESETS: LutPreset[] = [
  { id: 0, name: 'Rec.709 直出', tag: 'Neutral', previewStops: ['#2b3036', '#7b8794', '#e4e9ee'] },
  { id: 1, name: 'Kodak 2383 暖银', tag: 'Cinema', previewStops: ['#16262e', '#9a6e51', '#f3dec2'] },
  { id: 2, name: '银盐极简正红', tag: 'Editorial', previewStops: ['#1b1d20', '#8d949d', '#e6192e'] },
  { id: 3, name: 'Tokyo 霓虹冷调', tag: 'Urban', previewStops: ['#0d1f2d', '#3e7fa3', '#e0d6ff'] },
  { id: 4, name: 'Bleach 漂白银灰', tag: 'Gritty', previewStops: ['#18191b', '#696e73', '#cfd5dc'] },
];
