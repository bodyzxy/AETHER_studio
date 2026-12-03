import React, { useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Plus, X, Trash2, Link2, Power } from 'lucide-react';
import type { GradeNode, NodeKind } from '../types/grading';
import { GlassButton } from './GlassButton';

interface NodeGraphModalProps {
  open: boolean;
  nodes: GradeNode[];
  selectedNodeId: string;
  onClose: () => void;
  onSelectNode: (id: string) => void;
  onAddNode: (kind: NodeKind) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onConnectNode: (targetId: string, inputId: string | null) => void;
  onToggleNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
}

export const NodeGraphModal: React.FC<NodeGraphModalProps> = ({
  open,
  nodes,
  selectedNodeId,
  onClose,
  onSelectNode,
  onAddNode,
  onMoveNode,
  onConnectNode,
  onToggleNode,
  onDeleteNode,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOffset, setDragOffset] = useState<{ dx: number; dy: number }>({ dx: 0, dy: 0 });
  const [linkingFromId, setLinkingFromId] = useState<string | null>(null);

  const nodeW = 166;
  const nodeH = 68;

  const getPortCoords = (id: string | null, side: 'in' | 'out') => {
    if (id === null) {
      return { x: 46, y: 210 };
    }
    const found = nodes.find((n) => n.id === id);
    if (!found) return { x: 46, y: 210 };
    return {
      x: side === 'in' ? found.x : found.x + nodeW,
      y: found.y + nodeH / 2,
    };
  };

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
          style={{
            position: 'fixed',
            inset: 0,
            zIndex: 60,
            background: 'rgba(226, 232, 240, 0.45)',
            backdropFilter: 'blur(12px)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.95, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 10 }}
            transition={{ type: 'spring', stiffness: 380, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
            className="glass-panel"
            style={{
              width: '82vw',
              height: '74vh',
              padding: 18,
              display: 'flex',
              flexDirection: 'column',
              gap: 14,
              background: 'rgba(249, 251, 254, 0.86)',
            }}
          >
            {/* Header & Node Creation Bar */}
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                <span style={{ fontSize: 14, fontWeight: 700 }}>自由调色节点工作台</span>
                <span style={{ fontSize: 11.5, color: 'var(--text-secondary)' }}>
                  拖动节点卡片可自由排版 · 点击端口 <strong style={{ color: 'var(--accent-red)' }}>●</strong> 可重新连线
                </span>
              </div>

              <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
                {(
                  [
                    ['primary', '曝光平衡'],
                    ['balance', '色彩平衡'],
                    ['curve', '电影曲线'],
                    ['lut', '胶片 LUT'],
                    ['window', '局部遮罩'],
                  ] as [NodeKind, string][]
                ).map(([kind, label]) => (
                  <GlassButton
                    key={kind}
                    onClick={() => onAddNode(kind)}
                    style={{ padding: '6px 11px', fontSize: 11.5 }}
                  >
                    <Plus size={12} />
                    <span>{label}</span>
                  </GlassButton>
                ))}

                <GlassButton onClick={onClose} style={{ padding: '6px 10px' }}>
                  <X size={14} />
                </GlassButton>
              </div>
            </div>

            {/* Interactive Dot-Grid Freeform Canvas */}
            <div
              ref={canvasRef}
              onPointerMove={(e) => {
                if (!draggingId || !canvasRef.current) return;
                const rect = canvasRef.current.getBoundingClientRect();
                const nx = Math.max(96, Math.min(rect.width - nodeW - 18, e.clientX - rect.left - dragOffset.dx));
                const ny = Math.max(16, Math.min(rect.height - nodeH - 16, e.clientY - rect.top - dragOffset.dy));
                onMoveNode(draggingId, nx, ny);
              }}
              onPointerUp={() => setDraggingId(null)}
              onClick={() => setLinkingFromId(null)}
              style={{
                position: 'relative',
                flex: 1,
                borderRadius: 20,
                overflow: 'hidden',
                backgroundColor: 'rgba(235, 240, 246, 0.72)',
                backgroundImage: 'radial-gradient(rgba(100, 116, 139, 0.25) 1px, transparent 1px)',
                backgroundSize: '20px 20px',
                border: '1px solid rgba(255, 255, 255, 0.9)',
                boxShadow: 'inset 0 2px 10px rgba(15, 23, 42, 0.05)',
              }}
            >
              {/* SVG Bezier Wires */}
              <svg
                style={{
                  position: 'absolute',
                  inset: 0,
                  width: '100%',
                  height: '100%',
                  pointerEvents: 'none',
                }}
              >
                {nodes.map((node) => {
                  const p1 = getPortCoords(node.inputId, 'out');
                  const p2 = getPortCoords(node.id, 'in');
                  const cx = (p1.x + p2.x) / 2;
                  const path = `M ${p1.x} ${p1.y} C ${cx} ${p1.y}, ${cx} ${p2.y}, ${p2.x} ${p2.y}`;
                  return (
                    <path
                      key={`wire-${node.id}`}
                      d={path}
                      fill="none"
                      stroke={node.enabled ? '#df1b2f' : '#9aa6b5'}
                      strokeWidth={node.enabled ? 2.2 : 1.5}
                      strokeDasharray={node.enabled ? undefined : '5 4'}
                      opacity={0.75}
                    />
                  );
                })}
              </svg>

              {/* Fixed Source Input Pill */}
              <div
                onClick={(e) => {
                  e.stopPropagation();
                  if (linkingFromId) setLinkingFromId(null);
                }}
                style={{
                  position: 'absolute',
                  left: 14,
                  top: 188,
                  width: 66,
                  height: 44,
                  borderRadius: 999,
                  background: 'rgba(255,255,255,0.9)',
                  border: '1px solid rgba(148,163,184,0.35)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 11,
                  fontWeight: 700,
                  boxShadow: 'var(--shadow-glass-sm)',
                }}
              >
                原片源
              </div>

              {/* Draggable Nodes */}
              {nodes.map((node) => {
                const selected = node.id === selectedNodeId;
                return (
                  <div
                    key={node.id}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      if (!canvasRef.current) return;
                      const rect = canvasRef.current.getBoundingClientRect();
                      setDraggingId(node.id);
                      setDragOffset({
                        dx: e.clientX - rect.left - node.x,
                        dy: e.clientY - rect.top - node.y,
                      });
                      onSelectNode(node.id);
                    }}
                    style={{
                      position: 'absolute',
                      left: node.x,
                      top: node.y,
                      width: nodeW,
                      height: nodeH,
                      borderRadius: 18,
                      padding: '10px 12px',
                      background: selected ? 'rgba(255,255,255,0.95)' : 'rgba(255,255,255,0.78)',
                      border: selected
                        ? '2px solid var(--accent-red)'
                        : '1px solid rgba(255,255,255,0.95)',
                      boxShadow: selected
                        ? '0 14px 30px -8px rgba(223,27,47,0.28)'
                        : '0 8px 20px -6px rgba(15,23,42,0.12)',
                      cursor: 'grab',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                      opacity: node.enabled ? 1 : 0.6,
                    }}
                  >
                    {/* Input Port */}
                    <button
                      title={linkingFromId ? '点击将连线接入此节点' : '点击改为直连原片源'}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (linkingFromId && linkingFromId !== node.id) {
                          onConnectNode(node.id, linkingFromId);
                          setLinkingFromId(null);
                        } else {
                          onConnectNode(node.id, null);
                        }
                      }}
                      style={{
                        position: 'absolute',
                        left: -7,
                        top: nodeH / 2 - 7,
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        border: '2px solid #fff',
                        background: linkingFromId ? '#df1b2f' : '#9aa6b5',
                        cursor: 'pointer',
                        boxShadow: '0 2px 6px rgba(0,0,0,0.2)',
                      }}
                    />

                    {/* Output Port */}
                    <button
                      title="点击从此节点拉出连线"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        setLinkingFromId(linkingFromId === node.id ? null : node.id);
                      }}
                      style={{
                        position: 'absolute',
                        right: -7,
                        top: nodeH / 2 - 7,
                        width: 14,
                        height: 14,
                        borderRadius: '50%',
                        border: '2px solid #fff',
                        background: linkingFromId === node.id ? '#ff263d' : '#df1b2f',
                        cursor: 'pointer',
                        boxShadow: '0 2px 6px rgba(223,27,47,0.45)',
                      }}
                    />

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <span style={{ fontSize: 12, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {node.name}
                      </span>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <button
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleNode(node.id);
                          }}
                          title="启用/绕过"
                          style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: node.enabled ? '#df1b2f' : '#8692a2' }}
                        >
                          <Power size={12} />
                        </button>
                        {nodes.length > 1 && (
                          <button
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onDeleteNode(node.id);
                            }}
                            title="删除节点"
                            style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#8692a2' }}
                          >
                            <Trash2 size={12} />
                          </button>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 10, color: 'var(--text-muted)' }}>
                      <span>Mix {Math.round(node.params.mix * 100)}%</span>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: 3 }}>
                        <Link2 size={10} />
                        {node.inputId ? '串联' : '源直连'}
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
