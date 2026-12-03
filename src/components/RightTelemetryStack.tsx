import React, { useEffect, useRef, useState } from 'react';
import { Reorder } from 'motion/react';
import { Layers, Plus, GripVertical, Trash2, Maximize2 } from 'lucide-react';
import type { ScopeTelemetry } from '../engine/webgpuPipeline';
import type { GradeNode, NodeKind, ToolDockTab } from '../types/grading';
import { GlassButton } from './GlassButton';

interface RightTelemetryStackProps {
  scopes: ScopeTelemetry | null;
  nodes: GradeNode[];
  selectedNodeId: string;
  onSelectNode: (id: string) => void;
  onReorderNodes: (next: GradeNode[]) => void;
  onAddNode: (kind: NodeKind) => void;
  onToggleNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
  onOpenNodeGraph: () => void;
  onJumpToTool: (tab: ToolDockTab) => void;
}

const KIND_TO_DOCK: Record<NodeKind, ToolDockTab> = {
  primary: 'light',
  balance: 'balance',
  curve: 'curves',
  lut: 'lut',
  window: 'mask',
};

export const RightTelemetryStack: React.FC<RightTelemetryStackProps> = ({
  scopes,
  nodes,
  selectedNodeId,
  onSelectNode,
  onReorderNodes,
  onAddNode,
  onToggleNode,
  onDeleteNode,
  onOpenNodeGraph,
  onJumpToTool,
}) => {
  const paradeRef = useRef<HTMLCanvasElement | null>(null);
  const vectorRef = useRef<HTMLCanvasElement | null>(null);
  const [addMenuOpen, setAddMenuOpen] = useState(false);

  useEffect(() => {
    if (!scopes) return;

    const pc = paradeRef.current;
    if (pc) {
      const ctx = pc.getContext('2d');
      if (ctx) {
        const w = pc.width;
        const h = pc.height;
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#0e1116';
        ctx.fillRect(0, 0, w, h);

        // Graticule lines
        ctx.strokeStyle = 'rgba(255,255,255,0.09)';
        ctx.lineWidth = 1;
        for (const frac of [0.2, 0.5, 0.8]) {
          ctx.beginPath();
          ctx.moveTo(0, h * frac);
          ctx.lineTo(w, h * frac);
          ctx.stroke();
        }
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

        // Skin tone line
        ctx.strokeStyle = 'rgba(245, 180, 120, 0.25)';
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx - r * 0.45, cy - r * 0.72);
        ctx.stroke();

        // Color target labels
        ctx.font = '8px monospace';
        ctx.fillStyle = 'rgba(255,255,255,0.38)';
        const targets: [string, number, number][] = [
          ['R', -0.25, -0.82],
          ['G', -0.68, 0.42],
          ['B', 0.72, 0.36],
        ];
        for (const [lbl, dx, dy] of targets) {
          ctx.fillText(lbl, cx + dx * r - 3, cy + dy * r + 3);
        }

        ctx.fillStyle = 'rgba(235, 242, 255, 0.62)';
        const pts = scopes.vectorPoints;
        for (let i = 0; i < pts.length; i += 2) {
          const px = cx + pts[i] * r * 0.92;
          const py = cy + pts[i + 1] * r * 0.92;
          ctx.fillRect(px, py, 1.5, 1.5);
        }
      }
    }
  }, [scopes]);

  return (
    <aside
      style={{
        width: 276,
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 12,
      }}
    >
      {/* Smoked Crystal Scopes */}
      <div className="glass-panel" style={{ padding: 12, display: 'flex', flexDirection: 'column', gap: 10 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 11.5, fontWeight: 650, letterSpacing: '0.01em' }}>光学示波器</span>
          <span style={{ fontSize: 10, fontFamily: 'var(--font-mono)', color: 'var(--text-muted)' }}>
            RGB PARADE · VEC
          </span>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <canvas
            ref={paradeRef}
            width={150}
            height={92}
            style={{
              flex: 1,
              height: 92,
              borderRadius: 12,
              border: '1px solid rgba(255,255,255,0.2)',
              display: 'block',
            }}
          />
          <canvas
            ref={vectorRef}
            width={92}
            height={92}
            style={{
              width: 92,
              height: 92,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.2)',
              display: 'block',
            }}
          />
        </div>
      </div>

      {/* Movable & Creatable Layer Stack */}
      <div
        className="glass-panel"
        style={{
          flex: 1,
          minHeight: 0,
          padding: 12,
          display: 'flex',
          flexDirection: 'column',
          gap: 9,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Layers size={13} color="#df1b2f" />
            <span style={{ fontSize: 12, fontWeight: 650 }}>调色图层栈</span>
            <span
              className="tabular-nums"
              style={{
                fontSize: 10,
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-muted)',
              }}
            >
              ({nodes.length}/8)
            </span>
          </div>

          <div style={{ display: 'flex', gap: 6 }}>
            <GlassButton
              onClick={() => setAddMenuOpen((v) => !v)}
              style={{ padding: '4px 9px', fontSize: 11 }}
              title="新建调色节点层"
            >
              <Plus size={12} />
              <span>新建层</span>
            </GlassButton>
            <GlassButton
              onClick={onOpenNodeGraph}
              style={{ padding: '4px 8px', fontSize: 11 }}
              title="展开自由拖拽节点画布"
            >
              <Maximize2 size={11.5} />
            </GlassButton>
          </div>
        </div>

        {/* Quick Create Node Menu */}
        {addMenuOpen && (
          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 6,
              padding: 8,
              borderRadius: 14,
              background: 'rgba(255,255,255,0.72)',
              border: '1px solid rgba(255,255,255,0.9)',
            }}
          >
            {(
              [
                ['primary', '+ 曝光平衡'],
                ['curve', '+ 电影曲线'],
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
                  padding: '6px 8px',
                  borderRadius: 10,
                  border: '1px solid rgba(148,163,184,0.25)',
                  background: 'rgba(255,255,255,0.85)',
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

        {/* Draggable Reorderable Layer List */}
        <div style={{ flex: 1, minHeight: 0, overflowY: 'auto', paddingRight: 2 }}>
          <Reorder.Group
            axis="y"
            values={nodes}
            onReorder={onReorderNodes}
            style={{ listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 7 }}
          >
            {nodes.map((node, idx) => {
              const selected = node.id === selectedNodeId;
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
                    gap: 8,
                    padding: '9px 10px',
                    borderRadius: 16,
                    background: selected
                      ? 'rgba(255, 255, 255, 0.88)'
                      : 'rgba(255, 255, 255, 0.52)',
                    border: selected
                      ? '1.5px solid rgba(223, 27, 47, 0.55)'
                      : '1px solid rgba(255, 255, 255, 0.86)',
                    boxShadow: selected
                      ? '0 8px 20px -6px rgba(223, 27, 47, 0.22)'
                      : 'var(--shadow-glass-sm)',
                    cursor: 'grab',
                    opacity: node.enabled ? 1 : 0.56,
                  }}
                >
                  <GripVertical size={13} color="#8692a2" style={{ flexShrink: 0 }} />

                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span
                        className="tabular-nums"
                        style={{
                          fontSize: 10,
                          fontFamily: 'var(--font-mono)',
                          color: 'var(--text-muted)',
                        }}
                      >
                        0{idx + 1}
                      </span>
                      <span
                        style={{
                          fontSize: 12,
                          fontWeight: 620,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {node.name}
                      </span>
                    </div>
                    <div style={{ fontSize: 10, color: 'var(--text-muted)' }}>
                      Mix {Math.round(node.params.mix * 100)}%
                      {node.params.maskEnabled ? ' · 遮罩启用' : ''}
                    </div>
                  </div>

                  {nodes.length > 1 && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteNode(node.id);
                      }}
                      title="删除此节点"
                      style={{
                        border: 'none',
                        background: 'transparent',
                        color: 'var(--text-muted)',
                        cursor: 'pointer',
                        padding: 2,
                      }}
                    >
                      <Trash2 size={12} />
                    </button>
                  )}

                  <button
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleNode(node.id);
                    }}
                    title="启用 / 绕过"
                    style={{
                      width: 11,
                      height: 11,
                      borderRadius: '50%',
                      border: 'none',
                      cursor: 'pointer',
                      flexShrink: 0,
                      background: node.enabled ? 'var(--accent-red)' : 'var(--silver-shadow)',
                      boxShadow: node.enabled ? '0 0 8px var(--accent-red-glow)' : 'none',
                    }}
                  />
                </Reorder.Item>
              );
            })}
          </Reorder.Group>
        </div>

        <GlassButton
          onClick={onOpenNodeGraph}
          style={{ width: '100%', padding: '8px 12px', fontSize: 11.5 }}
        >
          <span>展开大画布自由移动与连线 ↗</span>
        </GlassButton>
      </div>
    </aside>
  );
};
