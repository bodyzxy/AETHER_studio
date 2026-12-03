import portraitUrl from '../assets/samples/portrait.jpg';
import colonnadeUrl from '../assets/samples/colonnade.jpg';
import tokyoUrl from '../assets/samples/tokyo.jpg';
import { createDefaultNodeParams, type ClipItem } from '../types/grading';

export const SAMPLE_CLIPS: ClipItem[] = [
  {
    id: 'clip-portrait',
    name: 'A012_ATRIUM_PORTRAIT.MOV',
    subtitle: 'Brutalist Daylight',
    codec: 'ARRI LogC4 · 4.6K',
    fps: '24.00 fps',
    duration: '00:00:18:12',
    srcUrl: portraitUrl,
    palette: ['#252a30', '#8c949c', '#dde2e7'],
  },
  {
    id: 'clip-colonnade',
    name: 'A019_TRAVERTINE_SUN.MOV',
    subtitle: 'Golden Colonnade',
    codec: '35mm Kodak 500T',
    fps: '24.00 fps',
    duration: '00:00:24:06',
    srcUrl: colonnadeUrl,
    palette: ['#24221f', '#b48755', '#f1d6a7'],
    defaultNodes: [
      {
        id: 'col-1',
        name: '高光与暗部平衡',
        kind: 'primary',
        enabled: true,
        x: 46,
        y: 80,
        inputId: null,
        params: createDefaultNodeParams({ exposure: 0.04, contrast: 1.1, highlights: -0.14, shadows: 0.12 }),
      },
      {
        id: 'col-2',
        name: '暖金胶片曲线',
        kind: 'lut',
        enabled: true,
        x: 260,
        y: 80,
        inputId: 'col-1',
        params: createDefaultNodeParams({ temperature: 0.12, lutPresetId: 1, lutIntensity: 0.72, vignette: 0.14 }),
      },
    ],
  },
  {
    id: 'clip-tokyo',
    name: 'B004_TOKYO_RAIN.R3D',
    subtitle: 'Anamorphic Night',
    codec: 'REDCODE RAW 8K',
    fps: '60.00 fps',
    duration: '00:00:15:20',
    srcUrl: tokyoUrl,
    palette: ['#0a171f', '#257c94', '#e02d40'],
    defaultNodes: [
      {
        id: 'tok-1',
        name: '暗夜反差控制',
        kind: 'primary',
        enabled: true,
        x: 46,
        y: 80,
        inputId: null,
        params: createDefaultNodeParams({ contrast: 1.16, saturation: 1.12, temperature: -0.1 }),
      },
      {
        id: 'tok-2',
        name: 'Tokyo 霓虹冷调',
        kind: 'lut',
        enabled: true,
        x: 260,
        y: 80,
        inputId: 'tok-1',
        params: createDefaultNodeParams({ lutPresetId: 3, lutIntensity: 0.78, vignette: 0.18 }),
      },
    ],
  },
];
