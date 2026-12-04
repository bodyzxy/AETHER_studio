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
  onInsertAfterNode: (afterId: string, kind: NodeKind, worldX: number, worldY: number) => void;
  onMoveNode: (id: string, x: number, y: number) => void;
  onAddWire: (fromId: string, toId: string) => void;
  onRemoveWire: (fromId: string, toId: string) => void;
  onToggleNode: (id: string) => void;
  onDeleteNode: (id: string) => void;
}

const NODE_W = 168;
const NODE_H = 66;
const ENDPOINT_W = 94;
const ENDPOINT_H = 48;

const NODE_PICKER_ITEMS: { kind: NodeKind; label: string; desc: string }[] = [
  { kind: 'primary', label: '曝光平衡', desc: '曝光 / 反差 / 高光阴影' },
  { kind: 'balance', label: '色彩平衡', desc: '色温 / 色调 / 色轮' },
  { kind: 'curve', label: '电影曲线', desc: '5 点样条曲线' },
  { kind: 'hsl', label: 'HSL 二级', desc: '8 色区色相 / 饱和 / 明度' },
  { kind: 'lut', label: '胶片 LUT', desc: '胶片色彩映射' },
  { kind: 'window', label: '局部遮罩', desc: 'Power Window 选区' },
];

export const NodeGraphDock: React.FC<NodeGraphDockProps> = ({
  nodes,
  outputInputIds,
  selectedNodeId,
  onClose,
  onSelectNode,
  onInsertAfterNode,
  onMoveNode,
  onAddWire,
  onRemoveWire,
  onToggleNode,
  onDeleteNode,
}) => {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [pan, setPan] = useState<{ x: number; y: number }>({ x: 24, y: 18 });
  const [zoom, setZoom] = useState<number>(0.95);

  // Movable Start (原片输入) & End (成片输出) positions!
  const [sourcePos, setSourcePos] = useState<{ x: number; y: number }>({ x: 36, y: 120 });
  const [outputPos, setOutputPos] = useState<{ x: number; y: number }>({ x: 760, y: 120 });

  const [isPanning, setIsPanning] = useState<boolean>(false);
  const panStartRef = useRef<{ mx: number; my: number; px: number; py: number }>({
    mx: 0,
    my: 0,
    px: 0,
    py: 0,
  });

  // Node dragging (supports regular nodes + SOURCE_PORT_ID + OUTPUT_PORT_ID)
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const dragRef = useRef<{ startMx: number; startMy: number; origX: number; origY: number }>({
    startMx: 0,
    startMy: 0,
    origX: 0,
    origY: 0,
  });

  // Dify-style Drag-to-Connect Wiring
  const [wireDragFromId, setWireDragFromId] = useState<string | null>(null);
  const [hoveredTargetId, setHoveredTargetId] = useState<string | null>(null);
  const [mouseWorld, setMouseWorld] = useState<{ x: number; y: number }>({ x: 0, y: 0 });

  // '+' Quick Add Popover on a node's right edge
  const [addPopoverForId, setAddPopoverForId] = useState<string | null>(null);
  const [dockHeight, setDockHeight] = useState<number>(235);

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
    if (id === SOURCE_PORT_ID) return { x: sourcePos.x + ENDPOINT_W, y: sourcePos.y + ENDPOINT_H / 2 };
    const n = nodes.find((item) => item.id === id);
    if (!n) return { x: 0, y: 0 };
    return { x: n.x + NODE_W, y: n.y + NODE_H / 2 };
  };

  const getInPort = (id: string) => {
    if (id === OUTPUT_PORT_ID) return { x: outputPos.x, y: outputPos.y + ENDPOINT_H / 2 };
    const n = nodes.find((item) => item.id === id);
    if (!n) return { x: 0, y: 0 };
    return { x: n.x, y: n.y + NODE_H / 2 };
  };

  // Hit-test target node when releasing a dragged Dify wire
  const findTargetAtWorld = (wx: number, wy: number, fromId: string): string | null => {
    if (
      fromId !== OUTPUT_PORT_ID &&
      wx >= outputPos.x - 16 &&
      wx <= outputPos.x + ENDPOINT_W + 8 &&
      wy >= outputPos.y - 10 &&
      wy <= outputPos.y + ENDPOINT_H + 10
    ) {
      return OUTPUT_PORT_ID;
    }
    for (const n of nodes) {
      if (n.id === fromId) continue;
      if (wx >= n.x - 16 && wx <= n.x + NODE_W + 8 && wy >= n.y - 10 && wy <= n.y + NODE_H + 10) {
        return n.id;
      }
    }
    return null;
  };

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
        width: '100%',
        flexShrink: 0,
        height: dockHeight,
        minHeight: 190,
        maxHeight: 440,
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
          <span style={{ fontSize: 12.5, fontWeight: 700 }}>无限节点工作台</span>
          <span style={{ fontSize: 11, color: 'var(--text-secondary)' }}>
            按住节点右侧 <strong>●</strong> 直接拉线到目标节点松手即连 · 点 <strong>+</strong> 在后面添加节点 · 所有节点含起止点均可自由拖动
          </span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <GlassButton onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.12).toFixed(2))))} style={{ padding: '4px 7px' }} title="缩小">
            <ZoomOut size={12} />
          </GlassButton>
          <span className="tabular-nums" style={{ fontSize: 10.5, fontFamily: 'var(--font-mono)', minWidth: 38, textAlign: 'center' }}>
            {Math.round(zoom * 100)}%
          </span>
          <GlassButton onClick={() => setZoom((z) => Math.min(1.8, Number((z + 0.12).toFixed(2))))} style={{ padding: '4px 7px' }} title="放大">
            <ZoomIn size={12} />
          </GlassButton>
          <GlassButton
            onClick={() => {
              setPan({ x: 24, y: 18 });
              setZoom(0.95);
              setSourcePos({ x: 36, y: 120 });
              setOutputPos({ x: 760, y: 120 });
            }}
            style={{ padding: '4px 8px', fontSize: 11 }}
            title="重置画布视角"
          >
            <LocateFixed size={12} />
          </GlassButton>
          <GlassButton onClick={onClose} style={{ padding: '4px 8px' }} title="收起节点工作台">
            <X size={12.5} />
          </GlassButton>
        </div>
      </div>

      {/* Infinite Pan & Zoom Canvas */}
      <div
        ref={canvasRef}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 0.08 : -0.08;
          setZoom((z) => Math.max(0.45, Math.min(1.8, Number((z + delta).toFixed(2)))));
        }}
        onPointerDown={(e) => {
          if (e.button !== 0 && e.button !== 1) return;
          setAddPopoverForId(null);
          setIsPanning(true);
          panStartRef.current = { mx: e.clientX, my: e.clientY, px: pan.x, py: pan.y };
        }}
        onPointerMove={(e) => {
          const w = screenToWorld(e.clientX, e.clientY);
          setMouseWorld(w);

          if (wireDragFromId) {
            setHoveredTargetId(findTargetAtWorld(w.x, w.y, wireDragFromId));
            return;
          }

          if (isPanning) {
            setPan({
              x: panStartRef.current.px + (e.clientX - panStartRef.current.mx),
              y: panStartRef.current.py + (e.clientY - panStartRef.current.my),
            });
          } else if (draggingId) {
            const dx = (e.clientX - dragRef.current.startMx) / zoom;
            const dy = (e.clientY - dragRef.current.startMy) / zoom;
            const nx = dragRef.current.origX + dx;
            const ny = dragRef.current.origY + dy;
            if (draggingId === SOURCE_PORT_ID) setSourcePos({ x: nx, y: ny });
            else if (draggingId === OUTPUT_PORT_ID) setOutputPos({ x: nx, y: ny });
            else onMoveNode(draggingId, nx, ny);
          }
        }}
        onPointerUp={(e) => {
          if (wireDragFromId) {
            const w = screenToWorld(e.clientX, e.clientY);
            const target = findTargetAtWorld(w.x, w.y, wireDragFromId);
            if (target) {
              onAddWire(wireDragFromId, target);
            }
            // Automatically clear drag-wiring state on mouse release!
            setWireDragFromId(null);
            setHoveredTargetId(null);
          }
          setIsPanning(false);
          setDraggingId(null);
        }}
        onPointerLeave={() => {
          setIsPanning(false);
          setDraggingId(null);
          setWireDragFromId(null);
          setHoveredTargetId(null);
        }}
        style={{
          position: 'relative',
          flex: 1,
          borderRadius: 14,
          overflow: 'hidden',
          cursor: wireDragFromId ? 'crosshair' : isPanning ? 'grabbing' : 'grab',
          backgroundColor: 'rgba(235, 240, 246, 0.72)',
          backgroundImage: 'radial-gradient(rgba(100, 116, 139, 0.28) 1px, transparent 1px)',
          backgroundSize: `${20 * zoom}px ${20 * zoom}px`,
          backgroundPosition: `${pan.x}px ${pan.y}px`,
          border: '1px solid rgba(255, 255, 255, 0.92)',
          boxShadow: 'inset 0 2px 10px rgba(15, 23, 42, 0.05)',
        }}
      >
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
          {/* SVG Wires */}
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
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        onRemoveWire(edge.from, edge.to);
                      }}
                    >
                      <circle cx={midX} cy={midY} r={8} fill="rgba(255,255,255,0.92)" stroke="rgba(148,163,184,0.45)" />
                      <text x={midX} y={midY + 3.5} textAnchor="middle" fontSize="10" fontWeight="700" fill="#64748b">
                        ×
                      </text>
                    </g>
                  </g>
                );
              })}

              {/* Dify-style Live Dragging Bezier Wire */}
              {wireDragFromId && (
                (() => {
                  const p1 = getOutPort(wireDragFromId);
                  const dx = Math.max(40, Math.abs(mouseWorld.x - p1.x) * 0.5);
                  return (
                    <path
                      d={`M ${p1.x} ${p1.y} C ${p1.x + dx} ${p1.y}, ${mouseWorld.x - dx} ${mouseWorld.y}, ${mouseWorld.x} ${mouseWorld.y}`}
                      fill="none"
                      stroke="#df1b2f"
                      strokeWidth={2.4}
                      strokeDasharray="5 4"
                    />
                  );
                })()
              )}
            </g>
          </svg>

          {/* Draggable Source Input Node */}
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingId(SOURCE_PORT_ID);
              dragRef.current = { startMx: e.clientX, startMy: e.clientY, origX: sourcePos.x, origY: sourcePos.y };
            }}
            style={{
              position: 'absolute',
              left: sourcePos.x,
              top: sourcePos.y,
              width: ENDPOINT_W,
              height: ENDPOINT_H,
              borderRadius: 999,
              background: 'rgba(255,255,255,0.94)',
              border: '1.5px solid rgba(148,163,184,0.45)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11.5,
              fontWeight: 700,
              boxShadow: 'var(--shadow-glass-sm)',
              cursor: 'grab',
            }}
          >
            原片输入
            {/* Output drag port */}
            <button
              title="按住拖向任意节点输入端"
              onPointerDown={(e) => {
                e.stopPropagation();
                setWireDragFromId(SOURCE_PORT_ID);
              }}
              style={{
                position: 'absolute',
                right: -6,
                top: ENDPOINT_H / 2 - 6,
                width: 12,
                height: 12,
                borderRadius: '50%',
                border: '2px solid #fff',
                background: '#df1b2f',
                cursor: 'crosshair',
              }}
            />
            {/* '+' quick insert node button */}
            <button
              title="在原片输入后添加节点"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation();
                setAddPopoverForId(addPopoverForId === SOURCE_PORT_ID ? null : SOURCE_PORT_ID);
              }}
              style={{
                position: 'absolute',
                right: -24,
                top: ENDPOINT_H / 2 - 8,
                width: 16,
                height: 16,
                borderRadius: '50%',
                border: '1px solid rgba(223,27,47,0.45)',
                background: '#ffffff',
                color: '#df1b2f',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                cursor: 'pointer',
                boxShadow: '0 2px 6px rgba(15,23,42,0.12)',
              }}
            >
              <Plus size={10} />
            </button>

            {addPopoverForId === SOURCE_PORT_ID && (
              <div
                onPointerDown={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: ENDPOINT_W + 26,
                  top: -12,
                  width: 170,
                  padding: 6,
                  borderRadius: 12,
                  background: 'rgba(255,255,255,0.96)',
                  border: '1px solid rgba(148,163,184,0.35)',
                  boxShadow: '0 14px 30px rgba(15,23,42,0.18)',
                  zIndex: 40,
                  display: 'flex',
                  flexDirection: 'column',
                  gap: 3,
                }}
              >
                {NODE_PICKER_ITEMS.map((item) => (
                  <button
                    key={item.kind}
                    onClick={() => {
                      onInsertAfterNode(SOURCE_PORT_ID, item.kind, sourcePos.x + 150, sourcePos.y - 9);
                      setAddPopoverForId(null);
                    }}
                    style={{
                      padding: '5px 8px',
                      borderRadius: 8,
                      border: 'none',
                      background: 'transparent',
                      textAlign: 'left',
                      cursor: 'pointer',
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontSize: 11.5,
                      fontWeight: 600,
                      color: '#14181f',
                    }}
                  >
                    <span>+ {item.label}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Draggable Final Output Sink Node */}
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingId(OUTPUT_PORT_ID);
              dragRef.current = { startMx: e.clientX, startMy: e.clientY, origX: outputPos.x, origY: outputPos.y };
            }}
            style={{
              position: 'absolute',
              left: outputPos.x,
              top: outputPos.y,
              width: ENDPOINT_W,
              height: ENDPOINT_H,
              borderRadius: 999,
              background: 'linear-gradient(135deg, #1b2029, #11151c)',
              color: '#ffffff',
              border:
                hoveredTargetId === OUTPUT_PORT_ID
                  ? '2px solid #ff263d'
                  : '1.5px solid rgba(255,255,255,0.3)',
              boxShadow:
                hoveredTargetId === OUTPUT_PORT_ID
                  ? '0 0 0 4px rgba(223,27,47,0.28)'
                  : '0 10px 24px rgba(15,23,42,0.22)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'grab',
            }}
          >
            <div
              style={{
                position: 'absolute',
                left: -6,
                top: ENDPOINT_H / 2 - 6,
                width: 12,
                height: 12,
                borderRadius: '50%',
                border: '2px solid #fff',
                background: hoveredTargetId === OUTPUT_PORT_ID ? '#ff263d' : '#df1b2f',
              }}
            />
            成片输出
          </div>

          {/* Grading Nodes */}
          {nodes.map((node) => {
            const selected = node.id === selectedNodeId;
            const onActivePath = plan.activePathIds.has(node.id);
            const isHoveredTarget = hoveredTargetId === node.id;

            return (
              <div
                key={node.id}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDraggingId(node.id);
                  dragRef.current = { startMx: e.clientX, startMy: e.clientY, origX: node.x, origY: node.y };
                  onSelectNode(node.id);
                }}
                onClick={(e) => e.stopPropagation()}
                style={{
                  position: 'absolute',
                  left: node.x,
                  top: node.y,
                  width: NODE_W,
                  height: NODE_H,
                  borderRadius: 14,
                  padding: '9px 12px',
                  background: selected ? 'rgba(255,255,255,0.96)' : 'rgba(255,255,255,0.84)',
                  border: isHoveredTarget
                    ? '2px solid #ff263d'
                    : selected
                      ? '2px solid var(--accent-red)'
                      : onActivePath
                        ? '1.5px solid rgba(223,27,47,0.32)'
                        : '1.5px dashed rgba(148,163,184,0.55)',
                  boxShadow: isHoveredTarget
                    ? '0 0 0 4px rgba(223,27,47,0.22)'
                    : selected
                      ? '0 12px 26px -8px rgba(223,27,47,0.28)'
                      : '0 6px 16px -4px rgba(15,23,42,0.12)',
                  cursor: 'grab',
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  opacity: node.enabled ? 1 : 0.6,
                }}
              >
                {/* Input Port */}
                <div
                  style={{
                    position: 'absolute',
                    left: -6,
                    top: NODE_H / 2 - 6,
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    border: '2px solid #fff',
                    background: isHoveredTarget ? '#ff263d' : '#94a3b8',
                  }}
                />

                {/* Output Drag Port (Hold & drag to target node!) */}
                <button
                  title="按住拖向下一个节点或成片输出"
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setWireDragFromId(node.id);
                  }}
                  style={{
                    position: 'absolute',
                    right: -6,
                    top: NODE_H / 2 - 6,
                    width: 12,
                    height: 12,
                    borderRadius: '50%',
                    border: '2px solid #fff',
                    background: wireDragFromId === node.id ? '#ff263d' : '#df1b2f',
                    cursor: 'crosshair',
                    boxShadow: '0 2px 6px rgba(223,27,47,0.4)',
                  }}
                />

                {/* Dify-style '+' Quick Insert Downstream Node Button */}
                <button
                  title="在此节点后新建节点"
                  onPointerDown={(e) => e.stopPropagation()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setAddPopoverForId(addPopoverForId === node.id ? null : node.id);
                  }}
                  style={{
                    position: 'absolute',
                    right: -24,
                    top: NODE_H / 2 - 8,
                    width: 16,
                    height: 16,
                    borderRadius: '50%',
                    border: '1px solid rgba(223,27,47,0.45)',
                    background: '#ffffff',
                    color: '#df1b2f',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'pointer',
                    boxShadow: '0 2px 6px rgba(15,23,42,0.12)',
                  }}
                >
                  <Plus size={10} />
                </button>

                {addPopoverForId === node.id && (
                  <div
                    onPointerDown={(e) => e.stopPropagation()}
                    style={{
                      position: 'absolute',
                      left: NODE_W + 26,
                      top: -12,
                      width: 175,
                      padding: 6,
                      borderRadius: 12,
                      background: 'rgba(255,255,255,0.97)',
                      border: '1px solid rgba(148,163,184,0.35)',
                      boxShadow: '0 14px 30px rgba(15,23,42,0.18)',
                      zIndex: 40,
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 3,
                    }}
                  >
                    {NODE_PICKER_ITEMS.map((item) => (
                      <button
                        key={item.kind}
                        onClick={() => {
                          onInsertAfterNode(node.id, item.kind, node.x + 225, node.y);
                          setAddPopoverForId(null);
                        }}
                        style={{
                          padding: '6px 8px',
                          borderRadius: 8,
                          border: 'none',
                          background: 'transparent',
                          textAlign: 'left',
                          cursor: 'pointer',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 1,
                        }}
                      >
                        <span style={{ fontSize: 11.5, fontWeight: 650, color: '#14181f' }}>+ {item.label}</span>
                        <span style={{ fontSize: 9.5, color: '#64748b' }}>{item.desc}</span>
                      </button>
                    ))}
                  </div>
                )}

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
