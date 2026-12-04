import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sun, Palette, Activity, Film, Aperture, X, Upload, Pipette, Eye, Sliders, Sparkles } from 'lucide-react';
import {
  LUT_PRESETS,
  type EightBand,
  type EyedropperMode,
  type GradeNode,
  type MaskShape,
  type NodeGradeParams,
  type ToolDockTab,
} from '../types/grading';
import type { ParsedCubeLut } from '../utils/cubeLutParser';
import { GlassButton } from './GlassButton';
import { PrecisionSlider } from './PrecisionSlider';

interface BottomCommandDockProps {
  activeTab: ToolDockTab | null;
  onSelectTab: (tab: ToolDockTab | null) => void;
  selectedNode: GradeNode | undefined;
  customLuts: ParsedCubeLut[];
  eyedropperMode: EyedropperMode;
  onSetEyedropper: (mode: EyedropperMode) => void;
  onImportLutFile: (file: File) => void;
  lutImportError: string | null;
  onUpdateNodeParams: (patch: Partial<NodeGradeParams>) => void;
}

const DOCK_ITEMS: { id: ToolDockTab; label: string; icon: React.ReactNode }[] = [
  { id: 'light', label: '曝光画质', icon: <Sun size={14} /> },
  { id: 'balance', label: '色彩平衡', icon: <Palette size={14} /> },
  { id: 'curves', label: '电影曲线', icon: <Activity size={14} /> },
  { id: 'hsl', label: 'HSL 分区', icon: <Sliders size={14} /> },
  { id: 'lut', label: '胶片 LUT', icon: <Film size={14} /> },
  { id: 'mask', label: '蒙版与抠像', icon: <Aperture size={14} /> },
];

const HSL_BANDS: { label: string; color: string }[] = [
  { label: '红', color: '#e62e3d' },
  { label: '橙', color: '#f07c26' },
  { label: '黄', color: '#e5bd24' },
  { label: '绿', color: '#39b85d' },
  { label: '青', color: '#24b3c9' },
  { label: '蓝', color: '#2f6ee8' },
  { label: '紫', color: '#8a46e3' },
  { label: '洋红', color: '#de3a96' },
];

