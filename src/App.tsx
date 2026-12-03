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
import { extractVideoThumbnails } from './utils/videoFrames';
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

interface HistorySnapshot {
  videoSegments: VideoSegment[];
  audioSegments: AudioSegment[];
  selectedSegId: string | null;
  selectedAudioId: string | null;
}

function makeInitialVideoSegment(clip: ClipItem): VideoSegment {
  const initialNodes = clip.defaultNodes ? structuredClone(clip.defaultNodes) : createDefaultNodes();
  const initialOuts = clip.defaultOutputInputs ?? [initialNodes[initialNodes.length - 1]?.id ?? SOURCE_PORT_ID];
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
    thumbnails: clip.srcUrl && !clip.isVideo ? [clip.srcUrl] : undefined,
    nodes: initialNodes,
    outputInputIds: initialOuts,
  };
}

export const App: React.FC = () => {
  const [clips, setClips] = useState<ClipItem[]>(SAMPLE_CLIPS);
  const [activeClip, setActiveClip] = useState<ClipItem>(SAMPLE_CLIPS[0]);

  // Initial segment state (each segment carries its own independent color grading graph!)
  const [initialSeg] = useState<VideoSegment>(() => makeInitialVideoSegment(SAMPLE_CLIPS[0]));
  const [videoSegments, setVideoSegments] = useState<VideoSegment[]>([initialSeg]);
  const [audioSegments, setAudioSegments] = useState<AudioSegment[]>([]);
  const [selectedSegId, setSelectedSegId] = useState<string | null>(initialSeg.id);
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);
  const [selectedNodeId, setSelectedNodeId] = useState<string>(initialSeg.nodes[0]?.id ?? 'node-1');

  // Undo / Redo History Stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const lastDragCommitRef = useRef<number>(0);

  // Viewport & Dock State
  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitPosition, setSplitPosition] = useState<number>(0.5);
  const [activeTab, setActiveTab] = useState<ToolDockTab | null>(null);
  const [nodeGraphOpen, setNodeGraphOpen] = useState<boolean>(false);
  const [timelineOpen, setTimelineOpen] = useState<boolean>(false);
  const [backend, setBackend] = useState<ActiveBackend>('WebGPU');
  const [scopes, setScopes] = useState<ScopeTelemetry | null>(null);

  // Media Playback State
  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null);
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const detachedAudioElRef = useRef<HTMLAudioElement | null>(null);

  const pushHistory = useCallback(
    (throttleMs = 0) => {
      const now = Date.now();
      if (throttleMs > 0 && now - lastDragCommitRef.current < throttleMs) {
        return;
      }
      lastDragCommitRef.current = now;
      const snap: HistorySnapshot = {
        videoSegments: structuredClone(videoSegments),
        audioSegments: structuredClone(audioSegments),
        selectedSegId,
        selectedAudioId,
      };
      setUndoStack((prev) => [...prev.slice(-39), snap]);
      setRedoStack([]);
    },
    [audioSegments, selectedAudioId, selectedSegId, videoSegments],
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    const currentSnap: HistorySnapshot = {
      videoSegments: structuredClone(videoSegments),
      audioSegments: structuredClone(audioSegments),
      selectedSegId,
      selectedAudioId,
    };
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, currentSnap]);
    setVideoSegments(last.videoSegments);
    setAudioSegments(last.audioSegments);
    setSelectedSegId(last.selectedSegId);
    setSelectedAudioId(last.selectedAudioId);
  }, [audioSegments, selectedAudioId, selectedSegId, undoStack, videoSegments]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const currentSnap: HistorySnapshot = {
      videoSegments: structuredClone(videoSegments),
      audioSegments: structuredClone(audioSegments),
      selectedSegId,
      selectedAudioId,
    };
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, currentSnap]);
    setVideoSegments(nextSnap.videoSegments);
    setAudioSegments(nextSnap.audioSegments);
    setSelectedSegId(nextSnap.selectedSegId);
    setSelectedAudioId(nextSnap.selectedAudioId);
  }, [audioSegments, redoStack, selectedAudioId, selectedSegId, videoSegments]);

  // Global keyboard shortcuts: Ctrl+Z / Ctrl+Shift+Z / Frame Step / Space
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        setPlayheadTime((t) => Math.max(0, Number((t - 1 / 24).toFixed(4))));
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        setPlayheadTime((t) => Number((t + 1 / 24).toFixed(4)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo]);

  // Resolve active segment under playhead (so playback & scrubbing automatically show that segment's grade!)
  const segmentUnderPlayhead = useMemo(() => {
    let acc = 0;
    for (const seg of videoSegments) {
      const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
      if (playheadTime >= acc && playheadTime <= acc + dur) {
        return seg;
      }
      acc += dur;
    }
    return videoSegments[0];
  }, [playheadTime, videoSegments]);

  // Editing target: selected segment when paused, or segment under playhead while playing
  const activeEditingSegment = useMemo(() => {
    if (isPlaying && segmentUnderPlayhead) return segmentUnderPlayhead;
    return videoSegments.find((s) => s.id === selectedSegId) ?? segmentUnderPlayhead ?? videoSegments[0];
  }, [isPlaying, segmentUnderPlayhead, selectedSegId, videoSegments]);

  const nodes = activeEditingSegment?.nodes ?? [];
  const outputInputIds = activeEditingSegment?.outputInputIds ?? [];

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0],
    [nodes, selectedNodeId],
  );

  // GPU Scene always renders the segment currently visible under playhead!
  const renderSegment = segmentUnderPlayhead ?? activeEditingSegment;
  const scene: GradeSceneState = useMemo(
    () => ({
      nodes: renderSegment?.nodes ?? [],
      outputInputIds: renderSegment?.outputInputIds ?? [],
      selectedNodeId: selectedNode?.id ?? '',
      splitEnabled,
      splitPosition,
      grain: 0,
    }),
    [renderSegment, selectedNode, splitEnabled, splitPosition],
  );

  const totalDuration = useMemo(() => {
    const vSum = videoSegments.reduce((acc, s) => acc + Math.max(0.2, s.sourceOut - s.sourceIn), 0);
    const aMax = audioSegments.reduce((m, a) => Math.max(m, a.timelineStart + (a.sourceOut - a.sourceIn)), 0);
    return Math.max(1, vSum, aMax);
  }, [videoSegments, audioSegments]);

  useEffect(() => {
    if (selectedNode) {
      void syncGradeToRust(selectedNode.params, splitEnabled, splitPosition, 0);
    }
  }, [selectedNode, splitEnabled, splitPosition]);

  // Timeline Playhead Ticker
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

  // Sync <video> frame to active segment under playhead
  useEffect(() => {
    if (!(mediaEl instanceof HTMLVideoElement)) return;
    let acc = 0;
    let activeSeg: VideoSegment | null = null;
    let segLocalTime = 0;

    for (const seg of videoSegments) {
      const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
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
      const threshold = isPlaying ? 0.25 : 0.015;
      if (Math.abs(mediaEl.currentTime - segLocalTime) > threshold) {
        mediaEl.currentTime = segLocalTime;
      }
      if (isPlaying && mediaEl.paused) {
        void mediaEl.play().catch(() => {});
      }
    }
  }, [isPlaying, mediaEl, playheadTime, videoSegments]);

  // Sync detached audio segments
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
    if (!detachedAudioElRef.current) detachedAudioElRef.current = new Audio();
    const audEl = detachedAudioElRef.current;
    if (audEl.src !== activeAudio.srcUrl) audEl.src = activeAudio.srcUrl;
    audEl.muted = activeAudio.muted;
    audEl.volume = activeAudio.volume;
    const targetTime = activeAudio.sourceIn + (playheadTime - activeAudio.timelineStart);
    if (Math.abs(audEl.currentTime - targetTime) > 0.22) {
      audEl.currentTime = targetTime;
    }
    if (isPlaying && audEl.paused) {
      void audEl.play().catch(() => {});
    }
  }, [audioSegments, isPlaying, playheadTime]);

  // Helper to update ONLY the currently active segment's nodes/outputs
  const mutateActiveSegment = useCallback(
    (updater: (seg: VideoSegment) => VideoSegment, throttleHistoryMs = 0) => {
      if (!activeEditingSegment) return;
      pushHistory(throttleHistoryMs);
      const targetId = activeEditingSegment.id;
      setVideoSegments((prev) => prev.map((s) => (s.id === targetId ? updater(s) : s)));
    },
    [activeEditingSegment, pushHistory],
  );

  const handleUpdateSelectedNodeParams = useCallback(
    (patch: Partial<NodeGradeParams>) => {
      const targetNodeId = selectedNode?.id ?? '';
      mutateActiveSegment(
        (seg) => ({
          ...seg,
          nodes: seg.nodes.map((n) =>
            n.id === targetNodeId ? { ...n, params: { ...n.params, ...patch } } : n,
          ),
        }),
        700,
      );
    },
    [mutateActiveSegment, selectedNode?.id],
  );

  const handleSelectClip = (clip: ClipItem) => {
    setIsPlaying(false);
    setPlayheadTime(0);
    setActiveClip(clip);
    setMediaEl(null);
    const seg = makeInitialVideoSegment(clip);
    setVideoSegments([seg]);
    setSelectedSegId(seg.id);
    setSelectedNodeId(seg.nodes[0]?.id ?? '');
    setAudioSegments([]);
    setUndoStack([]);
    setRedoStack([]);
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
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadTime(0);
        setIsPlaying(false);
        setTimelineOpen(true);

        // Asynchronously extract filmstrip frame thumbnails for the video track
        void extractVideoThumbnails(url, dur, 18).then((thumbs) => {
          if (thumbs.length > 0) {
            setVideoSegments((prev) =>
              prev.map((s) => (s.clipId === imported.id ? { ...s, thumbnails: thumbs } : s)),
            );
          }
        });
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
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadTime(0);
        setIsPlaying(false);
      };
    }
  };

  // --- Per-Segment Node Graph Handlers ---
  const handleAddNode = (kind: NodeKind, worldX?: number, worldY?: number) => {
    if (!activeEditingSegment || activeEditingSegment.nodes.length >= MAX_GPU_NODES) return;
    const x = worldX ?? 260 + ((activeEditingSegment.nodes.length % 4) * 220);
    const y = worldY ?? 120 + (Math.floor(activeEditingSegment.nodes.length / 4) * 120);
    const upstreamId = activeEditingSegment.outputInputIds[0] ?? SOURCE_PORT_ID;
    const created = createNodeTemplate(kind, activeEditingSegment.nodes.length + 1, x, y, [upstreamId]);

    mutateActiveSegment((seg) => ({
      ...seg,
      nodes: [...seg.nodes, created],
      outputInputIds: worldX === undefined ? [created.id] : seg.outputInputIds,
    }));
    setSelectedNodeId(created.id);
  };

  const handleAddWire = (fromId: string, toId: string) => {
    if (fromId === toId) return;
    mutateActiveSegment((seg) => {
      if (toId === OUTPUT_PORT_ID) {
        if (seg.outputInputIds.includes(fromId)) return seg;
        return { ...seg, outputInputIds: [...seg.outputInputIds, fromId] };
      }
      return {
        ...seg,
        nodes: seg.nodes.map((n) =>
          n.id === toId && !n.inputIds.includes(fromId)
            ? { ...n, inputIds: [...n.inputIds, fromId] }
            : n,
        ),
      };
    });
  };

  const handleRemoveWire = (fromId: string, toId: string) => {
    mutateActiveSegment((seg) => {
      if (toId === OUTPUT_PORT_ID) {
        return { ...seg, outputInputIds: seg.outputInputIds.filter((id) => id !== fromId) };
      }
      return {
        ...seg,
        nodes: seg.nodes.map((n) =>
          n.id === toId ? { ...n, inputIds: n.inputIds.filter((id) => id !== fromId) } : n,
        ),
      };
    });
  };

  const handleToggleNode = (id: string) => {
    mutateActiveSegment((seg) => ({
      ...seg,
      nodes: seg.nodes.map((n) => (n.id === id ? { ...n, enabled: !n.enabled } : n)),
    }));
  };

  const handleDeleteNode = (id: string) => {
    if (!activeEditingSegment || activeEditingSegment.nodes.length <= 1) return;
    mutateActiveSegment((seg) => {
      const deleted = seg.nodes.find((n) => n.id === id);
      const fallbackUp = deleted?.inputIds ?? [SOURCE_PORT_ID];
      const filtered = seg.nodes
        .filter((n) => n.id !== id)
        .map((n) => {
          if (!n.inputIds.includes(id)) return n;
          const replaced = n.inputIds.flatMap((up) => (up === id ? fallbackUp : [up]));
          return { ...n, inputIds: Array.from(new Set(replaced)) };
        });
      if (selectedNodeId === id && filtered[0]) setSelectedNodeId(filtered[0].id);
      return {
        ...seg,
        nodes: filtered,
        outputInputIds: seg.outputInputIds.filter((oid) => oid !== id),
      };
    });
  };

  const handleReorderNodes = (reordered: GradeNode[]) => {
    mutateActiveSegment((seg) => {
      const relinked = reordered.map((n, idx) => ({
        ...n,
        inputIds: idx === 0 ? [SOURCE_PORT_ID] : [reordered[idx - 1].id],
      }));
      const lastId = relinked[relinked.length - 1]?.id;
      return {
        ...seg,
        nodes: relinked,
        outputInputIds: lastId ? [lastId] : seg.outputInputIds,
      };
    });
  };

  // --- Timeline Scrubbing (auto-selects segment under playhead so color grading tracks the frame!) ---
  const handleSeek = (t: number) => {
    setPlayheadTime(t);
    let acc = 0;
    for (const seg of videoSegments) {
      const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
      if (t >= acc && t <= acc + dur) {
        if (seg.id !== selectedSegId) {
          setSelectedSegId(seg.id);
          setSelectedAudioId(null);
          if (seg.nodes[0]) setSelectedNodeId(seg.nodes[0].id);
        }
        break;
      }
      acc += dur;
    }
  };

  const handleSplitAtPlayhead = () => {
    let acc = 0;
    for (let i = 0; i < videoSegments.length; i++) {
      const seg = videoSegments[i];
      const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
      if (playheadTime > acc + 0.08 && playheadTime < acc + dur - 0.08) {
        pushHistory();
        const cutPoint = seg.sourceIn + (playheadTime - acc);
        const left: VideoSegment = { ...seg, sourceOut: cutPoint };
        const right: VideoSegment = {
          ...seg,
          id: `vseg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          sourceIn: cutPoint,
          // Deep clone independent grade so subsequent edits only affect this segment!
          nodes: structuredClone(seg.nodes),
          outputInputIds: [...seg.outputInputIds],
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

    pushHistory();
    let startOffset = 0;
    for (let i = 0; i < idx; i++) {
      startOffset += Math.max(0.2, videoSegments[i].sourceOut - videoSegments[i].sourceIn);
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
    pushHistory();
    if (selectedSegId) {
      setVideoSegments((prev) => prev.map((v) => (v.id === selectedSegId ? { ...v, muted: !v.muted } : v)));
    } else if (selectedAudioId) {
      setAudioSegments((prev) => prev.map((a) => (a.id === selectedAudioId ? { ...a, muted: !a.muted } : a)));
    }
  };

  const handleDeleteSelected = () => {
    if (selectedSegId && videoSegments.length > 1) {
      pushHistory();
      setVideoSegments((prev) => prev.filter((v) => v.id !== selectedSegId));
      setSelectedSegId(null);
    } else if (selectedAudioId) {
      pushHistory();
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
        canUndo={undoStack.length > 0}
        canRedo={redoStack.length > 0}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onToggleSplit={() => setSplitEnabled((v) => !v)}
        onToggleNodeGraph={() => setNodeGraphOpen((v) => !v)}
        onToggleTimeline={() => setTimelineOpen((v) => !v)}
        onResetGrade={() => {
          const resetNodes = activeClip.defaultNodes ? structuredClone(activeClip.defaultNodes) : createDefaultNodes();
          const resetOuts = activeClip.defaultOutputInputs ?? [resetNodes[resetNodes.length - 1]?.id ?? SOURCE_PORT_ID];
          mutateActiveSegment((seg) => ({ ...seg, nodes: resetNodes, outputInputIds: resetOuts }));
          setSelectedNodeId(resetNodes[0]?.id ?? '');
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

        <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column', gap: 8 }}>
          <CinemaViewport
            scene={scene}
            selectedNode={selectedNode}
            activeClip={activeClip}
            mediaElement={mediaEl}
            playheadTime={playheadTime}
            totalDuration={totalDuration}
            isPlaying={isPlaying}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeekZero={() => handleSeek(0)}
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
                  mutateActiveSegment(
                    (seg) => ({
                      ...seg,
                      nodes: seg.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
                    }),
                    800,
                  )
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
                sourceTotalDuration={activeClip.durationSec}
                isPlaying={isPlaying}
                canUndo={undoStack.length > 0}
                canRedo={redoStack.length > 0}
                onUndo={handleUndo}
                onRedo={handleRedo}
                onSelectVideoSeg={(id) => {
                  setSelectedSegId(id);
                  setSelectedAudioId(null);
                  const seg = videoSegments.find((s) => s.id === id);
                  if (seg?.nodes[0]) setSelectedNodeId(seg.nodes[0].id);
                }}
                onSelectAudioSeg={(id) => {
                  setSelectedAudioId(id);
                  setSelectedSegId(null);
                }}
                onSeek={handleSeek}
                onTogglePlay={() => setIsPlaying((p) => !p)}
                onSplitAtPlayhead={handleSplitAtPlayhead}
                onDetachAudio={handleDetachAudio}
                onToggleMuteSelected={handleToggleMuteSelected}
                onDeleteSelected={handleDeleteSelected}
                onReorderVideoSegments={(next) => {
                  pushHistory();
                  setVideoSegments(next);
                }}
                onMoveAudioSegment={(id, nextStart) => {
                  pushHistory(700);
                  setAudioSegments((prev) =>
                    prev.map((a) => (a.id === id ? { ...a, timelineStart: nextStart } : a)),
                  );
                }}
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
