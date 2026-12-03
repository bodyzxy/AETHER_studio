import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { TopGlassBar } from './components/TopGlassBar';
import { LeftClipLookRail } from './components/LeftClipLookRail';
import { CinemaViewport } from './components/CinemaViewport';
import { RightTelemetryStack } from './components/RightTelemetryStack';
import { BottomCommandDock } from './components/BottomCommandDock';
import { NodeGraphDock } from './components/NodeGraphDock';
import { TimelineTrack } from './components/TimelineTrack';
import { ExportModal, type ImageExportOptions, type VideoExportOptions } from './components/ExportModal';
import { extractVideoThumbnails } from './utils/videoFrames';
import { parseLutFile, type ParsedCubeLut } from './utils/cubeLutParser';
import {
  MAX_GPU_NODES,
  OUTPUT_PORT_ID,
  SOURCE_PORT_ID,
  compileDagPlan,
  createDefaultNodes,
  createNodeTemplate,
  type AudioSegment,
  type ClipItem,
  type EyedropperMode,
  type GradeNode,
  type GradeSceneState,
  type NodeGradeParams,
  type NodeKind,
  type ToolDockTab,
  type VideoSegment,
} from './types/grading';
import type { ActiveBackend, GpuGradingRenderer, ScopeTelemetry } from './engine/webgpuPipeline';
import {
  saveAndTranscodeVideo,
  saveBlobNativeOrBrowser,
  syncGradeToRust,
} from './engine/tauriBridge';

interface HistorySnapshot {
  videoSegments: VideoSegment[];
  audioSegments: AudioSegment[];
  selectedSegId: string | null;
  selectedAudioId: string | null;
}

interface ClipWorkspaceState extends HistorySnapshot {
  selectedNodeId: string;
  playheadTime: number;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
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
    sourceOut: Math.max(0.5, clip.durationSec),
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
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [activeClip, setActiveClip] = useState<ClipItem | null>(null);

  const [videoSegments, setVideoSegments] = useState<VideoSegment[]>([]);
  const [audioSegments, setAudioSegments] = useState<AudioSegment[]>([]);
  const [selectedSegId, setSelectedSegId] = useState<string | null>(null);
  const [selectedAudioId, setSelectedAudioId] = useState<string | null>(null);