export const BottomCommandDock: React.FC<BottomCommandDockProps> = ({
  activeTab,
  onSelectTab,
  selectedNode,
  customLuts,
  eyedropperMode,
  onSetEyedropper,
  onImportLutFile,
  lutImportError,
  onUpdateNodeParams,
}) => {
  const [puckZone, setPuckZone] = useState<'lift' | 'gamma' | 'gain'>('gamma');
  const [maskSubTab, setMaskSubTab] = useState<'window' | 'qualifier'>('window');
  const [hslMode, setHslMode] = useState<'hueShift' | 'hueSat' | 'hueLum'>('hueSat');
  const curveSvgRef = useRef<SVGSVGElement | null>(null);
  const lutFileRef = useRef<HTMLInputElement | null>(null);
  const [dragCurveIdx, setDragCurveIdx] = useState<number | null>(null);

  if (!selectedNode) return null;
  const params = selectedNode.params;

  const handlePuckDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
    const strength = 0.28;
    onUpdateNodeParams({
      [puckZone]: {
        ...params[puckZone],
        r: nx * strength,
        g: -ny * strength * 0.5,
        b: -nx * strength,
      },
    });
  };

  const activeZoneVec = params[puckZone];
  const puckX = Math.max(-0.85, Math.min(0.85, activeZoneVec.r * 3.1));
  const puckY = Math.max(-0.85, Math.min(0.85, -activeZoneVec.g * 6.2));

  const curveW = 280;
  const curveH = 136;
  const xs = [0, 0.25, 0.5, 0.75, 1];
  const pts = params.curvePoints.map((y, i) => ({
    x: xs[i] * curveW,
    y: (1 - y) * curveH,
  }));
  const curvePath = pts.reduce((acc, pt, idx) => {
    if (idx === 0) return `M ${pt.x} ${pt.y}`;
    const prev = pts[idx - 1];
    const cx = (prev.x + pt.x) / 2;
    return `${acc} C ${cx} ${prev.y}, ${cx} ${pt.y}, ${pt.x} ${pt.y}`;
  }, '');

  const handleCurvePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (dragCurveIdx === null || !curveSvgRef.current) return;
    const rect = curveSvgRef.current.getBoundingClientRect();
    const ny = Math.max(0, Math.min(1, 1 - (e.clientY - rect.top) / rect.height));
    const next = [...params.curvePoints] as NodeGradeParams['curvePoints'];
    next[dragCurveIdx] = Number(ny.toFixed(3));
    onUpdateNodeParams({ curvePoints: next });
  };

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingBottom: 12,
        zIndex: 30,
      }}
    >
      <input
        ref={lutFileRef}
        type="file"
        accept=".cube,.3dl"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) onImportLutFile(f);
          e.target.value = '';
        }}
      />

      <AnimatePresence mode="wait">
        {activeTab && (
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 16, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 12, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 32 }}
            className="glass-panel"
            style={{
              position: 'absolute',
              bottom: 70,
              width: 590,
              maxWidth: '94vw',
              padding: '15px 20px',
              background: 'var(--glass-surface-strong)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
                paddingBottom: 9,
                borderBottom: '1px solid rgba(148, 163, 184, 0.2)',
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--text-primary)' }}>
                  {DOCK_ITEMS.find((d) => d.id === activeTab)?.label}
                </span>
                <span
                  style={{
                    fontSize: 10.5,
                    fontFamily: 'var(--font-mono)',
                    padding: '2px 8px',
                    borderRadius: 999,
                    background: 'rgba(223, 27, 47, 0.1)',
                    color: 'var(--accent-red)',
                  }}
                >
                  节点：{selectedNode.name}
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
                <div style={{ width: 115 }}>
                  <PrecisionSlider
                    label="层混合 Mix"
                    value={params.mix}
                    min={0}
                    max={1}
                    step={0.01}
                    defaultValue={1}
                    onChange={(v) => onUpdateNodeParams({ mix: v })}
                  />
                </div>
                <GlassButton onClick={() => onSelectTab(null)} style={{ padding: '4px 8px' }}>
                  <X size={13} />
                </GlassButton>
              </div>
            </div>

            {activeTab === 'light' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 18px' }}>
                  <PrecisionSlider label="曝光 Exposure (EV)" value={params.exposure} min={-2} max={2} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ exposure: v })} />
                  <PrecisionSlider label="反差 Contrast" value={params.contrast} min={0.5} max={1.8} step={0.02} defaultValue={1} onChange={(v) => onUpdateNodeParams({ contrast: v })} />
                  <PrecisionSlider label="高光 Highlights" value={params.highlights} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ highlights: v })} />
                  <PrecisionSlider label="阴影 Shadows" value={params.shadows} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ shadows: v })} />
                </div>

                <div
                  style={{
                    borderTop: '1px solid rgba(148, 163, 184, 0.22)',
                    paddingTop: 10,
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, fontWeight: 650, color: 'var(--text-secondary)' }}>
                      GPU 实时画质增强（CAS 自适应锐化 + 微反差纹理重建）
                    </span>
                    <GlassButton
                      active={(params.sharpen ?? 0) > 0.05 || (params.clarity ?? 0) > 0.05}
                      onClick={() => {
                        const isEnhanced = (params.sharpen ?? 0) > 0.05 || (params.clarity ?? 0) > 0.05;
                        onUpdateNodeParams(
                          isEnhanced ? { sharpen: 0, clarity: 0 } : { sharpen: 0.58, clarity: 0.26 },
                        );
                      }}
                      style={{ padding: '4px 10px', fontSize: 11 }}
                      title="一键开启/关闭 CAS 画质清晰度增强（不增噪点与白边，播放依然流畅）"
                    >
                      <Sparkles size={11.5} />
                      <span>{(params.sharpen ?? 0) > 0.05 ? '已开启画质增强' : '一键增强画质'}</span>
                    </GlassButton>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px 18px' }}>
                    <PrecisionSlider
                      label="清晰度增强 CAS Sharpen"
                      value={params.sharpen ?? 0}
                      min={0}
                      max={1}
                      step={0.02}
                      defaultValue={0}
                      onChange={(v) => onUpdateNodeParams({ sharpen: v })}
                    />
                    <PrecisionSlider
                      label="微反差 Clarity"
                      value={params.clarity ?? 0}
                      min={-0.5}
                      max={1}
                      step={0.02}
                      defaultValue={0}
                      onChange={(v) => onUpdateNodeParams({ clarity: v })}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'balance' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 9 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>白平衡与饱和度</span>
                    <GlassButton
                      active={eyedropperMode === 'whiteBalance'}
                      onClick={() => onSetEyedropper(eyedropperMode === 'whiteBalance' ? null : 'whiteBalance')}
                      style={{ padding: '4px 10px', fontSize: 11 }}
                      title="点击画面中性灰/白色自动校准白平衡"
                    >
                      <Pipette size={12} />
                      <span>{eyedropperMode === 'whiteBalance' ? '请点画面取样...' : '吸管校白平衡'}</span>
                    </GlassButton>
                  </div>
                  <PrecisionSlider label="色温 Temperature" value={params.temperature} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ temperature: v })} />
                  <PrecisionSlider label="色调 Tint" value={params.tint} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ tint: v })} />
                  <PrecisionSlider label="饱和度 Saturation" value={params.saturation} min={0} max={2} step={0.02} defaultValue={1} onChange={(v) => onUpdateNodeParams({ saturation: v })} />
                </div>

                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 5 }}>
                    {(['lift', 'gamma', 'gain'] as const).map((z) => (
                      <GlassButton
                        key={z}
                        active={puckZone === z}
                        onClick={() => setPuckZone(z)}
                        style={{ padding: '4px 10px', fontSize: 10.5 }}
                      >
                        {z.toUpperCase()}
                      </GlassButton>
                    ))}
                  </div>
                  <div
                    onPointerDown={handlePuckDrag}
                    onPointerMove={handlePuckDrag}
                    onDoubleClick={() =>
                      onUpdateNodeParams({ [puckZone]: { r: 0, g: 0, b: 0, master: 0 } })
                    }
                    title="拖动微调色彩倾向，双击复位"
                    style={{
                      position: 'relative',
                      width: 112,
                      height: 112,
                      borderRadius: '50%',
                      background: 'radial-gradient(circle at 35% 30%, #ffffff, #d5dde7 68%, #b3beca 100%)',
                      border: '2px solid rgba(255,255,255,0.94)',
                      boxShadow: 'inset 0 2px 8px rgba(15,23,42,0.12), 0 10px 24px rgba(15,23,42,0.12)',
                      cursor: 'crosshair',
                    }}
                  >
                    <div
                      style={{
                        position: 'absolute',
                        left: `${50 + puckX * 42}%`,
                        top: `${50 + puckY * 42}%`,
                        transform: 'translate(-50%, -50%)',
                        width: 13,
                        height: 13,
                        borderRadius: '50%',
                        background: 'var(--accent-red)',
                        border: '2px solid #fff',
                        boxShadow: '0 2px 8px rgba(223,27,47,0.5)',
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'curves' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 18 }}>
                <div style={{ padding: 10, borderRadius: 16, background: '#0e1116', border: '1px solid rgba(255,255,255,0.2)' }}>
                  <svg
                    ref={curveSvgRef}
                    width={curveW}
                    height={curveH}
                    onPointerMove={handleCurvePointerMove}
                    onPointerUp={() => setDragCurveIdx(null)}
                    onPointerLeave={() => setDragCurveIdx(null)}
                    style={{ display: 'block', overflow: 'visible', cursor: 'ns-resize' }}
                  >
                    {[0.25, 0.5, 0.75].map((f) => (
                      <React.Fragment key={f}>
                        <line x1={f * curveW} y1={0} x2={f * curveW} y2={curveH} stroke="rgba(255,255,255,0.08)" />
                        <line x1={0} y1={f * curveH} x2={curveW} y2={f * curveH} stroke="rgba(255,255,255,0.08)" />
                      </React.Fragment>
                    ))}
                    <line x1={0} y1={curveH} x2={curveW} y2={0} stroke="rgba(255,255,255,0.18)" strokeDasharray="4 4" />
                    <path d={curvePath} fill="none" stroke="#df1b2f" strokeWidth={2.2} />
                    {pts.map((pt, i) => (
                      <circle
                        key={i}
                        cx={pt.x}
                        cy={pt.y}
                        r={5.5}
                        fill="#ffffff"
                        stroke="#df1b2f"
                        strokeWidth={2}
                        style={{ cursor: 'grab' }}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          setDragCurveIdx(i);
                        }}
                      />
                    ))}
                  </svg>
                </div>

                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 8 }}>
                  <div style={{ fontSize: 12, fontWeight: 620 }}>5 点影调样条曲线</div>
                  <div style={{ fontSize: 11, color: 'var(--text-secondary)', lineHeight: 1.5 }}>
                    直接上下拖动控制点塑造高光滚降与暗部胶片密度。
                  </div>
                  <GlassButton
                    onClick={() => onUpdateNodeParams({ curvePoints: [0, 0.25, 0.5, 0.75, 1] })}
                    style={{ alignSelf: 'flex-start', padding: '5px 12px', fontSize: 11 }}
                  >
                    拉直曲线
                  </GlassButton>
                </div>
              </div>
            )}

            {activeTab === 'hsl' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(
                      [
                        ['hueShift', '色相偏移 Hue'],
                        ['hueSat', '分色饱和 Sat'],
                        ['hueLum', '分色明度 Lum'],
                      ] as const
                    ).map(([m, label]) => (
                      <GlassButton key={m} active={hslMode === m} onClick={() => setHslMode(m)} style={{ padding: '5px 11px', fontSize: 11 }}>
                        {label}
                      </GlassButton>
                    ))}
                  </div>
                  <GlassButton
                    onClick={() =>
                      onUpdateNodeParams({
                        hueShift: [0, 0, 0, 0, 0, 0, 0, 0],
                        hueSat: [1, 1, 1, 1, 1, 1, 1, 1],
                        hueLum: [0, 0, 0, 0, 0, 0, 0, 0],
                      })
                    }
                    style={{ padding: '4px 10px', fontSize: 11 }}
                  >
                    重置 HSL
                  </GlassButton>
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px 16px' }}>
                  {HSL_BANDS.map((band, idx) => {
                    const arr = params[hslMode];
                    const min = hslMode === 'hueShift' ? -0.25 : hslMode === 'hueSat' ? 0 : -0.5;
                    const max = hslMode === 'hueShift' ? 0.25 : hslMode === 'hueSat' ? 2 : 0.5;
                    const defVal = hslMode === 'hueSat' ? 1 : 0;
                    return (
                      <div key={band.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                        <span
                          style={{
                            width: 10,
                            height: 10,
                            borderRadius: '50%',
                            background: band.color,
                            flexShrink: 0,
                          }}
                        />
                        <div style={{ flex: 1 }}>
                          <PrecisionSlider
                            label={band.label}
                            value={arr[idx]}
                            min={min}
                            max={max}
                            step={0.01}
                            defaultValue={defVal}
                            onChange={(val) => {
                              const next = [...arr] as EightBand;
                              next[idx] = val;
                              onUpdateNodeParams({ [hslMode]: next });
                            }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {activeTab === 'lut' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    内置胶片预设 & 导入外部 3D LUT（已导入 {customLuts.length} 个）
                  </span>
                  <GlassButton active onClick={() => lutFileRef.current?.click()} style={{ padding: '5px 12px', fontSize: 11.5 }}>
                    <Upload size={12.5} />
                    <span>导入 .cube / .3dl LUT</span>
                  </GlassButton>
                </div>

                {lutImportError && (
                  <div style={{ fontSize: 11, color: '#be123c', background: 'rgba(225,29,72,0.1)', padding: '6px 10px', borderRadius: 8 }}>
                    {lutImportError}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                  {LUT_PRESETS.map((lut) => {
                    const active = params.lutPresetId === lut.id;
                    return (
                      <GlassButton
                        key={lut.id}
                        active={active}
                        onClick={() => onUpdateNodeParams({ lutPresetId: lut.id, customLutId: undefined })}
                        style={{ flexDirection: 'column', padding: '7px 11px', minWidth: 94, borderRadius: 14 }}
                      >
                        <div style={{ display: 'flex', gap: 3 }}>
                          {lut.previewStops.map((c) => (
                            <span key={c} style={{ width: 10, height: 10, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.7)' }} />
                          ))}
                        </div>
                        <span style={{ fontSize: 11 }}>{lut.name}</span>
                      </GlassButton>
                    );
                  })}

                  {customLuts.map((clut) => {
                    const active = params.lutPresetId === 100 && params.customLutId === clut.id;
                    return (
                      <GlassButton
                        key={clut.id}
                        active={active}
                        onClick={() => onUpdateNodeParams({ lutPresetId: 100, customLutId: clut.id })}
                        style={{ flexDirection: 'column', padding: '7px 11px', minWidth: 100, borderRadius: 14 }}
                      >
                        <div style={{ display: 'flex', gap: 3 }}>
                          {clut.previewStops.map((c, ci) => (
                            <span key={ci} style={{ width: 10, height: 10, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.7)' }} />
                          ))}
                        </div>
                        <span style={{ fontSize: 11, maxWidth: 92, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {clut.name}
                        </span>
                      </GlassButton>
                    );
                  })}
                </div>
                <PrecisionSlider label="LUT 混合强度" value={params.lutIntensity} min={0} max={1} step={0.02} defaultValue={0.75} onChange={(v) => onUpdateNodeParams({ lutIntensity: v })} />
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                  <PrecisionSlider label="胶片颗粒 Film Grain" value={params.filmGrain} min={0} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ filmGrain: v })} />
                  <PrecisionSlider label="高光红晕 Halation" value={params.halation} min={0} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ halation: v })} />
                </div>
              </div>
            )}

            {activeTab === 'mask' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 11 }}>
                {/* Sub-tabs: Power Window Shape Mask vs HSL Color Qualifier */}
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <GlassButton active={maskSubTab === 'window'} onClick={() => setMaskSubTab('window')} style={{ padding: '5px 12px', fontSize: 11.5 }}>
                      形状蒙版 Power Window
                    </GlassButton>
                    <GlassButton active={maskSubTab === 'qualifier'} onClick={() => setMaskSubTab('qualifier')} style={{ padding: '5px 12px', fontSize: 11.5 }}>
                      HSL 色彩抠像选区
                    </GlassButton>
                  </div>

                  {maskSubTab === 'window' ? (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <GlassButton active={params.maskEnabled} onClick={() => onUpdateNodeParams({ maskEnabled: !params.maskEnabled })} style={{ padding: '5px 11px', fontSize: 11 }}>
                        {params.maskEnabled ? '已启用形状蒙版' : '启用形状蒙版'}
                      </GlassButton>
                      {params.maskEnabled && (
                        <GlassButton active={params.maskInvert} onClick={() => onUpdateNodeParams({ maskInvert: !params.maskInvert })} style={{ padding: '5px 11px', fontSize: 11 }}>
                          {params.maskInvert ? '反转（选外围）' : '正向（选内部）'}
                        </GlassButton>
                      )}
                    </div>
                  ) : (
                    <div style={{ display: 'flex', gap: 6 }}>
                      <GlassButton active={params.qualEnabled} onClick={() => onUpdateNodeParams({ qualEnabled: !params.qualEnabled })} style={{ padding: '5px 11px', fontSize: 11 }}>
                        {params.qualEnabled ? '已启用色彩抠像' : '启用色彩抠像'}
                      </GlassButton>
                      <GlassButton
                        active={eyedropperMode === 'qualifier'}
                        onClick={() => onSetEyedropper(eyedropperMode === 'qualifier' ? null : 'qualifier')}
                        style={{ padding: '5px 10px', fontSize: 11 }}
                      >
                        <Pipette size={11.5} />
                        <span>吸管取色</span>
                      </GlassButton>
                      <GlassButton
                        active={params.qualHighlight}
                        onClick={() => onUpdateNodeParams({ qualHighlight: !params.qualHighlight })}
                        style={{ padding: '5px 10px', fontSize: 11 }}
                        title="高亮查看当前蒙版/抠像作用区域"
                      >
                        <Eye size={11.5} />
                        <span>高光预览</span>
                      </GlassButton>
                    </div>
                  )}
                </div>

                {maskSubTab === 'window' && (
                  <>
                    <div style={{ display: 'flex', gap: 6 }}>
                      {(
                        [
                          ['ellipse', '椭圆'],
                          ['rect', '矩形'],
                          ['gradient', '线性渐变'],
                          ['polygon', '自由多边形 (6点)'],
                        ] as [MaskShape, string][]
                      ).map(([shape, label]) => (
                        <GlassButton
                          key={shape}
                          active={params.maskShape === shape}
                          onClick={() => onUpdateNodeParams({ maskEnabled: true, maskShape: shape })}
                          style={{ padding: '5px 11px', fontSize: 11 }}
                        >
                          {label}
                        </GlassButton>
                      ))}
                    </div>

                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                      {params.maskShape !== 'polygon' && params.maskShape !== 'gradient' && (
                        <>
                          <PrecisionSlider label="宽度 Width" value={params.maskRadius} min={0.06} max={0.9} step={0.01} defaultValue={0.28} onChange={(v) => onUpdateNodeParams({ maskRadius: v })} />
                          <PrecisionSlider label="高度 Height" value={params.maskRadiusY} min={0.06} max={0.9} step={0.01} defaultValue={0.28} onChange={(v) => onUpdateNodeParams({ maskRadiusY: v })} />
                        </>
                      )}
                      {params.maskShape !== 'polygon' && (
                        <PrecisionSlider label="旋转 Angle" value={params.maskAngle} min={-3.14} max={3.14} step={0.03} defaultValue={0} onChange={(v) => onUpdateNodeParams({ maskAngle: v })} />
                      )}
                      <PrecisionSlider label="边缘羽化 Feather" value={params.maskFeather} min={0.01} max={0.65} step={0.01} defaultValue={0.22} onChange={(v) => onUpdateNodeParams({ maskFeather: v })} />
                      <PrecisionSlider label="光学暗角 Vignette" value={params.vignette} min={0} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ vignette: v })} />
                    </div>
                  </>
                )}

                {maskSubTab === 'qualifier' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
                    <PrecisionSlider label="目标色相 Hue" value={params.qualHueCenter} min={0} max={1} step={0.01} defaultValue={0.08} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualHueCenter: v })} />
                    <PrecisionSlider label="色相容差 Width" value={params.qualHueWidth} min={0.02} max={0.45} step={0.01} defaultValue={0.14} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualHueWidth: v })} />
                    <PrecisionSlider label="最低饱和度 Sat" value={params.qualSatMin} min={0} max={0.9} step={0.01} defaultValue={0.18} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualSatMin: v })} />
                    <PrecisionSlider label="暗部下限 LumMin" value={params.qualLumMin} min={0} max={0.9} step={0.01} defaultValue={0.08} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualLumMin: v })} />
                    <PrecisionSlider label="亮部上限 LumMax" value={params.qualLumMax} min={0.1} max={1} step={0.01} defaultValue={0.95} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualLumMax: v })} />
                    <PrecisionSlider label="边缘柔化 Soft" value={params.qualSoftness} min={0.01} max={0.3} step={0.01} defaultValue={0.08} onChange={(v) => onUpdateNodeParams({ qualEnabled: true, qualSoftness: v })} />
                  </div>
                )}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom Capsule Command Bar */}
      <nav
        className="glass-panel"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          padding: 6,
          borderRadius: 9999,
        }}
      >
        {DOCK_ITEMS.map((item) => {
          const isActive = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => onSelectTab(isActive ? null : item.id)}
              style={{
                position: 'relative',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                padding: '9px 17px',
                borderRadius: 9999,
                border: 'none',
                background: 'transparent',
                color: isActive ? '#ffffff' : 'var(--text-primary)',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                zIndex: 1,
                transition: 'color 180ms ease',
              }}
            >
              {isActive && (
                <motion.span
                  layoutId="dock-active-pill"
                  transition={{ type: 'spring', stiffness: 460, damping: 32 }}
                  style={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: 9999,
                    background: 'linear-gradient(135deg, var(--accent-red-bright), var(--accent-red))',
                    boxShadow: 'var(--shadow-red-pill)',
                    zIndex: -1,
                  }}
                />
              )}
              {item.icon}
              <span>{item.label}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
};
