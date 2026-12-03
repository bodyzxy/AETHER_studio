import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Sun, Palette, Activity, Film, Aperture, X } from 'lucide-react';
import { LUT_PRESETS, type GradeParams, type ToolDockTab } from '../types/grading';
import { GlassButton } from './GlassButton';

interface BottomCommandDockProps {
  activeTab: ToolDockTab | null;
  onSelectTab: (tab: ToolDockTab | null) => void;
  params: GradeParams;
  onChange: (patch: Partial<GradeParams>) => void;
}

const DOCK_ITEMS: { id: ToolDockTab; label: string; icon: React.ReactNode }[] = [
  { id: 'light', label: '曝光与影调', icon: <Sun size={15} /> },
  { id: 'balance', label: '色彩平衡', icon: <Palette size={15} /> },
  { id: 'curves', label: '电影曲线', icon: <Activity size={15} /> },
  { id: 'lut', label: '胶片 LUT', icon: <Film size={15} /> },
  { id: 'mask', label: '光学暗角', icon: <Aperture size={15} /> },
];

interface SliderRowProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({ label, value, min, max, step, onChange }) => (
  <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 12 }}>
      <span style={{ fontWeight: 550, color: 'var(--text-primary)' }}>{label}</span>
      <span style={{ fontFamily: 'var(--font-mono)', color: 'var(--text-secondary)' }}>
        {value >= 0 ? `+${value.toFixed(2)}` : value.toFixed(2)}
      </span>
    </div>
    <input
      type="range"
      className="aether-slider"
      min={min}
      max={max}
      step={step}
      value={value}
      onChange={(e) => onChange(parseFloat(e.target.value))}
    />
  </div>
);

