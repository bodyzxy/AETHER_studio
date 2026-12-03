export interface ParsedCubeLut {
  id: string;
  name: string;
  size: number;
  domainMin: [number, number, number];
  domainMax: [number, number, number];
  /** Flattened RGBA8 3D texture data (size * size * size * 4 bytes) */
  rgba8: Uint8Array<ArrayBuffer>;
  previewStops: [string, string, string];
}

function toHex(r: number, g: number, b: number): string {
  const c = (v: number) =>
    Math.max(0, Math.min(255, Math.round(v * 255)))
      .toString(16)
      .padStart(2, '0');
  return `#${c(r)}${c(g)}${c(b)}`;
}

export function createIdentityCubeLut(size = 2): ParsedCubeLut {
  const buf = new ArrayBuffer(size * size * size * 4);
  const rgba8 = new Uint8Array(buf);
  let ptr = 0;
  for (let b = 0; b < size; b++) {
    for (let g = 0; g < size; g++) {
      for (let r = 0; r < size; r++) {
        rgba8[ptr++] = Math.round((r / (size - 1)) * 255);
        rgba8[ptr++] = Math.round((g / (size - 1)) * 255);
        rgba8[ptr++] = Math.round((b / (size - 1)) * 255);
        rgba8[ptr++] = 255;
      }
    }
  }
  return {
    id: 'identity',
    name: 'Identity',
    size,
    domainMin: [0, 0, 0],
    domainMax: [1, 1, 1],
    rgba8,
    previewStops: ['#20242a', '#7c8794', '#eef2f6'],
  };
}

/**
 * Parses Adobe/Resolve standard `.cube` and `.3dl` 3D LUT text files into GPU-ready RGBA8 3D texture bytes.
 */
export function parseLutFile(filename: string, text: string): ParsedCubeLut {
  const lines = text.split(/\r?\n/);
  const is3dl = filename.toLowerCase().endsWith('.3dl');

  let title = filename.replace(/\.(cube|3dl)$/i, '');
  let size = 0;
  let domainMin: [number, number, number] = [0, 0, 0];
  let domainMax: [number, number, number] = [1, 1, 1];
  const entries: [number, number, number][] = [];

  for (const raw of lines) {
    const line = raw.split('#')[0].trim();
    if (!line) continue;

    if (line.startsWith('TITLE')) {
      const m = line.match(/TITLE\s+"?([^"]+)"?/i);
      if (m?.[1]) title = m[1].trim();
      continue;
    }
    if (line.startsWith('LUT_3D_SIZE')) {
      const parts = line.split(/\s+/);
      size = parseInt(parts[1] ?? '0', 10);
      continue;
    }
    if (line.startsWith('LUT_1D_SIZE')) {
      throw new Error('暂仅支持 3D LUT（LUT_3D_SIZE），请导入标准 3D .cube 或 .3dl 文件');
    }
    if (line.startsWith('DOMAIN_MIN')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3) domainMin = [p[0], p[1], p[2]];
      continue;
    }
    if (line.startsWith('DOMAIN_MAX')) {
      const p = line.split(/\s+/).slice(1).map(Number);
      if (p.length >= 3) domainMax = [p[0], p[1], p[2]];
      continue;
    }
    if (/^[A-Za-z_]/.test(line)) {
      // Skip metadata keywords such as 3DMESH, Mesh, etc.
      continue;
    }

    const nums = line.split(/\s+/).map(Number);
    if (nums.length >= 3 && nums.slice(0, 3).every((n) => Number.isFinite(n))) {
      // Skip 1D shaper header line in .3dl files (usually > 4 numbers)
      if (is3dl && nums.length > 4) continue;
      entries.push([nums[0], nums[1], nums[2]]);
    }
  }

  if (size <= 0 && entries.length > 0) {
    const cubeRoot = Math.round(Math.cbrt(entries.length));
    if (cubeRoot * cubeRoot * cubeRoot === entries.length) {
      size = cubeRoot;
    }
  }

  if (size < 2 || entries.length !== size * size * size) {
    throw new Error(`无效的 3D LUT 数据：期望 ${size > 0 ? size ** 3 : 'N³'} 条 RGB 记录，实际读取到 ${entries.length} 条`);
  }

  // Normalize .3dl 12-bit integer values (0..4095) if detected
  const maxVal = entries.reduce((m, [r, g, b]) => Math.max(m, r, g, b), 0);
  const scale = is3dl && maxVal > 1.5 ? (maxVal > 1024 ? 4095 : 1023) : 1;

  const buf = new ArrayBuffer(size * size * size * 4);
  const rgba8 = new Uint8Array(buf);

  // Standard .cube order: R fastest, then G, then B -> matches WebGPU/WebGL2 3D texture layout (x=R, y=G, z=B)
  for (let i = 0; i < entries.length; i++) {
    const [r, g, b] = entries[i];
    const base = i * 4;
    rgba8[base + 0] = Math.max(0, Math.min(255, Math.round((r / scale) * 255)));
    rgba8[base + 1] = Math.max(0, Math.min(255, Math.round((g / scale) * 255)));
    rgba8[base + 2] = Math.max(0, Math.min(255, Math.round((b / scale) * 255)));
    rgba8[base + 3] = 255;
  }

  const lowIdx = Math.floor(entries.length * 0.12);
  const midIdx = Math.floor(entries.length * 0.5);
  const highIdx = Math.floor(entries.length * 0.88);
  const stop = (idx: number) => {
    const e = entries[idx] ?? [0.5, 0.5, 0.5];
    return toHex(e[0] / scale, e[1] / scale, e[2] / scale);
  };

  return {
    id: `lut-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    name: title,
    size,
    domainMin,
    domainMax,
    rgba8,
    previewStops: [stop(lowIdx), stop(midIdx), stop(highIdx)],
  };
}
