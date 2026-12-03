export type ToolDockTab = 'light' | 'balance' | 'curves' | 'lut' | 'mask';

export interface ColorWheelVec {
  r: number;
  g: number;
  b: number;
  master: number;
}

export interface GradeParams {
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
  splitPosition: number;  // 0.0 .. 1.0
  splitEnabled: boolean;
  lutPresetId: number;    // 0..4
  vignette: number;       // 0.0 .. 1.0
  grain: number;          // 0.0 .. 1.0
}

export interface ClipItem {
  id: string;
  name: string;
  codec: string;
  fps: string;
  duration: string;
  palette: [string, string, string];
  presetOverrides?: Partial<GradeParams>;
}

export interface GradeLayer {
  id: string;
  label: string;
  subtitle: string;
  enabled: boolean;
  dockTarget?: ToolDockTab;
}

export interface LutPreset {
  id: number;
  name: string;
  tag: string;
  previewStops: [string, string, string];
}

export const DEFAULT_GRADE_PARAMS: GradeParams = {
  exposure: 0.12,
  contrast: 1.08,
  saturation: 1.04,
  temperature: 0.06,
  tint: -0.02,
  highlights: -0.1,
  shadows: 0.14,
  lutIntensity: 0.85,
  lift: { r: 0, g: 0, b: 0, master: 0 },
  gamma: { r: 0, g: 0, b: 0, master: 0 },
  gain: { r: 0, g: 0, b: 0, master: 0 },
  curvePoints: [0.0, 0.23, 0.52, 0.78, 1.0],
  splitPosition: 0.5,
  splitEnabled: true,
  lutPresetId: 1,
  vignette: 0.16,
  grain: 0.0,
};

export const LUT_PRESETS: LutPreset[] = [
  { id: 0, name: 'Rec.709 直出', tag: 'Neutral', previewStops: ['#2b3036', '#7b8794', '#e4e9ee'] },
  { id: 1, name: 'Kodak 2383 暖银胶片', tag: 'Cinema', previewStops: ['#16262e', '#9a6e51', '#f3dec2'] },
  { id: 2, name: '银盐极简正红', tag: 'Editorial', previewStops: ['#1b1d20', '#8d949d', '#e6192e'] },
  { id: 3, name: 'Tokyo 霓虹冷调', tag: 'Urban', previewStops: ['#0d1f2d', '#3e7fa3', '#e0d6ff'] },
  { id: 4, name: 'Bleach 漂白银灰', tag: 'Gritty', previewStops: ['#18191b', '#696e73', '#cfd5dc'] },
];

export const SAMPLE_CLIPS: ClipItem[] = [
  {
    id: 'clip-1',
    name: 'A012_ARRI_ALEXA35.MOV',
    codec: 'ProRes 4444 XQ',
    fps: '24.00 fps',
    duration: '00:01:14:08',
    palette: ['#1a232b', '#c68d6b', '#f2e8dc'],
  },
  {
    id: 'clip-2',
    name: 'A018_ATRIUM_PORTRAIT.MOV',
    codec: 'ARRIRAW 4.6K',
    fps: '24.00 fps',
    duration: '00:00:42:19',
    palette: ['#16181c', '#98373e', '#d6dde5'],
    presetOverrides: { lutPresetId: 2, contrast: 1.18, exposure: 0.05 },
  },
  {
    id: 'clip-3',
    name: 'B004_RAIN_TOKYO.R3D',
    codec: 'REDCODE 8K',
    fps: '60.00 fps',
    duration: '00:00:28:04',
    palette: ['#0d1b26', '#2e7d9b', '#e63348'],
    presetOverrides: { lutPresetId: 3, temperature: -0.18, saturation: 1.15 },
  },
  {
    id: 'clip-4',
    name: 'C009_SILVER_RUNWAY.MOV',
    codec: 'ProRes 422 HQ',
    fps: '25.00 fps',
    duration: '00:00:56:12',
    palette: ['#222529', '#808892', '#f1f4f8'],
    presetOverrides: { lutPresetId: 4, contrast: 1.24, saturation: 0.72 },
  },
];