export const BottomCommandDock: React.FC<BottomCommandDockProps> = ({
  activeTab,
  onSelectTab,
  params,
  onChange,
}) => {
  const [puckZone, setPuckZone] = useState<'lift' | 'gamma' | 'gain'>('gamma');

  const handlePuckDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.buttons !== 1 && e.type !== 'pointerdown') return;
    const rect = e.currentTarget.getBoundingClientRect();
    const nx = Math.max(-1, Math.min(1, ((e.clientX - rect.left) / rect.width) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, ((e.clientY - rect.top) / rect.height) * 2 - 1));
    const strength = 0.25;
    onChange({
      [puckZone]: {
        ...params[puckZone],
        r: nx * strength,
        g: -ny * strength * 0.5,
        b: -nx * strength,
      },
    });
  };

  const activeZoneVec = params[puckZone];
  const puckX = Math.max(-0.85, Math.min(0.85, activeZoneVec.r * 3.4));
  const puckY = Math.max(-0.85, Math.min(0.85, -activeZoneVec.g * 6.8));

  return (
    <div
      style={{
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        paddingBottom: 14,
        zIndex: 30,
      }}
    >
      {/* Contextual Floating Glass Popover Card (Appears ONLY when a capsule is open!) */}
      <AnimatePresence mode="wait">
        {activeTab && (
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 14, scale: 0.96 }}
            transition={{ type: 'spring', stiffness: 420, damping: 30 }}
            className="glass-panel"
            style={{
              position: 'absolute',
              bottom: 76,
              width: 520,
              maxWidth: '92vw',
              padding: '16px 20px',
              background: 'var(--glass-surface-strong)',
            }}
          >
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
                marginBottom: 12,
              }}
            >
              <span style={{ fontSize: 13, fontWeight: 700 }}>
                {DOCK_ITEMS.find((d) => d.id === activeTab)?.label}
              </span>
              <GlassButton onClick={() => onSelectTab(null)} style={{ padding: '4px 8px' }}>
                <X size={13} />
              </GlassButton>
            </div>

            {activeTab === 'light' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <SliderRow label="曝光 Exposure" value={params.exposure} min={-2} max={2} step={0.02} onChange={(v) => onChange({ exposure: v })} />
                <SliderRow label="反差 Contrast" value={params.contrast} min={0.5} max={1.8} step={0.02} onChange={(v) => onChange({ contrast: v })} />
                <SliderRow label="高光 Highlights" value={params.highlights} min={-1} max={1} step={0.02} onChange={(v) => onChange({ highlights: v })} />
                <SliderRow label="阴影 Shadows" value={params.shadows} min={-1} max={1} step={0.02} onChange={(v) => onChange({ shadows: v })} />
              </div>
            )}

            {activeTab === 'balance' && (
              <div style={{ display: 'flex', alignItems: 'center', gap: 22 }}>
                <div style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 12 }}>
                  <SliderRow label="色温 Temp" value={params.temperature} min={-1} max={1} step={0.02} onChange={(v) => onChange({ temperature: v })} />
                  <SliderRow label="色调 Tint" value={params.tint} min={-1} max={1} step={0.02} onChange={(v) => onChange({ tint: v })} />
                  <SliderRow label="饱和度 Sat" value={params.saturation} min={0} max={2} step={0.02} onChange={(v) => onChange({ saturation: v })} />
                </div>

                {/* Unified Anodized Silver & Glass Color Balance Puck */}
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                  <div style={{ display: 'flex', gap: 6 }}>
                    {(['lift', 'gamma', 'gain'] as const).map((z) => (
                      <GlassButton
                        key={z}
                        active={puckZone === z}
                        onClick={() => setPuckZone(z)}
                        style={{ padding: '4px 10px', fontSize: 11 }}
                      >
                        {z.toUpperCase()}
                      </GlassButton>
                    ))}
                  </div>
                  <div
                    onPointerDown={handlePuckDrag}
                    onPointerMove={handlePuckDrag}
                    onDoubleClick={() =>
                      onChange({ [puckZone]: { r: 0, g: 0, b: 0, master: 0 } })
                    }
                    title="拖动调整色彩倾向，双击复位"
                    style={{
                      position: 'relative',
                      width: 112,
                      height: 112,
                      borderRadius: '50%',
                      background:
                        'radial-gradient(circle at 35% 30%, #ffffff, #d5dde7 68%, #b3beca 100%)',
                      border: '2px solid rgba(255,255,255,0.92)',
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
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        background: 'var(--accent-red)',
                        border: '2px solid #fff',
                        boxShadow: '0 2px 8px rgba(230,25,46,0.55)',
                      }}
                    />
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'curves' && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(5, 1fr)', gap: 10 }}>
                  {['黑场', '阴影', '中间调', '高光', '白点'].map((lbl, idx) => (
                    <div key={lbl} style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>{lbl}</span>
                      <input
                        type="range"
                        className="aether-slider"
                        min={0}
                        max={1}
                        step={0.01}
                        value={params.curvePoints[idx]}
                        onChange={(e) => {
                          const next = [...params.curvePoints] as GradeParams['curvePoints'];
                          next[idx] = parseFloat(e.target.value);
                          onChange({ curvePoints: next });
                        }}
                      />
                      <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)' }}>
                        {params.curvePoints[idx].toFixed(2)}
                      </span>
                    </div>
                  ))}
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
                        onClick={() => onChange({ lutPresetId: lut.id })}
                        style={{ flexDirection: 'column', padding: '8px 12px', minWidth: 96, borderRadius: 18 }}
                      >
                        <div style={{ display: 'flex', gap: 3 }}>
                          {lut.previewStops.map((c) => (
                            <span
                              key={c}
                              style={{ width: 12, height: 12, borderRadius: '50%', background: c, border: '1px solid rgba(255,255,255,0.7)' }}
                            />
                          ))}
                        </div>
                        <span style={{ fontSize: 11 }}>{lut.name}</span>
                      </GlassButton>
                    );
                  })}
                </div>
                <SliderRow label="LUT 混合强度" value={params.lutIntensity} min={0} max={1} step={0.02} onChange={(v) => onChange({ lutIntensity: v })} />
              </div>
            )}

            {activeTab === 'mask' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <SliderRow label="光学暗角 Vignette" value={params.vignette} min={0} max={1} step={0.02} onChange={(v) => onChange({ vignette: v })} />
                <SliderRow label="胶片颗粒 Grain" value={params.grain} min={0} max={1} step={0.02} onChange={(v) => onChange({ grain: v })} />
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Main Floating Ergonomic Glass Capsule Command Bar */}
      <nav
        className="glass-panel"
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 8,
          padding: 8,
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
                gap: 8,
                padding: '10px 18px',
                borderRadius: 9999,
                border: 'none',
                background: 'transparent',
                color: isActive ? '#ffffff' : 'var(--text-primary)',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                zIndex: 1,
                transition: 'color 200ms ease',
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
