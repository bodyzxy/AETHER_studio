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
    // Gracefully ignored in browser mode
  }
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const step = 0x8000;
  for (let i = 0; i < bytes.length; i += step) {
    const slice = bytes.subarray(i, i + step);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

async function writeBytesToPathChunked(path: string, bytes: Uint8Array): Promise<void> {
  const { invoke } = await import('@tauri-apps/api/core');
  const CHUNK_SIZE = 1024 * 1024 * 1.5; // 1.5MB chunks (multiple of 3)
  if (bytes.length === 0) {
    await invoke('write_export_chunk', { path, base64Chunk: '', append: false });
    return;
  }
  for (let offset = 0; offset < bytes.length; offset += CHUNK_SIZE) {
    const slice = bytes.subarray(offset, offset + CHUNK_SIZE);
    await invoke('write_export_chunk', {
      path,
      base64Chunk: uint8ToBase64(slice),
      append: offset > 0,
    });
  }
}

export async function saveBlobNativeOrBrowser(
  blob: Blob,
  defaultName: string,
  filterName: string,
  extensions: string[],
): Promise<string | null> {
  if (isTauriRuntime()) {
    const { invoke } = await import('@tauri-apps/api/core');
    const chosenPath = await invoke<string | null>('pick_export_save_path', {
      defaultName,
      filterName,
      extensions,
    });
    if (!chosenPath) return null;
    const buf = await blob.arrayBuffer();
    await writeBytesToPathChunked(chosenPath, new Uint8Array(buf));
    return chosenPath;
  }

  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.download = defaultName;
  link.href = url;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
  return defaultName;
}

export async function checkFfmpegAvailable(): Promise<boolean> {
  if (!isTauriRuntime()) return false;
  try {
    const { invoke } = await import('@tauri-apps/api/core');
    return await invoke<boolean>('check_ffmpeg_available');
  } catch {
    return false;
  }
}

export async function saveAndTranscodeVideo(
  recordedBlob: Blob,
  defaultName: string,
  filterName: string,
  extensions: string[],
  formatId: string,
  bitrateMbps: number,
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return saveBlobNativeOrBrowser(recordedBlob, defaultName, filterName, extensions);
  }
  const { invoke } = await import('@tauri-apps/api/core');
  const chosenPath = await invoke<string | null>('pick_export_save_path', {
    defaultName,
    filterName,
    extensions,
  });
  if (!chosenPath) return null;

  const tempPath = await invoke<string>('get_temp_export_path', {
    filename: `aether_raw_${Date.now()}.webm`,
  });
  const buf = await recordedBlob.arrayBuffer();
  await writeBytesToPathChunked(tempPath, new Uint8Array(buf));
  await invoke('transcode_video_file', {
    tempInput: tempPath,
    outputPath: chosenPath,
    formatId,
    bitrateMbps,
  });
  return chosenPath;
}
