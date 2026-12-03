export type ToolDockTab = 'light' | 'balance' | 'curves' | 'lut' | 'mask';

export type NodeKind = 'primary' | 'balance' | 'curve' | 'lut' | 'window';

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
  /** Position on the freeform Node Graph canvas */
  x: number;
  y: number;
  /** Upstream node ID (null = directly fed by Source Input) */
  inputId: string | null;
  params: NodeGradeParams;
}

export interface GradeSceneState {
  nodes: GradeNode[];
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
  duration: string;
  srcUrl?: string;
  palette: [string, string, string];
  defaultNodes?: GradeNode[];
}

export interface LutPreset {
  id: number;
  name: string;
  tag: string;
  previewStops: [string, string, string];
}

export const MAX_GPU_NODES = 8;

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
      x: 42,
      y: 78,
      inputId: null,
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
      x: 242,
      y: 78,
      inputId: 'node-1',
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
      x: 442,
      y: 78,
      inputId: 'node-2',
      params: createDefaultNodeParams({
        lutPresetId: 1,
        lutIntensity: 0.68,
        vignette: 0.12,
      }),
    },
  ];
}

export function createNodeTemplate(kind: NodeKind, count: number, prevId: string | null): GradeNode {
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
    x: 60 + ((count - 1) % 4) * 195,
    y: 72 + Math.floor((count - 1) / 4) * 130,
    inputId: prevId,
    params: createDefaultNodeParams(overrides),
  };
}

/**
 * Resolves the topological execution order of nodes starting from inputId === null
 * (falls back gracefully to array order for any disconnected/cyclic nodes).
 */
export function resolveExecutionOrder(nodes: GradeNode[]): GradeNode[] {
  const visited = new Set<string>();
  const ordered: GradeNode[] = [];

  const visitFrom = (parentId: string | null) => {
    const children = nodes.filter((n) => n.inputId === parentId && !visited.has(n.id));
    for (const child of children) {
      visited.add(child.id);
      ordered.push(child);
      visitFrom(child.id);
    }
  };

  visitFrom(null);
  for (const n of nodes) {
    if (!visited.has(n.id)) {
      visited.add(n.id);
      ordered.push(n);
    }
  }
  return ordered;
}

export const LUT_PRESETS: LutPreset[] = [
  { id: 0, name: 'Rec.709 直出', tag: 'Neutral', previewStops: ['#2b3036', '#7b8794', '#e4e9ee'] },
  { id: 1, name: 'Kodak 2383 暖银', tag: 'Cinema', previewStops: ['#16262e', '#9a6e51', '#f3dec2'] },
  { id: 2, name: '银盐极简正红', tag: 'Editorial', previewStops: ['#1b1d20', '#8d949d', '#e6192e'] },
  { id: 3, name: 'Tokyo 霓虹冷调', tag: 'Urban', previewStops: ['#0d1f2d', '#3e7fa3', '#e0d6ff'] },
  { id: 4, name: 'Bleach 漂白银灰', tag: 'Gritty', previewStops: ['#18191b', '#696e73', '#cfd5dc'] },
];
