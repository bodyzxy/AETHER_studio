import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { TopGlassBar } from './components/TopGlassBar';
import { LeftClipLookRail } from './components/LeftClipLookRail';
import { CinemaViewport } from './components/CinemaViewport';
import { RightTelemetryStack } from './components/RightTelemetryStack';
import { BottomCommandDock } from './components/BottomCommandDock';
import { NodeGraphDock } from './components/NodeGraphDock';
import { TimelineTrack } from './components/TimelineTrack';
import { SAMPLE_CLIPS } from './data/sampleClips';
import {
  MAX_GPU_NODES,
  OUTPUT_PORT_ID,
  SOURCE_PORT_ID,
  compileDagPlan,
  createDefaultNodes,
  createNodeTemplate,
  type AudioSegment,
  type ClipItem,
  type GradeNode,
  type GradeSceneState,
  type NodeGradeParams,
  type NodeKind,
  type ToolDockTab,
  type VideoSegment,
} from './types/grading';
import type { ActiveBackend, ScopeTelemetry } from './engine/webgpuPipeline';
import { syncGradeToRust } from './engine/tauriBridge';

function makeInitialVideoSegment(clip: ClipItem): VideoSegment {
  return {
    id: `vseg-${Date.now()}`,
    clipId: clip.id,
    name: clip.name,
    srcUrl: clip.srcUrl,
    isVideo: clip.isVideo,
    sourceIn: 0,
    sourceOut: Math.max(1, clip.durationSec),
    audioDetached: false,
    muted: false,
    volume: 1,
    palette: clip.palette,
    waveform: [0.4, 0.7, 0.5, 0.85, 0.6, 0.45, 0.75, 0.9, 0.55, 0.4, 0.65, 0.8, 0.5, 0.7, 0.6, 0.4, 0.75, 0.5],
  };
}

