import type { NodeGradeParams } from '../types/grading';

export interface GpuAdapterSummary {
  name: string;
  backend: string;
  deviceType: string;
}

declare global {
  interface Window {
    __TAURI_INTERNALS__?: unknown;
  }
}

export function isTauriRuntime(): boolean {
  return typeof window !== 'undefined' && Boolean(window.__TAURI_INTERNALS__);
}

export async function fetchRustGpuInfo(): Promise<GpuAdapterSummary | null> {
  if (!isTauriRuntime()) return null;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<GpuAdapterSummary | null>('get_gpu_info');
  } catch {
    return null;
  }
}

export async function syncGradeToRust(
  params: NodeGradeParams,
  splitEnabled: boolean,
  splitPosition: number,
  grain: number,
): Promise<void> {
  if (!isTauriRuntime()) return;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    await invoke('sync_grade_params', {
      params: {
        exposure: params.exposure,
        contrast: params.contrast,
        saturation: params.saturation,
        temperature: params.temperature,
        tint: params.tint,
        highlights: params.highlights,
        shadows: params.shadows,
        lutIntensity: params.lutIntensity,
        lift: [params.lift.r, params.lift.g, params.lift.b, params.lift.master],
        gamma: [params.gamma.r, params.gamma.g, params.gamma.b, params.gamma.master],
        gain: [params.gain.r, params.gain.g, params.gain.b, params.gain.master],
        curvePoints: params.curvePoints,
        splitPosition,
        splitEnabled,
        lutPresetId: params.lutPresetId,
        vignette: params.vignette,
        grain,
      },
    });
  } catch {
    // Gracefully ignored in standalone browser preview
  }
}
