import React, { useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Plus, Trash2, Power, LocateFixed, ZoomIn, ZoomOut, X, Unlink } from 'lucide-react';
import {
  OUTPUT_PORT_ID,
  SOURCE_PORT_ID,
  compileDagPlan,
  type GradeNode,
  type NodeKind,
} from '../types/grading';
import { GlassButton } from './GlassButton';

interface NodeGraphDockProps {
  nodes: GradeNode[];
  outputInputIds: string[];
  selectedNodeId: string;
  onClose: () => void;
  onSelectNode: (id: string) => void;
  onAddNode: (kind: NodeKind, worldX?: number, worldY?: number) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onAddWire: (fromId: string, toId: string) => void;
  onRemoveWire: (fromId: string, toId: string) => void;
  onToggleNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
}

const NODE_W = 168;
const NODE_H = 66;
const SOURCE_POS = { x: 40, y: 120 };
const OUTPUT_POS = { x: 980, y: 120 };

export const NodeGraphDock: React.FC<NodeGraphDockProps> = ({
  nodes,
  outputInputIds,
  selectedNodeId,
  onClose,
  onSelectNode,
  onAddNode,
  onMoveNode,
  onAddWire,
  onRemoveWire,
  onToggleNode,
  onDeleteNode,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 18 });
  const [zoom, setZoom] = useState<number>(0.95);
  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number }>({
    mx: 0,
    my: 0,
    px: 0,
    py: 0,
  });

  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const nodeDragRef = useRef<{ startMx: number; startMy: number; origX: number; origY: number }>({
    startMx: 0,
    startMy: 0,
    origX: 0,
    origY: 0,
  });

  const [linkingFromId, setLinkingFromId] = useState<string | null>(null);
  const [mouseWorld, setMouseWorld] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [dockHeight, setDockHeight] = useState<number>(270);

  const plan = useMemo(() => compileDagPlan(nodes, outputInputIds), [nodes, outputInputIds]);

  const screenToWorld = (clientX: number, clientY: number) => {
    const rect = canvasRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return {
      x: (clientX - rect.left - pan.x) / zoom,
      y: (clientY - rect.top - pan.y) / zoom,
    };
  };

  const getOutPort = (id: string) => {
    if (id === SOURCE_PORT_ID) return { x: SOURCE_POS.x + 88, y: SOURCE_POS.y + 24 };
    const n = nodes.find((item) => item.id === id);
    if (!n) return { x: 0, y: 0 };
    return { x: n.x + NODE_W, y: n.y + NODE_H / 2 };
  };

  const getInPort = (id: string) => {
    if (id === OUTPUT_PORT_ID) return { x: OUTPUT_POS.x, y: OUTPUT_POS.y + 24 };
    const n = nodes.find((item) => item.id === id);
    if (!n) return { x: 0, y: 0 };
    return { x: n.x, y: n.y + NODE_H / 2 };
  };

  // Build all visual edges
  const edges: { from: string; to: string; active: boolean }[] = [];
  for (const n of nodes) {
    for (const up of n.inputIds) {
      const active =
        plan.activePathIds.has(n.id) &&
        (up === SOURCE_PORT_ID || plan.activePathIds.has(up));
      edges.push({ from: up, to: n.id, active });
    }
  }
  for (const outUp of outputInputIds) {
    const active = outUp === SOURCE_PORT_ID || plan.activePathIds.has(outUp);
    edges.push({ from: outUp, to: OUTPUT_PORT_ID, active });
  }

  return (
    <motion.section
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 14 }}
      transition={{ type: 'spring', stiffness: 380, damping: 32 }}
      className="glass-panel"
      style={{
        height: dockHeight,
        minHeight: 200,
        maxHeight: 460,
        padding: '10px 14px 12px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        position: 'relative',
      }}
    >
      {/* Top Resize Drag Handle */}
      <div
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          const startY = e.clientY;
          const startH = dockHeight;
          const onMove = (ev: PointerEvent) => {
            setDockHeight(Math.max(200, Math.min(460, startH + (startY - ev.clientY))));
          };
          const onUp = () => {
            window.removeEventListener('pointermove', onMove);
            window.removeEventListener('pointerup', onUp);
          };
          window.addEventListener('pointermove', onMove);
          window.addEventListener('pointerup', onUp);
        }}
        title="上下拖拽调整节点工作台高度"
        style={{
          position: 'absolute',
          top: -4,
          left: '50%',
          transform: 'translateX(-50%)',
          width: 72,
          height: 8,
          borderRadius: 999,
          background: 'rgba(134, 146, 162, 0.4)',
          cursor: 'ns-resize',
        }}
      />

      {/* Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>无限节点工作台（实时映射上方画面）</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            {linkingFromId
              ? '连线模式：可连续点击多个目标左端口进行分支连接（点空白处结束）'
              : '拖拽空白区无限平移 · 滚轮缩放 · 点击线中 × 断开连接'}
          </span>
          {linkingFromId && (
            <GlassButton
              active
              onClick={() => setLinkingFromId(null)}
              style={{ padding: '3px 9px', fontSize: 11 }}
            >
              结束连线
            </GlassButton>
          )}
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {(
            [
              ['primary', '+ 曝光'],
              ['balance', '+ 色轮'],
              ['curve', '+ 曲线'],
              ['lut', '+ LUT'],
              ['window', '+ 遮罩'],
            ] as [NodeKind, string][]
          ).map(([kind, label]) => (
            <GlassButton
              key={kind}
              onClick={() => {
                const centerWorldX = (-pan.x + 360) / zoom;
                const centerWorldY = (-pan.y + 110) / zoom;
                onAddNode(kind, Math.round(centerWorldX), Math.round(centerWorldY));
              }}
              style={{ padding: '4px 9px', fontSize: 11 }}
            >
              <Plus size={11} />
              <span>{label}</span>
            </GlassButton>
          ))}

          <span style={{ width: 1, height: 16, background: 'rgba(134,146,162,0.25)' }} />

          <GlassButton onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.12).toFixed(2))))} style={{ padding: '4px 7px' }} title="缩小">
            <ZoomOut size={12} />
          </GlassButton>
          <span className="tabular-nums" style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', minWidth: 38, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <GlassButton onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.12).toFixed(2))))} style={{ padding: '4px 7px' }} title="放大">
            <ZoomIn size={12} />
          </GlassButton>
          <GlassButton onClick={() => { setPan({ x: 24, y: 18 }); setZoom(0.95); }} style={{ padding: '4px 8px', fontSize: 11 }} title="重置画布视角">
            <LocateFixed size={12} />
          </GlassButton>
          <GlassButton onClick={onClose} style={{ padding: '4px 8px' }} title="收起节点工作台">
            <X size={12.5} />
          </GlassButton>
        </div>
      </div>

      {/* Infinite Pan & Zoom Dot-Grid Canvas */}
      <div
        ref={canvasRef}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom((z) => Math.max(0.45, Math.min(1.8, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.button !== 1) return;
          setIsPanning(true);
          panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
        }}
        onPointerMove={(e) => {
          setMouseWorld(screenToWorld(e.clientX, e.clientY));
          if (isPanning) {
            setPan({
              x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
              y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
            });
          } else if (draggingNodeId) {
            const dx = (e.clientX - nodeDragRef.current.startMx) / zoom;
            const dy = (e.clientY - nodeDragRef.current.startMy) / zoom;
            onMoveNode(
              draggingNodeId,
              nodeDragRef.current.origX + dx,
              nodeDragRef.current.origY + dy,
            );
          }
        }}
        onPointerUp={() => {
          setIsPanning(false);
          setDraggingNodeId(null);
        }}
        onPointerLeave={() => {
          setIsPanning(false);
          setDraggingNodeId(null);
        }}
        onClick={() => {
          if (linkingFromId) setLinkingFromId(null);
        }}
        style={{
          position: 'relative',
          flex: 1,
          borderRadius: 16,
          overflow: 'hidden',
          cursor: isPanning ? 'grabbing' : linkingFromId ? 'crosshair' : 'grab',
          backgroundColor: 'rgba(235, 240, 246, 0.72)',
          backgroundImage: 'radial-gradient(rgba(100, 116, 139, 0.28) 1px, transparent 1px)',
          backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          border: '1px solid rgba(255, 255, 255, 0.92)',
          boxShadow: 'inset 0 2px 10px rgba(15, 23, 42, 0.05)',
        }}
      >
        {/* World Transform Layer */}
        <div
          style={{
            position: 'absolute',
            left: 0,
            top: 0,
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
            transformOrigin: '0 0',
            width: 1,
            height: 1,
          }}
        >
          {/* Unbounded SVG Wires */}
          <svg
            style={{
              position: 'absolute',
              left: -5000,
              top: -5000,
              width: 10000,
              height: 10000,
              overflow: 'visible',
              pointerEvents: 'none',
            }}
          >
            <g transform="translate(5000, 5000)">
              {edges.map((edge) => {
                const p1 = getOutPort(edge.from);
                const p2 = getInPort(edge.to);
                const dx = Math.max(45, Math.abs(p2.x - p1.x) * 0.5);
                const d = `M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${p2.x - dx} ${p2.y}, ${p2.x} ${p2.y}`;
                const midX = (p1.x + p2.x) / 2;
                const midY = (p1.y + p2.y) / 2;
                return (
                  <g key={`${edge.from}->${edge.to}`}>
                    <path
                      d={d}
                      fill="none"
                      stroke={edge.active ? '#df1b2f' : '#94a3b8'}
                      strokeWidth={edge.active ? 2.4 : 1.6}
                      strokeDasharray={edge.active ? undefined : '5 4'}
                      opacity={edge.active ? 0.85 : 0.65}
                    />
                    <g
                      style={{ pointerEvents: 'auto', cursor: 'pointer' }}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveWire(edge.from, edge.to);
                      }}
                    >
                      <circle cx={midX} cy={midY} r={8} fill="rgba(255,255,255,0.9)" stroke="rgba(148,163,184,0.45)" />
                      <text x={midX} y={midY + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">
                        ×
                      </text>
                    </g>
                  </g>
                );
              })}

              {/* Live Preview Wire while linking */}
              {linkingFromId && (
                <path
                  d={`M ${getOutPort(linkingFromId).x} ${getOutPort(linkingFromId).y} L ${mouseWorld.x} ${mouseWorld.y}`}
                  fill="none"
                  stroke="#df1b2f"
                  strokeWidth={2}
                  strokeDasharray="4 4"
                />
              )}
            </g>
          </svg>

          {/* Source Input Node */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: SOURCE_POS.x,
              top: SOURCE_POS.y,
              width: 88,
              height: 48,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.92)',
              border: '1.5px solid rgba(148,163,184,0.4)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11.5,
              fontWeight: 700,
              boxShadow: 'var(--shadow-glass-sm)',
            }}
          >
            原片输入
            <button
              title="从原片拉出一条分支连线"
              onClick={(e) => {
                e.stopPropagation();
                setLinkingFromId(linkingFromId === SOURCE_PORT_ID ? null : SOURCE_PORT_ID);
              }}
              style={{
                position: 'absolute',
                right: -7,
                top: 17,
                width: 14,
                height: 14,
                borderRadius: '50%',
                border: '2px solid #fff',
                background: linkingFromId === SOURCE_PORT_ID ? '#ff263d' : '#df1b2f',
                cursor: 'pointer',
              }}
            />
          </div>

          {/* Final Output Sink Node */}
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              left: OUTPUT_POS.x,
              top: OUTPUT_POS.y,
              width: 96,
              height: 48,
              borderRadius: 999,
              background: 'linear-gradient(135deg, #1b2029, #11151c)',
              color: '#ffffff',
              border: '1.5px solid rgba(255,255,255,0.3)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11.5,
              fontWeight: 700,
              boxShadow: '0 10px 24px rgba(15,23,42,0.22)',
            }}
          >
            <button
              title={linkingFromId ? '连接到成片输出' : '成片输出输入端'}
              onClick={(e) => {
                e.stopPropagation();
                if (linkingFromId) {
                  onAddWire(linkingFromId, OUTPUT_PORT_ID);
                }
              }}
              style={{
                position: 'absolute',
                left: -7,
                top: 17,
                width: 14,
                height: 14,
                borderRadius: '50%',
                border: '2px solid #fff',
                background: linkingFromId ? '#ff263d' : '#df1b2f',
                cursor: 'pointer',
              }}
            />
            成片输出
          </div>

          {/* User Grading Nodes */}
          {nodes.map((node) => {
            const selected = node.id === selectedNodeId;
            const onActivePath = plan.activePathIds.has(node.id);
            return (
              <div
                key={node.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingNodeId(node.id);
                  nodeDragRef.current = {
                    startMx: e.clientX,
                    startMy: e.clientY,
                    origX: node.x,
                    origY: node.y,
                  };
                  onSelectNode(node.id);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: NODE_W,
                  height: NODE_H,
                  borderRadius: 16,
                  padding: '9px 12px',
                  background: selected ? 'rgba(255,255,255,0.96)' : 'rgba(255,255,255,0.82)',
                  border: selected
                    ? '2px solid var(--accent-red)'
                    : onActivePath
                      ? '1.5px solid rgba(223,27,47,0.32)'
                      : '1.5px dashed rgba(148,163,184,0.55)',
                  boxShadow: selected
                    ? '0 12px 26px -8px rgba(223,27,47,0.28)'
                    : '0 6px 16px -4px rgba(15,23,42,0.12)',
                  cursor: 'grab',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  opacity: node.enabled ? 1 : 0.6,
                }}
              >
                {/* Input Port (supports multiple incoming branches!) */}
                <button
                  title={linkingFromId ? '点击将连线接入此节点' : '输入端'}
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (linkingFromId && linkingFromId !== node.id) {
                      onAddWire(linkingFromId, node.id);
                    }
                  }}
                  style={{
                    position: 'absolute',
                    left: -7,
                    top: NODE_H / 2 - 7,
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    border: '2px solid #fff',
                    background: linkingFromId && linkingFromId !== node.id ? '#ff263d' : '#94a3b8',
                    cursor: 'pointer',
                  }}
                />

                {/* Output Port (supports 1-to-N fan-out branching!) */}
                <button
                  title="点击此输出口，可连续连接多个目标节点"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setLinkingFromId(linkingFromId === node.id ? null : node.id);
                  }}
                  style={{
                    position: 'absolute',
                    right: -7,
                    top: NODE_H / 2 - 7,
                    width: 14,
                    height: 14,
                    borderRadius: '50%',
                    border: '2px solid #fff',
                    background: linkingFromId === node.id ? '#ff263d' : '#df1b2f',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(223,27,47,0.4)',
                  }}
                />

                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                  <span style={{ fontSize: 11.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                    {node.name}
                  </span>
                  <div style={{ display: 'flex', gap: 4 }}>
                    <button
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleNode(node.id);
                      }}
                      title="启用 / 绕过"
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: node.enabled ? '#df1b2f' : '#8692a2' }}
                    >
                      <Power size={11.5} />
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
                        <Trash2 size={11.5} />
                      </button>
                    )}
                  </div>
                </div>

                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 10, color: onActivePath ? 'var(--text-secondary)' : '#94a3b8' }}>
                  <span>{onActivePath ? `生效中 · ${Math.round(node.params.mix * 100)}%` : '未接入输出'}</span>
                  {node.inputIds.length > 1 && (
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 2, color: '#df1b2f', fontWeight: 600 }}>
                      <Unlink size={9} /> {node.inputIds.length}路合流
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </motion.section>
  );
};
