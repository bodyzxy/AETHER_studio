import React, { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Layers, GitBranch } from 'lucide-react';
import type { ScopeTelemetry } from '../engine/webgpuPipeline';
import type { GradeLayer, ToolDockTab } from '../types/grading';
import { GlassButton } from './GlassButton';

interface RightTelemetryStackProps {
  scopes: ScopeTelemetry | null;
  layers: GradeLayer[];
  onToggleLayer: (id: string) => void;
  onJumpToTool: (tab: ToolDockTab) => void;
}

export const RightTelemetryStack: React.FC<RightTelemetryStackProps> = ({
  scopes,
  layers,
  onToggleLayer,
  onJumpToTool,
}) => {
  const paradeRef = useRef<HTMLCanvasElement | null>(null);
  const vectorRef = useRef<HTMLCanvasElement | null>(null);
  const [nodeMode, setNodeMode] = useState(false);

  useEffect(() => {
    if (!scopes) return;

    // Draw RGB Parade
    const pc = paradeRef.current;
    if (pc) {
      const ctx = pc.getContext('2d');
      if (ctx) {
        const w = pc.width;
        const h = pc.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0d1014';
        ctx.fillRect(0, 0, w, h);

        // Subtle silver grid
        ctx.strokeStyle = 'rgba(255,255,255,0.08)';
        ctx.lineWidth = 1;
        for (let y = 0.25; y < 1; y += 0.25) {
          ctx.beginPath();
          ctx.moveTo(0, h * y);
          ctx.lineTo(w, h * y);
          ctx.stroke();
        }

        const drawChannel = (arr: Uint8Array, offsetX: number, color: string) => {
          const cw = w / 3;
          ctx.strokeStyle = color;
          ctx.lineWidth = 1.4;
          ctx.beginPath();
          for (let i = 0; i < arr.length; i++) {
            const x = offsetX + (i / arr.length) * cw;
            const y = h - (arr[i] / 255) * (h - 10) - 5;
            if (i === 0) ctx.moveTo(x, y);
            else ctx.lineTo(x, y);
          }
          ctx.stroke();
        };

        drawChannel(scopes.paradeR, 0, 'rgba(255, 58, 76, 0.92)');
        drawChannel(scopes.paradeG, w / 3, 'rgba(84, 232, 138, 0.92)');
        drawChannel(scopes.paradeB, (w * 2) / 3, 'rgba(92, 168, 255, 0.92)');
      }
    }

    // Draw Vectorscope
    const vc = vectorRef.current;
    if (vc) {
      const ctx = vc.getContext('2d');
      if (ctx) {
        const w = vc.width;
        const h = vc.height;
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(cx, cy) - 8;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0d1014';
        ctx.beginPath();
        ctx.arc(cx, cy, r + 4, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.14)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();

        ctx.fillStyle = 'rgba(240, 245, 255, 0.55)';
        const pts = scopes.vectorPoints;
        for (let i = 0; i < pts.length; i += 2) {
          const px = cx + pts[i] * r * 0.95;
          const py = cy + pts[i + 1] * r * 0.95;
          ctx.fillRect(px, py, 1.5, 1.5);
        }
      }
    }
  }, [scopes]);

  return (
    <aside
      style={{
        width: 248,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Top: Real-Time Scopes Card */}
      <div className="glass-panel" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 12, fontWeight: 600 }}>实时示波器</span>
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
            PARADE + VEC
          </span>
        </div>

        <canvas
          ref={paradeRef}
          width={220}
          height={88}
          style={{ width: '100%', height: 88, borderRadius: 12, display: 'block' }}
        />

        <div style={{ display: 'flex', justifyContent: 'center' }}>
          <canvas
            ref={vectorRef}
            width={116}
            height={116}
            style={{ width: 112, height: 112, borderRadius: '50%', display: 'block' }}
          />
        </div>
      </div>

      {/* Bottom: Ergonomic Visual Look Stack (Switchable to Node Flow) */}
      <div
        className="glass-panel"
        style={{
          flex: 1,
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          overflow: 'hidden',
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {nodeMode ? <GitBranch size={13} color="#e6192e" /> : <Layers size={13} />}
            <span style={{ fontSize: 12, fontWeight: 600 }}>
              {nodeMode ? '节点流视图' : '调色图层栈'}
            </span>
          </div>
          <GlassButton
            active={nodeMode}
            onClick={() => setNodeMode((v) => !v)}
            style={{ padding: '4px 10px', fontSize: 11 }}
          >
            {nodeMode ? '简洁栈' : '节点流'}
          </GlassButton>
        </div>

        <AnimatePresence mode="wait">
          {!nodeMode ? (
            <motion.div
              key="stack"
              initial={{ opacity: 0, y: 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              style={{
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'stretch',
                gap: 6,
                overflowY: 'auto',
              }}
            >
              {layers.map((layer, idx) => (
                <React.Fragment key={layer.id}>
                  <div
                    onClick={() => layer.dockTarget && onJumpToTool(layer.dockTarget)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '9px 12px',
                      borderRadius: 999,
                      background: layer.enabled
                        ? 'rgba(255, 255, 255, 0.72)'
                        : 'rgba(255, 255, 255, 0.34)',
                      border: '1px solid rgba(255, 255, 255, 0.88)',
                      boxShadow: 'var(--shadow-glass-sm)',
                      cursor: layer.dockTarget ? 'pointer' : 'default',
                      opacity: layer.enabled ? 1 : 0.55,
                    }}
                  >
                    <div style={{ display: 'flex', flexDirection: 'column' }}>
                      <span style={{ fontSize: 12, fontWeight: 600 }}>{layer.label}</span>
                      <span style={{ fontSize: 10, color: 'var(--text-muted)' }}>{layer.subtitle}</span>
                    </div>
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleLayer(layer.id);
                      }}
                      title="启用 / 绕过该层"
                      style={{
                        width: 12,
                        height: 12,
                        borderRadius: '50%',
                        border: 'none',
                        cursor: 'pointer',
                        background: layer.enabled ? 'var(--accent-red)' : 'var(--silver-shadow)',
                        boxShadow: layer.enabled ? '0 0 8px var(--accent-red-glow)' : 'none',
                      }}
                    />
                  </div>
                  {idx < layers.length - 1 && (
                    <div
                      style={{
                        alignSelf: 'center',
                        width: 2,
                        height: 10,
                        background:
                          'linear-gradient(180deg, rgba(230,25,46,0.55), rgba(165,176,189,0.55))',
                      }}
                    />
                  )}
                </React.Fragment>
              ))}
            </motion.div>
          ) : (
            <motion.div
              key="nodes"
              initial={{ opacity: 0, scale: 0.96 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ type: 'spring', stiffness: 360, damping: 28 }}
              style={{
                flex: 1,
                borderRadius: 16,
                background: 'rgba(255,255,255,0.42)',
                border: '1px solid rgba(255,255,255,0.75)',
                padding: 10,
                display: 'flex',
                flexDirection: 'column',
                justifyContent: 'space-around',
                alignItems: 'center',
              }}
            >
              <svg width="200" height="170" viewBox="0 0 200 170">
                <path
                  d="M 100 22 C 100 45, 55 45, 55 72"
                  fill="none"
                  stroke="#e6192e"
                  strokeWidth="2"
                />
                <path
                  d="M 100 22 C 100 45, 145 45, 145 72"
                  fill="none"
                  stroke="#a5b0bd"
                  strokeWidth="2"
                />
                <path
                  d="M 55 96 C 55 122, 100 122, 100 144"
                  fill="none"
                  stroke="#e6192e"
                  strokeWidth="2"
                />
                <path
                  d="M 145 96 C 145 122, 100 122, 100 144"
                  fill="none"
                  stroke="#a5b0bd"
                  strokeWidth="2"
                />
                {[
                  { x: 64, y: 6, label: '01 输入', active: true },
                  { x: 14, y: 72, label: '02 平衡', active: true },
                  { x: 106, y: 72, label: '03 曲线', active: true },
                  { x: 64, y: 140, label: '04 胶片', active: true },
                ].map((n) => (
                  <g key={n.label}>
                    <rect
                      x={n.x}
                      y={n.y}
                      width="76"
                      height="26"
                      rx="13"
                      fill="rgba(255,255,255,0.88)"
                      stroke={n.active ? '#e6192e' : '#b8c2cc'}
                      strokeWidth="1.4"
                    />
                    <text
                      x={n.x + 38}
                      y={n.y + 17}
                      textAnchor="middle"
                      fontSize="11"
                      fontWeight="600"
                      fill="#14181f"
                    >
                      {n.label}
                    </text>
                  </g>
                ))}
              </svg>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </aside>
  );
};