  const [fallbackNodes] = useState<GradeNode[]>(createDefaultNodes);
  const [selectedNodeId, setSelectedNodeId] = useState<string>('node-1');

  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);
  const lastDragCommitRef = useRef<number>(0);

  const [splitEnabled, setSplitEnabled] = useState<boolean>(false);
  const [splitPosition, setSplitPosition] = useState<number>(0.5);
  const [activeTab, setActiveTab] = useState<ToolDockTab | null>(null);
  const [nodeGraphOpen, setNodeGraphOpen] = useState<boolean>(false);
  const [timelineOpen, setTimelineOpen] = useState<boolean>(false);
  const [backend, setBackend] = useState<ActiveBackend>('WebGPU');
  const [scopes, setScopes] = useState<ScopeTelemetry | null>(null);

  // Export Studio & Custom LUT / Eyedropper state
  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [customLuts, setCustomLuts] = useState<ParsedCubeLut[]>([]);
  const [lutImportError, setLutImportError] = useState<string | null>(null);
  const [eyedropperMode, setEyedropperMode] = useState<EyedropperMode>(null);

  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null);
  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);
  const hiddenVideoRef = useRef<HTMLVideoElement | null>(null);
  const detachedAudioElRef = useRef<HTMLAudioElement | null>(null);
  const clipWorkspacesRef = useRef<Record<string, ClipWorkspaceState>>({});

  const saveActiveClipWorkspace = useCallback(() => {
    if (!activeClip) return;
    clipWorkspacesRef.current[activeClip.id] = {
      videoSegments: structuredClone(videoSegments),
      audioSegments: structuredClone(audioSegments),
      selectedSegId,
      selectedAudioId,
      selectedNodeId,
      playheadTime,
      undoStack: structuredClone(undoStack),
      redoStack: structuredClone(redoStack),
    };
  }, [
    activeClip,
    audioSegments,
    playheadTime,
    redoStack,
    selectedAudioId,
    selectedNodeId,
    selectedSegId,
    undoStack,
    videoSegments,
  ]);

  const pushHistory = useCallback(
    (throttleMs = 0) => {
      const now = Date.now();
      if (throttleMs > 0 && now - lastDragCommitRef.current < throttleMs) return;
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
      } else if (e.key === 'ArrowLeft' && videoSegments.length > 0) {
        e.preventDefault();
        setPlayheadTime((t) => Math.max(0, Number((t - 1 / 24).toFixed(4))));
      } else if (e.key === 'ArrowRight' && videoSegments.length > 0) {
        e.preventDefault();
        setPlayheadTime((t) => Number((t + 1 / 24).toFixed(4)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleRedo, handleUndo, videoSegments.length]);

  const segmentUnderPlayhead = useMemo(() => {
    let acc = 0;
    for (const seg of videoSegments) {
      const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
      if (playheadTime >= acc && playheadTime <= acc + dur) return seg;
      acc += dur;
    }
    return videoSegments[0];
  }, [playheadTime, videoSegments]);

  const activeEditingSegment = useMemo(() => {
    if (isPlaying && segmentUnderPlayhead) return segmentUnderPlayhead;
    return videoSegments.find((s) => s.id === selectedSegId) ?? segmentUnderPlayhead ?? videoSegments[0];
  }, [isPlaying, segmentUnderPlayhead, selectedSegId, videoSegments]);

  const nodes = activeEditingSegment?.nodes ?? fallbackNodes;
  const outputInputIds = activeEditingSegment?.outputInputIds ?? [fallbackNodes[0]?.id ?? SOURCE_PORT_ID];

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0],
    [nodes, selectedNodeId],
  );

  const renderSegment = segmentUnderPlayhead ?? activeEditingSegment;
  const scene: GradeSceneState = useMemo(
    () => ({
      nodes: renderSegment?.nodes ?? fallbackNodes,
      outputInputIds: renderSegment?.outputInputIds ?? [fallbackNodes[0]?.id ?? SOURCE_PORT_ID],
      selectedNodeId: selectedNode?.id ?? '',
      splitEnabled,
      splitPosition,
      grain: 0,
    }),
    [fallbackNodes, renderSegment, selectedNode, splitEnabled, splitPosition],
  );

  const totalDuration = useMemo(() => {
    const vSum = videoSegments.reduce((acc, s) => acc + Math.max(0.2, s.sourceOut - s.sourceIn), 0);
    const aMax = audioSegments.reduce((m, a) => Math.max(m, a.timelineStart + (a.sourceOut - a.sourceIn)), 0);
    return Math.max(0.5, vSum, aMax);
  }, [videoSegments, audioSegments]);

  useEffect(() => {
    if (selectedNode) {
      void syncGradeToRust(selectedNode.params, splitEnabled, splitPosition, 0);
    }
  }, [selectedNode, splitEnabled, splitPosition]);

  // Keep GPU 3D LUT texture synced to whichever custom .cube LUT is active on the current segment
  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    const lutNode =
      nodes.find((n) => n.enabled && n.params.lutPresetId === 100 && n.params.customLutId) ??
      (selectedNode?.params.lutPresetId === 100 ? selectedNode : undefined);
    const activeCustomLut = lutNode?.params.customLutId
      ? customLuts.find((l) => l.id === lutNode.params.customLutId) ?? null
      : null;
    renderer.setCustomLut(activeCustomLut);
  }, [customLuts, nodes, selectedNode]);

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

  const handleImportLutFile = async (file: File) => {
    setLutImportError(null);
    try {
      const text = await file.text();
      const parsed = parseLutFile(file.name, text);
      setCustomLuts((prev) => [...prev, parsed]);
      handleUpdateSelectedNodeParams({ lutPresetId: 100, customLutId: parsed.id, lutIntensity: 0.85 });
    } catch (err) {
      setLutImportError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleEyedropperPick = useCallback(
    (r: number, g: number, b: number) => {
      if (eyedropperMode === 'whiteBalance') {
        const temp = Math.max(-1, Math.min(1, (b - r) * 2.2));
        const tint = Math.max(-1, Math.min(1, (g - (r + b) * 0.5) * 2.4));
        handleUpdateSelectedNodeParams({
          temperature: Number(temp.toFixed(3)),
          tint: Number(tint.toFixed(3)),
        });
      } else if (eyedropperMode === 'qualifier') {
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const l = (maxC + minC) * 0.5;
        const d = maxC - minC;
        const s = d < 0.0001 ? 0 : d / (1 - Math.abs(2 * l - 1) + 0.0001);
        let h = 0;
        if (d >= 0.0001) {
          if (maxC === r) h = ((g - b) / d) % 6;
          else if (maxC === g) h = (b - r) / d + 2;
          else h = (r - g) / d + 4;
          h = ((h / 6) % 1 + 1) % 1;
        }
        handleUpdateSelectedNodeParams({
          qualEnabled: true,
          qualHueCenter: Number(h.toFixed(3)),
          qualHueWidth: 0.14,
          qualSatMin: Number(Math.max(0.04, s - 0.18).toFixed(3)),
          qualLumMin: Number(Math.max(0.02, l - 0.25).toFixed(3)),
          qualLumMax: Number(Math.min(0.99, l + 0.25).toFixed(3)),
        });
      }
      setEyedropperMode(null);
    },
    [eyedropperMode, handleUpdateSelectedNodeParams],
  );

  const mountClipToViewport = useCallback(
    (clip: ClipItem) => {
      if (activeClip?.id === clip.id) return;
      saveActiveClipWorkspace();

      setIsPlaying(false);
      setActiveClip(clip);

      const saved = clipWorkspacesRef.current[clip.id];
      if (saved) {
        setVideoSegments(structuredClone(saved.videoSegments));
        setAudioSegments(structuredClone(saved.audioSegments));
        setSelectedSegId(saved.selectedSegId);
        setSelectedAudioId(saved.selectedAudioId);
        setSelectedNodeId(saved.selectedNodeId);
        setPlayheadTime(saved.playheadTime);
        setUndoStack(structuredClone(saved.undoStack));
        setRedoStack(structuredClone(saved.redoStack));
      } else {
        const seg = makeInitialVideoSegment(clip);
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setSelectedAudioId(null);
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setPlayheadTime(0);
        setUndoStack([]);
        setRedoStack([]);
      }

      if (clip.isVideo && clip.srcUrl && hiddenVideoRef.current) {
        const video = hiddenVideoRef.current;
        video.onloadedmetadata = null;
        video.onloadeddata = null;
        video.oncanplay = null;
        video.src = clip.srcUrl;
        video.preload = 'auto';
        video.load();
        const showVid = () => setMediaEl(video);
        video.onloadedmetadata = () => {
          if (video.currentTime === 0) video.currentTime = 0.001;
          if (video.readyState >= 2) showVid();
        };
        video.onloadeddata = showVid;
        video.oncanplay = showVid;
      } else if (clip.srcUrl) {
        const img = new Image();
        img.src = clip.srcUrl;
        img.onload = () => setMediaEl(img);
      }
    },
    [activeClip?.id, saveActiveClipWorkspace],
  );

  const loadLocalFile = (file: File) => {
    const url = URL.createObjectURL(file);
    const isVid = file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name);

    if (isVid && hiddenVideoRef.current) {
      const video = hiddenVideoRef.current;
      video.onloadedmetadata = null;
      video.onloadeddata = null;
      video.oncanplay = null;
      video.src = url;
      video.preload = 'auto';
      video.muted = true;
      video.load();

      let initialized = false;
      const finalizeVideo = () => {
        if (initialized) return;
        initialized = true;
        saveActiveClipWorkspace();

        const dur = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10;
        const imported: ClipItem = {
          id: `local-${Date.now()}`,
          name: file.name,
          subtitle: 'Local Video',
          codec: `${video.videoWidth || 1920}×${video.videoHeight || 1080}`,
          fps: '24 fps',
          durationSec: dur,
          isVideo: true,
          srcUrl: url,
          palette: ['#1d2126', '#6e7782', '#e4e8ee'],
        };
        const seg = makeInitialVideoSegment(imported);
        setClips((prev) => [imported, ...prev]);
        setActiveClip(imported);
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setSelectedAudioId(null);
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadTime(0);
        setIsPlaying(false);
        setMediaEl(video);

        void extractVideoThumbnails(url, dur, 18).then((thumbs) => {
          if (thumbs.length > 0) {
            setVideoSegments((prev) =>
              prev.map((s) => (s.clipId === imported.id ? { ...s, thumbnails: thumbs } : s)),
            );
            const cached = clipWorkspacesRef.current[imported.id];
            if (cached) {
              cached.videoSegments = cached.videoSegments.map((s) =>
                s.clipId === imported.id ? { ...s, thumbnails: thumbs } : s,
              );
            }
          }
        });
      };

      video.onloadedmetadata = () => {
        if (video.currentTime === 0) video.currentTime = 0.001;
        if (video.readyState >= 2) finalizeVideo();
      };
      video.onloadeddata = finalizeVideo;
      video.oncanplay = finalizeVideo;
    } else {
      const img = new Image();
      img.src = url;
      img.onload = () => {
        saveActiveClipWorkspace();
        const imported: ClipItem = {
          id: `local-${Date.now()}`,
          name: file.name,
          subtitle: 'Still Image',
          codec: `${img.naturalWidth}×${img.naturalHeight}`,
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
        setSelectedAudioId(null);
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadTime(0);
        setIsPlaying(false);
      };
    }
  };

  // Insert node directly after `afterId` (supports `+` button on Start or any node!)
  const handleInsertAfterNode = (afterId: string, kind: NodeKind, worldX: number, worldY: number) => {
    if (!activeEditingSegment || activeEditingSegment.nodes.length >= MAX_GPU_NODES) return;
    const created = createNodeTemplate(kind, activeEditingSegment.nodes.length + 1, worldX, worldY, [afterId]);

    mutateActiveSegment((seg) => {
      const wasFeedingOutput = seg.outputInputIds.includes(afterId);
      const nextNodes = seg.nodes.map((n) => {
        // Rewire direct downstream nodes that took input from afterId if needed? Keep branches clean or insert inline:
        if (n.inputIds.includes(afterId) && !wasFeedingOutput) {
          return { ...n, inputIds: n.inputIds.map((id) => (id === afterId ? created.id : id)) };
        }
        return n;
      });
      nextNodes.push(created);

      const nextOutputs = wasFeedingOutput
        ? seg.outputInputIds.map((id) => (id === afterId ? created.id : id))
        : seg.outputInputIds;

      return { ...seg, nodes: nextNodes, outputInputIds: nextOutputs };
    });
    setSelectedNodeId(created.id);
  };

  const handleAddNodeFromStack = (kind: NodeKind) => {
    if (!activeEditingSegment || activeEditingSegment.nodes.length >= MAX_GPU_NODES) return;
    const lastId = activeEditingSegment.outputInputIds[0] ?? SOURCE_PORT_ID;
    const lastNode = activeEditingSegment.nodes.find((n) => n.id === lastId);
    const x = lastNode ? lastNode.x + 225 : 260;
    const y = lastNode ? lastNode.y : 120;
    handleInsertAfterNode(lastId, kind, x, y);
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

  // --- Guaranteed Non-Blank Still Frame Export via Native Save Dialog ---
  const handleExportImage = async (opts: ImageExportOptions) => {
    setExportError(null);
    setExportStatus(null);
    if (!mediaEl || !rendererRef.current) {
      setExportError('请先导入视频或图片后再导出。');
      return;
    }

    try {
      const w = mediaEl instanceof HTMLVideoElement ? mediaEl.videoWidth || 1280 : mediaEl.naturalWidth || 1280;
      const h = mediaEl instanceof HTMLVideoElement ? mediaEl.videoHeight || 720 : mediaEl.naturalHeight || 720;
      const blob = await rendererRef.current.captureGradedBlob(mediaEl, w, h, scene, opts.mimeType, opts.quality);
      if (!blob) {
        setExportError('画面采集失败，请确认视频/图片已正常加载。');
        return;
      }
      const baseName = (activeClip?.name ?? 'AETHER_frame').replace(/\.[^.]+$/, '');
      const savedPath = await saveBlobNativeOrBrowser(
        blob,
        `${baseName}_graded.${opts.extension}`,
        `${opts.extension.toUpperCase()} Image`,
        [opts.extension],
      );
      if (savedPath) setExportStatus(`已成功保存静帧至：${savedPath}`);
    } catch (err) {
      setExportError(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  // --- High-Quality Multi-Format Video Export ---
  const handleExportVideo = async (opts: VideoExportOptions) => {
    setExportError(null);
    setExportStatus(null);
    const canvas = viewportCanvasRef.current;
    if (!canvas || !(mediaEl instanceof HTMLVideoElement)) {
      setExportError('请先导入视频后再导出成片。');
      return;
    }

    setExportProgress(1);
    setIsPlaying(false);
    setPlayheadTime(0);

    try {
      const stream = canvas.captureStream(opts.fps);
      const chunks: Blob[] = [];
      const recorder = new MediaRecorder(stream, {
        mimeType: opts.mimeType,
        videoBitsPerSecond: opts.bitrateMbps * 1_000_000,
      });

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const recordingDone = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: opts.mimeType }));
        };
      });

      recorder.start(200);
      setIsPlaying(true);

      const durMs = Math.max(500, totalDuration * 1000);
      const startAt = performance.now();

      await new Promise<void>((resolve) => {
        const timer = window.setInterval(() => {
          const elapsed = performance.now() - startAt;
          const pct = Math.min(98, (elapsed / durMs) * 100);
          setExportProgress(pct);
          if (elapsed >= durMs) {
            window.clearInterval(timer);
            resolve();
          }
        }, 100);
      });

      setIsPlaying(false);
      recorder.stop();
      const recordedBlob = await recordingDone;
      setExportProgress(99);

      const baseName = (activeClip?.name ?? 'AETHER_render').replace(/\.[^.]+$/, '');
      const savedPath = opts.needsFfmpeg
        ? await saveAndTranscodeVideo(
            recordedBlob,
            `${baseName}_graded.${opts.extension}`,
            opts.filterName,
            [opts.extension],
            opts.formatId,
            opts.bitrateMbps,
          )
        : await saveBlobNativeOrBrowser(
            recordedBlob,
            `${baseName}_graded.${opts.extension}`,
            opts.filterName,
            [opts.extension],
          );

      setExportProgress(100);
      if (savedPath) {
        setExportStatus(`高画质视频已导出保存至：${savedPath}`);
      } else {
        setExportProgress(null);
      }
    } catch (err) {
      setIsPlaying(false);
      setExportProgress(null);
      setExportError(`视频导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const handleExportCubeLut = async (size: 17 | 33) => {
    setExportError(null);
    setExportStatus(null);
    try {
      const plan = compileDagPlan(nodes, outputInputIds);
      const ordered = plan.steps.map((s) => s.node).filter((n) => n.enabled);
      const title = activeClip?.name ?? 'AETHER_Grade';
      const lines = ['# Generated by AETHER Studio', `TITLE "${title}"`, `LUT_3D_SIZE ${size}`, ''];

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
      const savedPath = await saveBlobNativeOrBrowser(
        blob,
        `${title.replace(/\.[^.]+$/, '')}_grade.cube`,
        '3D LUT File',
        ['cube'],
      );
      if (savedPath) setExportStatus(`已导出 .cube LUT 至：${savedPath}`);
    } catch (err) {
      setExportError(`导出失败：${err instanceof Error ? err.message : String(err)}`);
    }
  };

  return (
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column' }}>
      <video
        ref={hiddenVideoRef}
        playsInline
        preload="auto"
        style={{ position: 'fixed', width: 2, height: 2, opacity: 0.001, pointerEvents: 'none', left: -10, top: -10 }}
      />

      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) loadLocalFile(f);
          e.target.value = '';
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
          const resetNodes = createDefaultNodes();
          const resetOuts = [resetNodes[0]?.id ?? SOURCE_PORT_ID];
          mutateActiveSegment((seg) => ({ ...seg, nodes: resetNodes, outputInputIds: resetOuts }));
          setSelectedNodeId(resetNodes[0]?.id ?? '');
        }}
        onImportMedia={() => fileInputRef.current?.click()}
        onOpenExport={() => {
          setExportError(null);
          setExportStatus(null);
          setExportProgress(null);
          setExportOpen(true);
        }}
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
          activeClipId={activeClip?.id ?? null}
          onSelectClip={mountClipToViewport}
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
            eyedropperMode={eyedropperMode}
            onEyedropperPick={handleEyedropperPick}
            onCancelEyedropper={() => setEyedropperMode(null)}
            onTogglePlay={() => setIsPlaying((p) => !p)}
            onSeekZero={() => handleSeek(0)}
            onSplitChange={setSplitPosition}
            onMaskTransform={handleUpdateSelectedNodeParams}
            onPolygonVertexMove={(idx, x, y) => {
              if (!selectedNode) return;
              const nextPoly = selectedNode.params.maskPolygon.map((pt, i) =>
                i === idx ? ([x, y] as [number, number]) : pt,
              );
              handleUpdateSelectedNodeParams({ maskPolygon: nextPoly });
            }}
            onDropFile={loadLocalFile}
            onImportMedia={() => fileInputRef.current?.click()}
            onBackendReady={setBackend}
            onScopesUpdate={setScopes}
            canvasRefExternal={viewportCanvasRef}
            rendererRefExternal={rendererRef}
          />

          <AnimatePresence>
            {nodeGraphOpen && (
              <NodeGraphDock
                nodes={nodes}
                outputInputIds={outputInputIds}
                selectedNodeId={selectedNode?.id ?? ''}
                onClose={() => setNodeGraphOpen(false)}
                onSelectNode={setSelectedNodeId}
                onInsertAfterNode={handleInsertAfterNode}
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
                sourceTotalDuration={activeClip?.durationSec ?? 5}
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
          onAddNode={handleAddNodeFromStack}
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
        customLuts={customLuts}
        eyedropperMode={eyedropperMode}
        onSetEyedropper={setEyedropperMode}
        onImportLutFile={handleImportLutFile}
        lutImportError={lutImportError}
        onUpdateNodeParams={handleUpdateSelectedNodeParams}
      />

      <ExportModal
        open={exportOpen}
        hasVideo={mediaEl instanceof HTMLVideoElement}
        hasMedia={Boolean(mediaEl)}
        progress={exportProgress}
        statusMsg={exportStatus}
        errorMsg={exportError}
        onClose={() => setExportOpen(false)}
        onExportVideo={handleExportVideo}
        onExportImage={handleExportImage}
        onExportLut={handleExportCubeLut}
      />
    </div>
  );
};

export default App;
