import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Reorder } from 'motion/react';
import { Layers, Plus, GripVertical, Trash2, GitBranch } from 'lucide-react';
import type { ScopeTelemetry } from '../engine/webgpuPipeline';
import { compileDagPlan, type GradeNode, type NodeKind, type ToolDockTab } from '../types/grading';
import { GlassButton } from './GlassButton';

interface RightTelemetryStackProps {
  registerScopeListener: (fn: ((s: ScopeTelemetry | null) => void) | null) => void;
  nodes: GradeNode[];
  outputInputIds: string[];
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onReorderNodes: (next: GradeNode[]) => void;
  onAddNode: (kind: NodeKind) => void;
  onToggleNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
  onOpenNodeGraph: () => void;
  onJumpToTool: (tab: ToolDockTab) => void;
}

type ScopeMode = 'parade' | 'waveform' | 'histogram';

const KIND_TO_DOCK: Record<NodeKind, ToolDockTab> = {
  primary: 'light',
  balance: 'balance',
  curve: 'curves',
  hsl: 'hsl',
  lut: 'lut',
  window: 'mask',
};

export const RightTelemetryStack: React.FC<RightTelemetryStackProps> = ({
  registerScopeListener,
  nodes,
  outputInputIds,
  selectedNodeId,
  onSelectNode,
  onReorderNodes,
  onAddNode,
  onToggleNode,
  onDeleteNode,
  onOpenNodeGraph,
  onJumpToTool,
}) => {
  const mainScopeRef = useRef<HTMLCanvasElement | null>(null);
  const vectorRef = useRef<HTMLCanvasElement | null>(null);
  const waveScratchRef = useRef<HTMLCanvasElement | null>(null);
  const latestScopesRef = useRef<ScopeTelemetry | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);
  const [scopeMode, setScopeMode] = useState<ScopeMode>('parade');
  const scopeModeRef = useRef<ScopeMode>(scopeMode);
  scopeModeRef.current = scopeMode;

  const activePathIds = useMemo(
    () => compileDagPlan(nodes, outputInputIds).activePathIds,
    [nodes, outputInputIds],
  );

  const drawScopes = useCallback((scopes: ScopeTelemetry | null) => {
    if (!scopes) return;
    latestScopesRef.current = scopes;
    const mode = scopeModeRef.current;

    const pc = mainScopeRef.current;
    if (pc) {
      const ctx = pc.getContext('2d');
      if (ctx) {
        const w = pc.width;
        const h = pc.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0e1116';
        ctx.fillRect(0, 0, w, h);

        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1;
        for (const frac of [0.25, 0.5, 0.75]) {
          ctx.beginPath();
          ctx.moveTo(0, h * frac);
          ctx.lineTo(w, h * frac);
          ctx.stroke();
        }

        if (mode === 'parade') {
          ctx.beginPath();
          ctx.moveTo(w / 3, 0);
          ctx.lineTo(w / 3, h);
          ctx.moveTo((w * 2) / 3, 0);
          ctx.lineTo((w * 2) / 3, h);
          ctx.stroke();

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
          drawChannel(scopes.paradeR, 0, 'rgba(248, 64, 80, 0.92)');
          drawChannel(scopes.paradeG, w / 3, 'rgba(72, 224, 134, 0.90)');
          drawChannel(scopes.paradeB, (w * 2) / 3, 'rgba(88, 168, 255, 0.92)');
        } else if (mode === 'waveform') {
          const sw = scopes.width;
          const sh = scopes.height;
          if (!waveScratchRef.current) waveScratchRef.current = document.createElement('canvas');
          const wc = waveScratchRef.current;
          if (wc.width !== sw || wc.height !== sh) {
            wc.width = sw;
            wc.height = sh;
          }
          const wctx = wc.getContext('2d');
          if (wctx) {
            const imgData = wctx.createImageData(sw, sh);
            const buf = imgData.data;
            for (let i = 0; i < sw * sh; i++) {
              const val = scopes.waveformBins[i];
              if (val > 0) {
                const p = i * 4;
                buf[p] = 176;
                buf[p + 1] = 238;
                buf[p + 2] = 210;
                buf[p + 3] = Math.min(255, val * 2);
              }
            }
            wctx.putImageData(imgData, 0, 0);
            ctx.drawImage(wc, 0, 0, w, h);
          }
        } else {
          const drawHist = (arr: Uint8Array, fill: string, stroke: string) => {
            ctx.fillStyle = fill;
            ctx.strokeStyle = stroke;
            ctx.lineWidth = 1.2;
            ctx.beginPath();
            ctx.moveTo(0, h);
            for (let i = 0; i < arr.length; i++) {
              const x = (i / (arr.length - 1)) * w;
              const y = h - (arr[i] / 255) * (h - 8);
              ctx.lineTo(x, y);
            }
            ctx.lineTo(w, h);
            ctx.closePath();
            ctx.fill();
            ctx.stroke();
          };
          drawHist(scopes.histR, 'rgba(248, 64, 80, 0.28)', 'rgba(248, 64, 80, 0.9)');
          drawHist(scopes.histG, 'rgba(72, 224, 134, 0.25)', 'rgba(72, 224, 134, 0.85)');
          drawHist(scopes.histB, 'rgba(88, 168, 255, 0.28)', 'rgba(88, 168, 255, 0.9)');
        }
      }
    }

    const vc = vectorRef.current;
    if (vc) {
      const ctx = vc.getContext('2d');
      if (ctx) {
        const w = vc.width;
        const h = vc.height;
        const cx = w / 2;
        const cy = h / 2;
        const r = Math.min(cx, cy) - 10;

        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0e1116';
        ctx.beginPath();
        ctx.arc(cx, cy, r + 6, 0, Math.PI * 2);
        ctx.fill();

        ctx.strokeStyle = 'rgba(255,255,255,0.12)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(cx, cy, r, 0, Math.PI * 2);
        ctx.arc(cx, cy, r * 0.5, 0, Math.PI * 2);
        ctx.moveTo(cx - r, cy);
        ctx.lineTo(cx + r, cy);
        ctx.moveTo(cx, cy - r);
        ctx.lineTo(cx, cy + r);
        ctx.stroke();

        ctx.strokeStyle = 'rgba(245, 180, 120, 0.25)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - r * 0.45, cy - r * 0.72);
        ctx.stroke();

        ctx.fillStyle = 'rgba(235, 242, 255, 0.65)';
        const pts = scopes.vectorPoints;
        for (let i = 0; i < pts.length; i += 2) {
          const px = cx + pts[i] * r * 0.92;
          const py = cy + pts[i + 1] * r * 0.92;
          ctx.fillRect(px, py, 1.5, 1.5);
        }
      }
    }
  }, []);

  useEffect(() => {
    registerScopeListener(drawScopes);
    return () => registerScopeListener(null);
  }, [drawScopes, registerScopeListener]);

  useEffect(() => {
    if (latestScopesRef.current) drawScopes(latestScopesRef.current);
  }, [drawScopes, scopeMode]);

  return (
    <aside
      style={{
        width: 268,
        height: '100%',
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        gap: 10,
      }}
    >
      <div className="glass-panel" style={{ padding: 11, display: 'flex', flexDirection: 'column', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 650 }}>光学示波器</span>
          <div style={{ display: 'flex', gap: 3 }}>
            {(
              [
                ['parade', 'Parade'],
                ['waveform', '波形'],
                ['histogram', '直方图'],
              ] as [ScopeMode, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                onClick={() => setScopeMode(m)}
                style={{
                  padding: '2px 6px',
                  borderRadius: 6,
                  border: 'none',
                  background: scopeMode === m ? '#df1b2f' : 'rgba(148,163,184,0.2)',
                  color: scopeMode === m ? '#fff' : '#4a5565',
                  fontSize: 9.5,
                  fontWeight: 650,
                  cursor: 'pointer',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <canvas
            ref={mainScopeRef}
            width={150}
            height={88}
            style={{ flex: 1, height: 88, borderRadius: 12, border: '1px solid rgba(255,255,255,0.2)', display: 'block' }}
          />
          <canvas
            ref={vectorRef}
            width={86}
            height={86}
            style={{ width: 86, height: 86, borderRadius: '50%', border: '1px solid rgba(255,255,255,0.2)', display: 'block' }}
          />
        </div>
      </div>

      <div
        className="glass-panel"
        style={{
          flex: 1,
          minHeight: 0,
          padding: 11,
          display: 'flex',
          flexDirection: 'column',
          gap: 8,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={13} color="#df1b2f" />
            <span style={{ fontSize: 12, fontWeight: 650 }}>调色图层栈</span>
            <span className="tabular-nums" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
              ({nodes.length}/8)
            </span>
          </div>

          <GlassButton onClick={() => setAddMenuOpen((v) => !v)} style={{ padding: '4px 9px', fontSize: 11 }}>
            <Plus size={12} />
            <span>新建层</span>
          </GlassButton>
        </div>

        {addMenuOpen && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 7,
              borderRadius: 12,
              background: 'rgba(255,255,255,0.75)',
              border: '1px solid rgba(255,255,255,0.9)',
            }}
          >
            {(
              [
                ['primary', '+ 曝光平衡'],
                ['curve', '+ 电影曲线'],
                ['hsl', '+ HSL 二级'],
                ['lut', '+ 胶片 LUT'],
                ['window', '+ 局部遮罩'],
              ] as [NodeKind, string][]
            ).map(([kind, label]) => (
              <button
                key={kind}
                onClick={() => {
                  onAddNode(kind);
                  setAddMenuOpen(false);
                }}
                style={{
                  padding: '5px 7px',
                  borderRadius: 9,
                  border: '1px solid rgba(148,163,184,0.25)',
                  background: 'rgba(255,255,255,0.88)',
                  fontSize: 11,
                  fontWeight: 600,
                  cursor: 'pointer',
                  color: 'var(--text-primary)',
                }}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 2 }}>
          <Reorder.Group
            axis="y"
            values={nodes}
            onReorder={onReorderNodes}
            style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 6 }}
          >
            {nodes.map((node, idx) => {
              const selected = node.id === selectedNodeId;
              const isLive = activePathIds.has(node.id);
              return (
                <Reorder.Item
                  key={node.id}
                  value={node}
                  onClick={() => {
                    onSelectNode(node.id);
                    onJumpToTool(KIND_TO_DOCK[node.kind]);
                  }}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 7,
                    padding: '8px 9px',
                    borderRadius: 15,
                    background: selected ? 'rgba(255, 255, 255, 0.9)' : 'rgba(255, 255, 255, 0.52)',
                    border: selected
                      ? '1.5px solid rgba(223, 27, 47, 0.55)'
                      : '1px solid rgba(255, 255, 255, 0.86)',
                    boxShadow: selected ? '0 8px 18px -6px rgba(223, 27, 47, 0.22)' : 'var(--shadow-glass-sm)',
                    cursor: 'grab',
                    opacity: node.enabled && isLive ? 1 : 0.56,
                  }}
                >
                  <GripVertical size={12.5} color="#8692a2" style={{ flexShrink: 0 }} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span className="tabular-nums" style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
                        0{idx + 1}
                      </span>
                      <span style={{ fontSize: 11.5, fontWeight: 620, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {node.name}
                      </span>
                    </div>
                    <div style={{ fontSize: 9.5, color: isLive ? 'var(--text-muted)' : '#df1b2f' }}>
                      {isLive ? `Mix ${Math.round(node.params.mix * 100)}%` : '未接入输出链路'}
                    </div>
                  </div>

                  {nodes.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(node.id);
                      }}
                      title="删除此层"
                      style={{ border: 'none', background: 'transparent', color: 'var(--text-muted)', cursor: 'pointer', padding: 2 }}
                    >
                      <Trash2 size={11.5} />
                    </button>
                  )}

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleNode(node.id);
                    }}
                    title="启用 / 绕过"
                    style={{
                      width: 10,
                      height: 10,
                      borderRadius: '50%',
                      border: 'none',
                      cursor: 'pointer',
                      flexShrink: 0,
                      background: node.enabled ? 'var(--accent-red)' : 'var(--silver-shadow)',
                    }}
                  />
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </div>

        <GlassButton onClick={onOpenNodeGraph} style={{ width: '100%', padding: '7px 10px', fontSize: 11.5 }}>
          <GitBranch size={12} />
          <span>打开分屏节点工作台</span>
        </GlassButton>
      </div>
    </aside>
  );
};
