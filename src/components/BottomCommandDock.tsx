import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sun, Palette, Activity, Film, Aperture, X } from 'lucide-react';
import { LUT_PRESETS, type GradeNode, type NodeGradeParams, type ToolDockTab } from '../types/grading';
import { GlassButton } from './GlassButton';
import { PrecisionSlider } from './PrecisionSlider';

interface BottomCommandDockProps {
  activeTab: ToolDockTab | null;
  onSelectTab: (tab: ToolDockTab | null) => void;
  selectedNode: GradeNode | undefined;
  onUpdateNodeParams: (patch: Partial<NodeGradeParams>) => void;
}

const DOCK_ITEMS: { id: ToolDockTab; label: string; icon: React.ReactNode }[] = [
  { id: 'light', label: '曝光影调', icon: <Sun size={14} /> },
  { id: 'balance', label: '色彩平衡', icon: <Palette size={14} /> },
  { id: 'curves', label: '电影曲线', icon: <Activity size={14} /> },
  { id: 'lut', label: '胶片 LUT', icon: <Film size={14} /> },
  { id: 'mask', label: '局部遮罩', icon: <Aperture size={14} /> },
];

export const BottomCommandDock: React.FC<BottomCommandDockProps> = ({
  activeTab,
  onSelectTab,
  selectedNode,
  onUpdateNodeParams,
}) => {
  const [puckZone, setPuckZone] = useState<'lift' | 'gamma' | 'gain'>('gamma');
  const curveSvgRef = useRef<SVGSVGElement | null>(null);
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

  // Interactive SVG Spline Curve points (x fixed at 0, 0.25, 0.5, 0.75, 1.0)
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
              width: 560,
              maxWidth: '92vw',
              padding: '15px 20px',
              background: 'var(--glass-surface-strong)',
            }}
          >
            {/* Inspector Header: Shows Active Layer + Per-Layer Mix */}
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
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    color: 'var(--text-primary)',
                  }}
                >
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
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px 18px' }}>
                <PrecisionSlider label="曝光 Exposure (EV)" value={params.exposure} min={-2} max={2} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ exposure: v })} />
                <PrecisionSlider label="反差 Contrast" value={params.contrast} min={0.5} max={1.8} step={0.02} defaultValue={1} onChange={(v) => onUpdateNodeParams({ contrast: v })} />
                <PrecisionSlider label="高光 Highlights" value={params.highlights} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ highlights: v })} />
                <PrecisionSlider label="阴影 Shadows" value={params.shadows} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ shadows: v })} />
              </div>
            )}

            {activeTab === 'balance' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <PrecisionSlider label="色温 Temperature" value={params.temperature} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ temperature: v })} />
                  <PrecisionSlider label="色调 Tint" value={params.tint} min={-1} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ tint: v })} />
                  <PrecisionSlider label="饱和度 Saturation" value={params.saturation} min={0} max={2} step={0.02} defaultValue={1} onChange={(v) => onUpdateNodeParams({ saturation: v })} />
                </div>

                {/* Unified Anodized Silver Color Balance Puck */}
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
                      background:
                        'radial-gradient(circle at 35% 30%, #ffffff, #d5dde7 68%, #b3beca 100%)',
                      border: '2px solid rgba(255,255,255,0.94)',
                      boxShadow:
                        'inset 0 2px 8px rgba(15,23,42,0.12), 0 10px 24px rgba(15,23,42,0.12)',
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
                <div
                  style={{
                    padding: 10,
                    borderRadius: 16,
                    background: '#0e1116',
                    border: '1px solid rgba(255,255,255,0.2)',
                  }}
                >
                  <svg
                    ref={curveSvgRef}
                    width={curveW}
                    height={curveH}
                    onPointerMove={handleCurvePointerMove}
                    onPointerUp={() => setDragCurveIdx(null)}
                    onPointerLeave={() => setDragCurveIdx(null)}
                    style={{ display: 'block', overflow: 'visible', cursor: 'ns-resize' }}
                  >
                    {/* Grid & Diagonal Reference */}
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
                    直接上下拖动控制点塑造高光滚降（Highlight Roll-off）与暗部胶片密度。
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

            {activeTab === 'lut' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', gap: 8, overflowX: 'auto', paddingBottom: 4 }}>
                  {LUT_PRESETS.map((lut) => {
                    const active = params.lutPresetId === lut.id;
                    return (
                      <GlassButton
                        key={lut.id}
                        active={active}
                        onClick={() => onUpdateNodeParams({ lutPresetId: lut.id })}
                        style={{ flexDirection: 'column', padding: '8px 12px', minWidth: 96, borderRadius: 16 }}
                      >
                        <div style={{ display: 'flex', gap: 3 }}>
                          {lut.previewStops.map((c) => (
                            <span
                              key={c}
                              style={{ width: 11, height: 11, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.7)' }}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: 11 }}>{lut.name}</span>
                      </GlassButton>
                    );
                  })}
                </div>
                <PrecisionSlider label="胶片 LUT 混合强度" value={params.lutIntensity} min={0} max={1} step={0.02} defaultValue={0.75} onChange={(v) => onUpdateNodeParams({ lutIntensity: v })} />
              </div>
            )}

            {activeTab === 'mask' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <GlassButton
                    active={params.maskEnabled}
                    onClick={() => onUpdateNodeParams({ maskEnabled: !params.maskEnabled })}
                  >
                    <span>{params.maskEnabled ? '已启用局部椭圆遮罩' : '启用局部椭圆遮罩'}</span>
                  </GlassButton>
                  {params.maskEnabled && (
                    <GlassButton
                      active={params.maskInvert}
                      onClick={() => onUpdateNodeParams({ maskInvert: !params.maskInvert })}
                    >
                      <span>{params.maskInvert ? '反转遮罩（选外围）' : '正向遮罩（选内部）'}</span>
                    </GlassButton>
                  )}
                </div>

                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
                  <PrecisionSlider label="遮罩半径 Radius" value={params.maskRadius} min={0.08} max={0.85} step={0.01} defaultValue={0.28} onChange={(v) => onUpdateNodeParams({ maskRadius: v })} />
                  <PrecisionSlider label="边缘羽化 Feather" value={params.maskFeather} min={0.02} max={0.65} step={0.01} defaultValue={0.22} onChange={(v) => onUpdateNodeParams({ maskFeather: v })} />
                  <PrecisionSlider label="光学暗角 Vignette" value={params.vignette} min={0} max={1} step={0.02} defaultValue={0} onChange={(v) => onUpdateNodeParams({ vignette: v })} />
                </div>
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