export const App: React.FC = () => {
  const [clips, setClips] = useState<ClipItem[]>(SAMPLE_CLIPS);
  const [activeClip, setActiveClip] = useState<ClipItem>(SAMPLE_CLIPS[0]);

  // DAG Node Graph State
  const [nodes, setNodes] = useState<GradeNode[]>(createDefaultNodes);
  const [outputInputIds, setOutputInputIds] = useState<string[]>(['node-3']);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-1');

  // Viewport & Dock State
  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitPosition, setSplitPosition] = useState<number>(0.5);
  const [activeTab, setActiveTab] = useState<ToolDockTab | null>(null);
  const [nodeGraphOpen, setNodeGraphOpen] = useState<boolean>(false);
  const [timelineOpen, setTimelineOpen] = useState<boolean>(false);
  const [backend, setBackend] = useState<ActiveBackend>('WebGPU');
  const [scopes, setScopes] = useState<ScopeTelemetry | null>(null);

  // Media & Timeline Editing State
  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null);
  const [videoSegments, setVideoSegments] = useState<VideoSegment[]>(() => [makeInitialVideoSegment(SAMPLE_CLIPS[0])]);
  const [audioSegments, setAudioSegments] = useState<AudioSegment[]>([]);
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detachedAudioElRef = useRef<HTMLAudioElement | null>(null);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0],
    [nodes, selectedNodeId],
  );

  const scene: GradeSceneState = useMemo(
    () => ({
      nodes,
      outputInputIds,
      selectedNodeId: selectedNode?.id ?? '',
      splitEnabled,
      splitPosition,
      grain: 0,
    }),
    [nodes, outputInputIds, selectedNode, splitEnabled, splitPosition],
  );

  const totalDuration = useMemo(() => {
    const vSum = videoSegments.reduce((acc, s) => acc + Math.max(0.4, s.sourceOut - s.sourceIn), 0);
    const aMax = audioSegments.reduce((m, a) => Math.max(m, a.timelineStart + (a.sourceOut - a.sourceIn)), 0);
    return Math.max(1, vSum, aMax);
  }, [videoSegments, audioSegments]);

  useEffect(() => {
    if (selectedNode) {
      void syncGradeToRust(selectedNode.params, splitEnabled, splitPosition, 0);
    }
  }, [selectedNode, splitEnabled, splitPosition]);

  // Sync timeline playback with active video segment + detached audio track
  useEffect(() => {
    if (!isPlaying) {
      if (mediaEl instanceof HTMLVideoElement && !mediaEl.paused) mediaEl.pause();
      if (detachedAudioElRef.current && !detachedAudioElRef.current.paused) detachedAudioElRef.current.pause();
      return;
    }

    let last = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      setPlayheadTime((prev) => {
        const next = prev + dt;
        return next >= totalDuration ? 0 : next;
      });
      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying, mediaEl, totalDuration]);

  // Keep <video> element aligned to whichever VideoSegment is under playheadTime
  useEffect(() => {
    if (!(mediaEl instanceof HTMLVideoElement)) return;

    let acc = 0;
    let activeSeg: VideoSegment | null = null;
    let segLocalTime = 0;

    for (const seg of videoSegments) {
      const dur = Math.max(0.4, seg.sourceOut - seg.sourceIn);
      if (playheadTime >= acc && playheadTime <= acc + dur) {
        activeSeg = seg;
        segLocalTime = seg.sourceIn + (playheadTime - acc);
        break;
      }
      acc += dur;
    }

    if (activeSeg) {
      mediaEl.muted = activeSeg.muted || activeSeg.audioDetached;
      mediaEl.volume = activeSeg.volume;
      if (Math.abs(mediaEl.currentTime - segLocalTime) > 0.25) {
        mediaEl.currentTime = segLocalTime;
      }
      if (isPlaying && mediaEl.paused) {
        void mediaEl.play().catch(() => {});
      }
    }
  }, [isPlaying, mediaEl, playheadTime, videoSegments]);

  // Keep detached audio element synced with AudioSegments
  useEffect(() => {
    const activeAudio = audioSegments.find(
      (a) => playheadTime >= a.timelineStart && playheadTime <= a.timelineStart + (a.sourceOut - a.sourceIn),
    );
    if (!activeAudio || !activeAudio.srcUrl) {
      if (detachedAudioElRef.current && !detachedAudioElRef.current.paused) {
        detachedAudioElRef.current.pause();
      }
      return;
    }
    if (!detachedAudioElRef.current) {
      detachedAudioElRef.current = new Audio();
    }
    const audEl = detachedAudioElRef.current;
    if (audEl.src !== activeAudio.srcUrl) audEl.src = activeAudio.srcUrl;
    audEl.muted = activeAudio.muted;
    audEl.volume = activeAudio.volume;
    const targetTime = activeAudio.sourceIn + (playheadTime - activeAudio.timelineStart);
    if (Math.abs(audEl.currentTime - targetTime) > 0.25) {
      audEl.currentTime = targetTime;
    }
    if (isPlaying && audEl.paused) {
      void audEl.play().catch(() => {});
    }
  }, [audioSegments, isPlaying, playheadTime]);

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
    setIsPlaying(false);
    setPlayheadTime(0);
    setActiveClip(clip);
    setMediaEl(null);
    const nextNodes = clip.defaultNodes ? structuredClone(clip.defaultNodes) : createDefaultNodes();
    const nextOuts = clip.defaultOutputInputs ?? [nextNodes[nextNodes.length - 1]?.id ?? SOURCE_PORT_ID];
    setNodes(nextNodes);
    setOutputInputIds(nextOuts);
    setSelectedNodeId(nextNodes[0]?.id ?? '');
    const initialSeg = makeInitialVideoSegment(clip);
    setVideoSegments([initialSeg]);
    setSelectedSegId(initialSeg.id);
    setAudioSegments([]);
  };

  const loadLocalFile = (file: File) => {
    const url = URL.createObjectURL(file);
    const isVid = file.type.startsWith('video/');

    if (isVid) {
      const video = document.createElement('video');
      video.src = url;
      video.playsInline = true;
      video.onloadedmetadata = () => {
        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
        const imported: ClipItem = {
          id: `local-${Date.now()}`,
          name: file.name,
          subtitle: 'Local Video',
          codec: 'VIDEO STREAM',
          fps: '24 fps',
          durationSec: dur,
          isVideo: true,
          srcUrl: url,
          palette: ['#1d2126', '#6e7782', '#e4e8ee'],
        };
        const seg = makeInitialVideoSegment(imported);
        setClips((prev) => [imported, ...prev]);
        setActiveClip(imported);
        setMediaEl(video);
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setAudioSegments([]);
        setPlayheadTime(0);
        setIsPlaying(false);
        setTimelineOpen(true); // Automatically reveal Jianying-style editing track for uploaded video!
      };
    } else {
      const img = new Image();
      img.src = url;
      img.onload = () => {
        const imported: ClipItem = {
          id: `local-${Date.now()}`,
          name: file.name,
          subtitle: 'Still Image',
          codec: 'STILL IMAGE',
          fps: 'STILL',
          durationSec: 5,
          isVideo: false,
          srcUrl: url,
          palette: ['#1d2126', '#6e7782', '#e4e8ee'],
        };
        const seg = makeInitialVideoSegment(imported);
        setClips((prev) => [imported, ...prev]);
        setActiveClip(imported);
        setMediaEl(img);
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setAudioSegments([]);
        setPlayheadTime(0);
        setIsPlaying(false);
      };
    }
  };

  // --- Node Graph Handlers ---
  const handleAddNode = (kind: NodeKind, worldX?: number, worldY?: number) => {
    if (nodes.length >= MAX_GPU_NODES) return;
    const x = worldX ?? 260 + ((nodes.length % 4) * 220);
    const y = worldY ?? 120 + (Math.floor(nodes.length / 4) * 120);
    const upstreamId = outputInputIds[0] ?? SOURCE_PORT_ID;
    const created = createNodeTemplate(kind, nodes.length + 1, x, y, [upstreamId]);
    setNodes((prev) => [...prev, created]);
    // Route output through the newly appended node by default if user added from stack
    if (worldX === undefined) {
      setOutputInputIds([created.id]);
    }
    setSelectedNodeId(created.id);
  };

  const handleAddWire = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    if (toId === OUTPUT_PORT_ID) {
      setOutputInputIds((prev) => (prev.includes(fromId) ? prev : [...prev, fromId]));
      return;
    }
    // Prevent simple 2-cycle
    setNodes((prev) =>
      prev.map((n) => {
        if (n.id !== toId) return n;
        if (n.inputIds.includes(fromId)) return n;
        return { ...n, inputIds: [...n.inputIds, fromId] };
      }),
    );
  };

  const handleRemoveWire = (fromId: string, toId: string) => {
    if (toId === OUTPUT_PORT_ID) {
      setOutputInputIds((prev) => prev.filter((id) => id !== fromId));
      return;
    }
    setNodes((prev) =>
      prev.map((n) => (n.id === toId ? { ...n, inputIds: n.inputIds.filter((id) => id !== fromId) } : n)),
    );
  };

  const handleToggleNode = (id: string) => {
    setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)));
  };

  const handleDeleteNode = (id: string) => {
    setNodes((prev) => {
      if (prev.length <= 1) return prev;
      const deleted = prev.find((n) => n.id === id);
      const fallbackUp = deleted?.inputIds ?? [SOURCE_PORT_ID];
      const filtered = prev
        .filter((n) => n.id !== id)
        .map((n) => {
          if (!n.inputIds.includes(id)) return n;
          const replaced = n.inputIds.flatMap((up) => (up === id ? fallbackUp : [up]));
          return { ...n, inputIds: Array.from(new Set(replaced)) };
        });
      if (selectedNodeId === id && filtered[0]) setSelectedNodeId(filtered[0].id);
      return filtered;
    });
    setOutputInputIds((prev) => prev.filter((oid) => oid !== id));
  };

  const handleReorderNodes = (reordered: GradeNode[]) => {
    const relinked = reordered.map((n, idx) => ({
      ...n,
      inputIds: idx === 0 ? [SOURCE_PORT_ID] : [reordered[idx - 1].id],
    }));
    setNodes(relinked);
    const lastId = relinked[relinked.length - 1]?.id;
    if (lastId) setOutputInputIds([lastId]);
  };

  // --- Jianying-style Timeline Editing Handlers ---
  const handleSplitAtPlayhead = () => {
    let acc = 0;
    for (let i = 0; i < videoSegments.length; i++) {
      const seg = videoSegments[i];
      const dur = Math.max(0.4, seg.sourceOut - seg.sourceIn);
      if (playheadTime > acc + 0.15 && playheadTime < acc + dur - 0.15) {
        const cutPoint = seg.sourceIn + (playheadTime - acc);
        const left: VideoSegment = { ...seg, sourceOut: cutPoint };
        const right: VideoSegment = {
          ...seg,
          id: `vseg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          sourceIn: cutPoint,
        };
        const next = [...videoSegments];
        next.splice(i, 1, left, right);
        setVideoSegments(next);
        setSelectedSegId(right.id);
        return;
      }
      acc += dur;
    }
  };

  const handleDetachAudio = () => {
    const idx = videoSegments.findIndex((v) => v.id === selectedSegId);
    if (idx === -1) return;
    const seg = videoSegments[idx];
    if (seg.audioDetached) return;

    let startOffset = 0;
    for (let i = 0; i < idx; i++) {
      startOffset += Math.max(0.4, videoSegments[i].sourceOut - videoSegments[i].sourceIn);
    }

    const detached: AudioSegment = {
      id: `aud-${Date.now()}`,
      name: `${seg.name} (音轨)`,
      srcUrl: seg.srcUrl,
      timelineStart: Number(startOffset.toFixed(2)),
      sourceIn: seg.sourceIn,
      sourceOut: seg.sourceOut,
      muted: seg.muted,
      volume: seg.volume,
      waveform: seg.waveform,
    };

    setVideoSegments((prev) => prev.map((v) => (v.id === seg.id ? { ...v, audioDetached: true } : v)));
    setAudioSegments((prev) => [...prev, detached]);
    setSelectedAudioId(detached.id);
  };

  const handleToggleMuteSelected = () => {
    if (selectedSegId) {
      setVideoSegments((prev) => prev.map((v) => (v.id === selectedSegId ? { ...v, muted: !v.muted } : v)));
    } else if (selectedAudioId) {
      setAudioSegments((prev) => prev.map((a) => (a.id === selectedAudioId ? { ...a, muted: !a.muted } : a)));
    }
  };

  const handleDeleteSelected = () => {
    if (selectedSegId && videoSegments.length > 1) {
      setVideoSegments((prev) => prev.filter((v) => v.id !== selectedSegId));
      setSelectedSegId(null);
    } else if (selectedAudioId) {
      setAudioSegments((prev) => prev.filter((a) => a.id !== selectedAudioId));
      setSelectedAudioId(null);
    }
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
    const plan = compileDagPlan(nodes, outputInputIds);
    const ordered = plan.steps.map((s) => s.node).filter((n) => n.enabled);
    const lines = ['# Generated by AETHER Studio', `TITLE "${activeClip.name}"`, `LUT_3D_SIZE ${size}`, ''];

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
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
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
        timelineOpen={timelineOpen}
        onToggleSplit={() => setSplitEnabled((v) => !v)}
        onToggleNodeGraph={() => setNodeGraphOpen((v) => !v)}
        onToggleTimeline={() => setTimelineOpen((v) => !v)}
        onResetGrade={() => {
          const reset = activeClip.defaultNodes ? structuredClone(activeClip.defaultNodes) : createDefaultNodes();
          setNodes(reset);
          setOutputInputIds(activeClip.defaultOutputInputs ?? [reset[reset.length - 1]?.id ?? SOURCE_PORT_ID]);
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
          gap: 12,
          padding: '6px 20px 8px',
        }}
      >
        <LeftClipLookRail
          clips={clips}
          activeClipId={activeClip.id}
          onSelectClip={handleSelectClip}
          onImportMedia={() => fileInputRef.current?.click()}
        />

        {/* Center Column: Video Viewport + Non-Blocking Node Workspace + Jianying Timeline */}
        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
          <CinemaViewport
            scene={scene}
            selectedNode={selectedNode}
            activeClip={activeClip}
            mediaElement={mediaEl}
            playheadTime={playheadTime}
            totalDuration={totalDuration}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeekZero={() => setPlayheadTime(0)}
            onSplitChange={setSplitPosition}
            onMaskMove={(x, y) => handleUpdateSelectedNodeParams({ maskX: x, maskY: y })}
            onDropFile={loadLocalFile}
            onBackendReady={setBackend}
            onScopesUpdate={setScopes}
            canvasRefExternal={viewportCanvasRef}
          />

          <AnimatePresence>
            {nodeGraphOpen && (
              <NodeGraphDock
                nodes={nodes}
                outputInputIds={outputInputIds}
                selectedNodeId={selectedNode?.id ?? ''}
                onClose={() => setNodeGraphOpen(false)}
                onSelectNode={setSelectedNodeId}
                onAddNode={handleAddNode}
                onMoveNode={(id, x, y) =>
                  setNodes((prev) => prev.map((n) => (n.id === id ? { ...n, x, y } : n)))
                }
                onAddWire={handleAddWire}
                onRemoveWire={handleRemoveWire}
                onToggleNode={handleToggleNode}
                onDeleteNode={handleDeleteNode}
              />
            )}
          </AnimatePresence>

          <AnimatePresence>
            {timelineOpen && (
              <TimelineTrack
                videoSegments={videoSegments}
                audioSegments={audioSegments}
                selectedSegId={selectedSegId}
                selectedAudioId={selectedAudioId}
                playheadTime={playheadTime}
                totalDuration={totalDuration}
                isPlaying={isPlaying}
                onSelectVideoSeg={(id) => {
                  setSelectedSegId(id);
                  setSelectedAudioId(null);
                }}
                onSelectAudioSeg={(id) => {
                  setSelectedAudioId(id);
                  setSelectedSegId(null);
                }}
                onSeek={(t) => setPlayheadTime(t)}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onDetachAudio={handleDetachAudio}
                onToggleMuteSelected={handleToggleMuteSelected}
                onDeleteSelected={handleDeleteSelected}
                onReorderVideoSegments={setVideoSegments}
                onMoveAudioSegment={(id, nextStart) =>
                  setAudioSegments((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, timelineStart: nextStart } : a)),
                  )
                }
                onClose={() => setTimelineOpen(false)}
              />
            )}
          </AnimatePresence>
        </div>

        <RightTelemetryStack
          scopes={scopes}
          nodes={nodes}
          outputInputIds={outputInputIds}
          selectedNodeId={selectedNode?.id ?? ''}
          onSelectNode={setSelectedNodeId}
          onReorderNodes={handleReorderNodes}
          onAddNode={(kind) => handleAddNode(kind)}
          onToggleNode={handleToggleNode}
          onDeleteNode={handleDeleteNode}
          onOpenNodeGraph={() => setNodeGraphOpen((v) => !v)}
          onJumpToTool={(tab) => setActiveTab(tab)}
        />
      </main>

      <BottomCommandDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        selectedNode={selectedNode}
        onUpdateNodeParams={handleUpdateSelectedNodeParams}
      />
    </div>
  );
};

export default App;
