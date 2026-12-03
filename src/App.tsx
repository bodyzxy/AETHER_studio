import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { TopGlassBar } from './components/TopGlassBar';
import { LeftClipLookRail } from './components/LeftClipLookRail';
import { CinemaViewport } from './components/CinemaViewport';
import { RightTelemetryStack } from './components/RightTelemetryStack';
import { BottomCommandDock } from './components/BottomCommandDock';
import { NodeGraphModal } from './components/NodeGraphModal';
import { SAMPLE_CLIPS } from './data/sampleClips';
import {
  MAX_GPU_NODES,
  createDefaultNodes,
  createNodeTemplate,
  resolveExecutionOrder,
  type ClipItem,
  type GradeNode,
  type GradeSceneState,
  type NodeGradeParams,
  type NodeKind,
  type ToolDockTab,
} from './types/grading';
import type { ActiveBackend, ScopeTelemetry } from './engine/webgpuPipeline';
import { syncGradeToRust } from './engine/tauriBridge';

export const App: React.FC = () => {
  const [clips, setClips] = useState<ClipItem[]>(SAMPLE_CLIPS);
  const [activeClip, setActiveClip] = useState<ClipItem>(SAMPLE_CLIPS[0]);
  const [nodes, setNodes] = useState<GradeNode[]>(createDefaultNodes);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-1');
  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitPosition, setSplitPosition] = useState<number>(0.5);
  const [activeTab, setActiveTab] = useState<ToolDockTab | null>(null);
  const [nodeGraphOpen, setNodeGraphOpen] = useState<boolean>(false);
  const [backend, setBackend] = useState<ActiveBackend>('WebGPU');
  const [scopes, setScopes] = useState<ScopeTelemetry | null>(null);
  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0],
    [nodes, selectedNodeId],
  );

  const scene: GradeSceneState = useMemo(
    () => ({
      nodes,
      selectedNodeId: selectedNode?.id ?? '',
      splitEnabled,
      splitPosition,
      grain: 0,
    }),
    [nodes, selectedNode, splitEnabled, splitPosition],
  );

  useEffect(() => {
    if (selectedNode) {
      void syncGradeToRust(selectedNode.params, splitEnabled, splitPosition, 0);
    }
  }, [selectedNode, splitEnabled, splitPosition]);

  const handleUpdateSelectedNodeParams = useCallback(
    (patch: Partial<NodeGradeParams>) => {
      setNodes((prev) =>
        prev.map((n) =>
          n.id === (selectedNode?.id ?? '')
            ? { ...n, params: { ...n.params, ...patch } }
            : n,
        ),
      );
    },
    [selectedNode?.id],
  );

  const handleSelectClip = (clip: ClipItem) => {
    setActiveClip(clip);
    setMediaEl(null);
    const nextNodes = clip.defaultNodes ? structuredClone(clip.defaultNodes) : createDefaultNodes();
    setNodes(nextNodes);
    setSelectedNodeId(nextNodes[0]?.id ?? '');
  };

  const loadLocalFile = (file: File) => {
    const url = URL.createObjectURL(file);
    const imported: ClipItem = {
      id: `local-${Date.now()}`,
      name: file.name,
      subtitle: 'Local Media',
      codec: file.type.startsWith('video/') ? 'VIDEO STREAM' : 'STILL IMAGE',
      fps: '60 fps',
      duration: '00:00:00:00',
      srcUrl: file.type.startsWith('image/') ? url : undefined,
      palette: ['#1d2126', '#6e7782', '#e4e8ee'],
    };

    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = url;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.onloadeddata = () => {
        void video.play();
        setMediaEl(video);
      };
    } else {
      const img = new Image();
      img.src = url;
      img.onload = () => setMediaEl(img);
    }

    setClips((prev) => [imported, ...prev]);
    setActiveClip(imported);
  };

  const handleAddNode = (kind: NodeKind) => {
    if (nodes.length >= MAX_GPU_NODES) return;
    const prevId = nodes[nodes.length - 1]?.id ?? null;
    const created = createNodeTemplate(kind, nodes.length + 1, prevId);
    setNodes((prev) => [...prev, created]);
    setSelectedNodeId(created.id);
  };

  const handleToggleNode = (id: string) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)));
  };

  const handleDeleteNode = (id: string) => {
    setNodes((prev) => {
      if (prev.length <= 1) return prev;
      const deleted = prev.find((n) => n.id === id);
      const filtered = prev
        .filter((n) => n.id !== id)
        .map((n) => (n.inputId === id ? { ...n, inputId: deleted?.inputId ?? null } : n));
      if (selectedNodeId === id && filtered[0]) {
        setSelectedNodeId(filtered[0].id);
      }
      return filtered;
    });
  };

  const handleReorderNodes = (reordered: GradeNode[]) => {
    // Re-chain sequential inputIds to reflect new layer stack execution order
    const relinked = reordered.map((n, idx) => ({
      ...n,
      inputId: idx === 0 ? null : reordered[idx - 1].id,
    }));
    setNodes(relinked);
  };

  const handleMoveNode = (id: string, x: number, y: number) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, x, y } : n)));
  };

  const handleConnectNode = (targetId: string, inputId: string | null) => {
    setNodes((prev) => prev.map((n) => (n.id === targetId ? { ...n, inputId } : n)));
  };

  const handleExportFrame = () => {
    const canvas = viewportCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${activeClip.name.replace(/\.[^.]+$/, '')}_graded.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleExportCubeLut = () => {
    const size = 17;
    const ordered = resolveExecutionOrder(nodes).filter((n) => n.enabled);
    const lines = [
      '# Generated by AETHER Studio',
      `TITLE "${activeClip.name}"`,
      `LUT_3D_SIZE ${size}`,
      '',
    ];

    const luma = (r: number, g: number, b: number) => r * 0.2126 + g * 0.7152 + b * 0.0722;
    const s2l = (c: number) => (c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4));
    const l2s = (c: number) => {
      const cl = Math.max(0, c);
      const out = cl <= 0.0031308 ? cl * 12.92 : 1.055 * Math.pow(cl, 1 / 2.4) - 0.055;
      return Math.min(1, Math.max(0, out));
    };

    for (let bi = 0; bi < size; bi++) {
      for (let gi = 0; gi < size; gi++) {
        for (let ri = 0; ri < size; ri++) {
          let r = ri / (size - 1);
          let g = gi / (size - 1);
          let b = bi / (size - 1);

          for (const n of ordered) {
            const p = n.params;
            let lr = s2l(r) * Math.pow(2, p.exposure) * (1 + p.temperature * 0.18);
            let lg = s2l(g) * Math.pow(2, p.exposure) * (1 - p.tint * 0.14);
            let lb = s2l(b) * Math.pow(2, p.exposure) * (1 - p.temperature * 0.18);
            lr = Math.max(0.0001, 0.18 * Math.pow(Math.max(lr / 0.18, 0.0001), p.contrast));
            lg = Math.max(0.0001, 0.18 * Math.pow(Math.max(lg / 0.18, 0.0001), p.contrast));
            lb = Math.max(0.0001, 0.18 * Math.pow(Math.max(lb / 0.18, 0.0001), p.contrast));
            let sr = l2s(lr);
            let sg = l2s(lg);
            let sb = l2s(lb);
            const lum = luma(sr, sg, sb);
            sr = lum + (sr - lum) * p.saturation;
            sg = lum + (sg - lum) * p.saturation;
            sb = lum + (sb - lum) * p.saturation;
            r = Math.min(1, Math.max(0, r + (sr - r) * p.mix));
            g = Math.min(1, Math.max(0, g + (sg - g) * p.mix));
            b = Math.min(1, Math.max(0, b + (sb - b) * p.mix));
          }
          lines.push(`${r.toFixed(6)} ${g.toFixed(6)} ${b.toFixed(6)}`);
        }
      }
    }

    const blob = new Blob([lines.join('\n')], { type: 'text/plain;charset=utf-8' });
    const link = document.createElement('a');
    link.download = `${activeClip.name.replace(/\.[^.]+$/, '')}_grade.cube`;
    link.href = URL.createObjectURL(blob);
    link.click();
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadLocalFile(f);
        }}
      />

      <TopGlassBar
        activeClip={activeClip}
        backend={backend}
        splitEnabled={splitEnabled}
        nodeCount={nodes.length}
        nodeGraphOpen={nodeGraphOpen}
        onToggleSplit={() => setSplitEnabled((v) => !v)}
        onToggleNodeGraph={() => setNodeGraphOpen((v) => !v)}
        onResetGrade={() => {
          const reset = activeClip.defaultNodes ? structuredClone(activeClip.defaultNodes) : createDefaultNodes();
          setNodes(reset);
          setSelectedNodeId(reset[0]?.id ?? '');
        }}
        onImportMedia={() => fileInputRef.current?.click()}
        onExportFrame={handleExportFrame}
        onExportCubeLut={handleExportCubeLut}
      />

      <main
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'stretch',
          gap: 14,
          padding: '8px 20px 10px',
        }}
      >
        <LeftClipLookRail
          clips={clips}
          activeClipId={activeClip.id}
          onSelectClip={handleSelectClip}
          onImportMedia={() => fileInputRef.current?.click()}
        />

        <CinemaViewport
          scene={scene}
          selectedNode={selectedNode}
          activeClip={activeClip}
          mediaElement={mediaEl}
          onSplitChange={setSplitPosition}
          onMaskMove={(x, y) => handleUpdateSelectedNodeParams({ maskX: x, maskY: y })}
          onDropFile={loadLocalFile}
          onBackendReady={setBackend}
          onScopesUpdate={setScopes}
          canvasRefExternal={viewportCanvasRef}
        />

        <RightTelemetryStack
          scopes={scopes}
          nodes={nodes}
          selectedNodeId={selectedNode?.id ?? ''}
          onSelectNode={setSelectedNodeId}
          onReorderNodes={handleReorderNodes}
          onAddNode={handleAddNode}
          onToggleNode={handleToggleNode}
          onDeleteNode={handleDeleteNode}
          onOpenNodeGraph={() => setNodeGraphOpen(true)}
          onJumpToTool={(tab) => setActiveTab(tab)}
        />
      </main>

      <BottomCommandDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        selectedNode={selectedNode}
        onUpdateNodeParams={handleUpdateSelectedNodeParams}
      />

      <NodeGraphModal
        open={nodeGraphOpen}
        nodes={nodes}
        selectedNodeId={selectedNode?.id ?? ''}
        onClose={() => setNodeGraphOpen(false)}
        onSelectNode={setSelectedNodeId}
        onAddNode={handleAddNode}
        onMoveNode={handleMoveNode}
        onConnectNode={handleConnectNode}
        onToggleNode={handleToggleNode}
        onDeleteNode={handleDeleteNode}
      />
    </div>
  );
};

export default App;
