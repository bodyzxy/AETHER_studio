import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence } from 'motion/react';
import { TopGlassBar } from './components/TopGlassBar';
import { LeftClipLookRail } from './components/LeftClipLookRail';
import { CinemaViewport } from './components/CinemaViewport';
import { RightTelemetryStack } from './components/RightTelemetryStack';
import { BottomCommandDock } from './components/BottomCommandDock';
import { NodeGraphDock } from './components/NodeGraphDock';
import { NEW_SUBTRACK_TARGET, TimelineTrack } from './components/TimelineTrack';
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
  getSegmentTimelineDuration,
  interpolateKeyframes,
  type AudioSegment,
  type ClipItem,
  type EyedropperMode,
  type GradeKeyframe,
  type GradeNode,
  type GradeSceneState,
  type NodeGradeParams,
  type NodeKind,
  type TimelineTrackMeta,
  type ToolDockTab,
  type TransitionKind,
  type VideoSegment,
} from './types/grading';
import { GpuGradingRenderer, type ActiveBackend, type ScopeTelemetry } from './engine/webgpuPipeline';
import {
  saveAndTranscodeVideo,
  saveBlobNativeOrBrowser,
  syncGradeToRust,
} from './engine/tauriBridge';

interface HistorySnapshot {
  tracks: TimelineTrackMeta[];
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

function createDefaultTracks(): TimelineTrackMeta[] {
  return [
    { id: 'vtrack-1', name: '主视频 V1', kind: 'video', isMain: true, visible: true, muted: false },
    { id: 'atrack-1', name: '音频轨 A1', kind: 'audio', visible: true, muted: false },
  ];
}

function makeInitialVideoSegment(clip: ClipItem, trackId = 'vtrack-1', timelineStart = 0, thumbs?: string[]): VideoSegment {
  const initialNodes = clip.defaultNodes ? structuredClone(clip.defaultNodes) : createDefaultNodes();
  const initialOuts = clip.defaultOutputInputs ?? [initialNodes[initialNodes.length - 1]?.id ?? SOURCE_PORT_ID];
  const dur = Math.max(0.5, clip.durationSec);
  return {
    id: `vseg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
    trackId,
    clipId: clip.id,
    name: clip.name,
    srcUrl: clip.srcUrl,
    isVideo: clip.isVideo,
    timelineStart,
    maxSourceDuration: dur,
    sourceIn: 0,
    sourceOut: dur,
    playbackRate: 1,
    audioDetached: false,
    muted: false,
    volume: 1,
    fadeInSec: 0,
    fadeOutSec: 0,
    transitionIn: { kind: 'none', durationSec: 0.6 },
    keyframes: [],
    palette: clip.palette,
    waveform: [0.4, 0.7, 0.5, 0.85, 0.6, 0.45, 0.75, 0.9, 0.55, 0.4, 0.65, 0.8, 0.5, 0.7, 0.6, 0.4, 0.75, 0.5],
    thumbnails: thumbs ?? (clip.srcUrl && !clip.isVideo ? [clip.srcUrl] : undefined),
    nodes: initialNodes,
    outputInputIds: initialOuts,
  };
}

const TRANSITION_CODE: Record<TransitionKind, number> = {
  none: 0,
  dissolve: 1,
  dipBlack: 2,
  dipWhite: 3,
};

function computeFadeMultiplier(localTime: number, totalDur: number, fadeIn: number, fadeOut: number): number {
  let mul = 1;
  if (fadeIn > 0.01 && localTime < fadeIn) {
    mul *= Math.max(0, localTime / fadeIn);
  }
  const rem = totalDur - localTime;
  if (fadeOut > 0.01 && rem < fadeOut) {
    mul *= Math.max(0, rem / fadeOut);
  }
  return Math.max(0, Math.min(1, mul));
}

export const App: React.FC = () => {
  const [clips, setClips] = useState<ClipItem[]>([]);
  const [activeClip, setActiveClip] = useState<ClipItem | null>(null);

  const [tracks, setTracks] = useState<TimelineTrackMeta[]>(createDefaultTracks);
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

  const [exportOpen, setExportOpen] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number | null>(null);
  const [exportStatus, setExportStatus] = useState<string | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [customLuts, setCustomLuts] = useState<ParsedCubeLut[]>([]);
  const [lutImportError, setLutImportError] = useState<string | null>(null);
  const [eyedropperMode, setEyedropperMode] = useState<EyedropperMode>(null);

  const [playheadTime, setPlayheadTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [poolTick, setPoolTick] = useState<number>(0); // Triggers re-evaluation when a pooled video finishes decoding

  const scopeListenerRef = useRef<((s: ScopeTelemetry | null) => void) | null>(null);
  const lastScopeRef = useRef<ScopeTelemetry | null>(null);
  const handleScopesFrame = useCallback((s: ScopeTelemetry | null) => {
    lastScopeRef.current = s;
    scopeListenerRef.current?.(s);
  }, []);
  const registerScopeListener = useCallback((fn: ((s: ScopeTelemetry | null) => void) | null) => {
    scopeListenerRef.current = fn;
    if (fn && lastScopeRef.current) fn(lastScopeRef.current);
  }, []);

  const playheadRef = useRef<number>(0);
  if (!isPlaying) playheadRef.current = playheadTime;
  const manualSeekTokenRef = useRef<number>(0);
  const totalDurationRef = useRef<number>(5);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);
  const videoPoolContainerRef = useRef<HTMLDivElement | null>(null);
  const mediaPoolRef = useRef<Map<string, HTMLVideoElement | HTMLImageElement>>(new Map());
  const thumbCacheRef = useRef<Map<string, string[]>>(new Map());
  const detachedAudioElRef = useRef<HTMLAudioElement | null>(null);
  const clipWorkspacesRef = useRef<Record<string, ClipWorkspaceState>>({});

  // Register a video or image into the DOM-mounted media pool so V1, V2, V3 can play distinct files cleanly
  const ensureMediaLoaded = useCallback((url: string, isVid: boolean, onReady?: (el: HTMLVideoElement | HTMLImageElement, dur: number, w: number, h: number) => void) => {
    const existing = mediaPoolRef.current.get(url);
    if (existing) {
      if (existing instanceof HTMLVideoElement) {
        if (existing.readyState >= 2) {
          onReady?.(existing, existing.duration || 10, existing.videoWidth || 1920, existing.videoHeight || 1080);
        } else if (onReady) {
          const handleReady = () => {
            existing.removeEventListener('loadeddata', handleReady);
            existing.removeEventListener('canplay', handleReady);
            setPoolTick((t) => t + 1);
            onReady(existing, Number.isFinite(existing.duration) && existing.duration > 0 ? existing.duration : 10, existing.videoWidth || 1920, existing.videoHeight || 1080);
          };
          existing.addEventListener('loadeddata', handleReady);
          existing.addEventListener('canplay', handleReady);
        }
        return;
      }
      if (existing instanceof HTMLImageElement) {
        if (existing.complete) {
          onReady?.(existing, 5, existing.naturalWidth || 1280, existing.naturalHeight || 720);
        } else if (onReady) {
          existing.addEventListener('load', () => {
            setPoolTick((t) => t + 1);
            onReady(existing, 5, existing.naturalWidth || 1280, existing.naturalHeight || 720);
          }, { once: true });
        }
        return;
      }
    }

    if (isVid) {
      const video = document.createElement('video');
      video.src = url;
      video.preload = 'auto';
      video.playsInline = true;
      video.muted = true;
      video.style.cssText = 'width:16px;height:16px;opacity:0.01;pointer-events:none;';
      videoPoolContainerRef.current?.appendChild(video);
      mediaPoolRef.current.set(url, video);

      let fired = false;
      const done = () => {
        if (fired) return;
        fired = true;
        setPoolTick((t) => t + 1);
        onReady?.(video, Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 10, video.videoWidth || 1920, video.videoHeight || 1080);
      };
      video.onloadedmetadata = () => {
        if (video.currentTime === 0) video.currentTime = 0.001;
        if (video.readyState >= 2) done();
      };
      video.onloadeddata = done;
      video.oncanplay = done;
      video.load();
    } else {
      const img = new Image();
      img.src = url;
      mediaPoolRef.current.set(url, img);
      img.onload = () => {
        setPoolTick((t) => t + 1);
        onReady?.(img, 5, img.naturalWidth || 1280, img.naturalHeight || 720);
      };
    }
  }, []);

  const saveActiveClipWorkspace = useCallback(() => {
    if (!activeClip) return;
    clipWorkspacesRef.current[activeClip.id] = {
      tracks: structuredClone(tracks),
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
    tracks,
    undoStack,
    videoSegments,
  ]);

  const pushHistory = useCallback(
    (throttleMs = 0) => {
      const now = Date.now();
      if (throttleMs > 0 && now - lastDragCommitRef.current < throttleMs) return;
      lastDragCommitRef.current = now;
      const snap: HistorySnapshot = {
        tracks: structuredClone(tracks),
        videoSegments: structuredClone(videoSegments),
        audioSegments: structuredClone(audioSegments),
        selectedSegId,
        selectedAudioId,
      };
      setUndoStack((prev) => [...prev.slice(-39), snap]);
      setRedoStack([]);
    },
    [audioSegments, selectedAudioId, selectedSegId, tracks, videoSegments],
  );

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    const currentSnap: HistorySnapshot = {
      tracks: structuredClone(tracks),
      videoSegments: structuredClone(videoSegments),
      audioSegments: structuredClone(audioSegments),
      selectedSegId,
      selectedAudioId,
    };
    setUndoStack((prev) => prev.slice(0, -1));
    setRedoStack((prev) => [...prev, currentSnap]);
    setTracks(last.tracks);
    setVideoSegments(last.videoSegments);
    setAudioSegments(last.audioSegments);
    setSelectedSegId(last.selectedSegId);
    setSelectedAudioId(last.selectedAudioId);
  }, [audioSegments, selectedAudioId, selectedSegId, tracks, undoStack, videoSegments]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const nextSnap = redoStack[redoStack.length - 1];
    const currentSnap: HistorySnapshot = {
      tracks: structuredClone(tracks),
      videoSegments: structuredClone(videoSegments),
      audioSegments: structuredClone(audioSegments),
      selectedSegId,
      selectedAudioId,
    };
    setRedoStack((prev) => prev.slice(0, -1));
    setUndoStack((prev) => [...prev, currentSnap]);
    setTracks(nextSnap.tracks);
    setVideoSegments(nextSnap.videoSegments);
    setAudioSegments(nextSnap.audioSegments);
    setSelectedSegId(nextSnap.selectedSegId);
    setSelectedAudioId(nextSnap.selectedAudioId);
  }, [audioSegments, redoStack, selectedAudioId, selectedSegId, tracks, videoSegments]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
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

  const activeVisualState = useMemo(() => {
    const videoTracks = tracks.filter((t) => t.kind === 'video');
    const mainTrack = videoTracks.find((t) => t.isMain);

    // Topmost visible overlay track wins at playheadTime
    for (let i = 0; i < videoTracks.length; i++) {
      const tr = videoTracks[i];
      if (tr.isMain || !tr.visible) continue;
      for (const seg of videoSegments) {
        if (seg.trackId !== tr.id) continue;
        const dur = getSegmentTimelineDuration(seg);
        if (playheadTime >= seg.timelineStart && playheadTime <= seg.timelineStart + dur) {
          return { seg, track: tr, localTime: playheadTime - seg.timelineStart, segDur: dur, segTimelineStart: seg.timelineStart };
        }
      }
    }

    if (mainTrack) {
      let acc = 0;
      for (const seg of videoSegments) {
        if (seg.trackId !== mainTrack.id) continue;
        const dur = getSegmentTimelineDuration(seg);
        if (playheadTime >= acc && playheadTime <= acc + dur) {
          return { seg, track: mainTrack, localTime: playheadTime - acc, segDur: dur, segTimelineStart: acc };
        }
        acc += dur;
      }
    }

    const first = videoSegments[0];
    return first
      ? {
          seg: first,
          track: tracks.find((t) => t.id === first.trackId) ?? mainTrack,
          localTime: 0,
          segDur: getSegmentTimelineDuration(first),
          segTimelineStart: first.trackId === mainTrack?.id ? 0 : first.timelineStart,
        }
      : null;
  }, [playheadTime, tracks, videoSegments]);

  // Resolve the live mediaElement (HTMLVideoElement or HTMLImageElement) for the active segment's srcUrl!
  const mediaEl = useMemo(() => {
    void poolTick;
    const url = activeVisualState?.seg?.srcUrl ?? activeClip?.srcUrl;
    if (!url) return null;
    return mediaPoolRef.current.get(url) ?? null;
  }, [activeClip?.srcUrl, activeVisualState?.seg?.srcUrl, poolTick]);

  const activeEditingSegment = useMemo(() => {
    if (isPlaying && activeVisualState?.seg) return activeVisualState.seg;
    return videoSegments.find((s) => s.id === selectedSegId) ?? activeVisualState?.seg ?? videoSegments[0];
  }, [activeVisualState, isPlaying, selectedSegId, videoSegments]);

  const nodes = activeEditingSegment?.nodes ?? fallbackNodes;
  const outputInputIds = activeEditingSegment?.outputInputIds ?? [fallbackNodes[0]?.id ?? SOURCE_PORT_ID];

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? nodes[0],
    [nodes, selectedNodeId],
  );

  const renderSeg = activeVisualState?.seg ?? activeEditingSegment;
  const renderTrackVisible = activeVisualState?.track ? activeVisualState.track.visible : true;
  const rawLocalTime = activeVisualState?.localTime ?? 0;
  const needsTimeVaryingScene = Boolean(
    renderSeg &&
      (renderSeg.keyframes.length > 0 ||
        (renderSeg.transitionIn.kind !== 'none' && rawLocalTime < renderSeg.transitionIn.durationSec)),
  );
  const sceneTime = needsTimeVaryingScene ? rawLocalTime : -1;
  const effectiveSelectedNodeId = selectedNode?.id ?? '';

  const scene: GradeSceneState = useMemo(() => {
    const localTime = sceneTime >= 0 ? sceneTime : 0;
    const baseNodes = renderSeg?.nodes ?? fallbackNodes;
    const baseOuts = renderSeg?.outputInputIds ?? [fallbackNodes[0]?.id ?? SOURCE_PORT_ID];

    const kfValues = renderSeg && sceneTime >= 0 ? interpolateKeyframes(renderSeg.keyframes, localTime) : null;
    const animatedNodes = kfValues
      ? baseNodes.map((n, idx) =>
          idx === 0 || n.id === selectedNodeId
            ? { ...n, params: { ...n.params, ...kfValues } }
            : n,
        )
      : baseNodes;

    let trType = 0;
    let trProg = 1;
    if (!renderTrackVisible) {
      trType = 2;
      trProg = 0;
    } else if (renderSeg && sceneTime >= 0 && renderSeg.transitionIn.kind !== 'none' && localTime < renderSeg.transitionIn.durationSec) {
      trType = TRANSITION_CODE[renderSeg.transitionIn.kind];
      trProg = Math.max(0, Math.min(1, localTime / Math.max(0.05, renderSeg.transitionIn.durationSec)));
    }

    return {
      nodes: animatedNodes,
      outputInputIds: baseOuts,
      selectedNodeId: effectiveSelectedNodeId,
      splitEnabled,
      splitPosition,
      grain: 0,
      transitionType: trType,
      transitionProgress: trProg,
    };
  }, [effectiveSelectedNodeId, fallbackNodes, renderSeg, renderTrackVisible, sceneTime, selectedNodeId, splitEnabled, splitPosition]);

  const totalDuration = useMemo(() => {
    const mainTrack = tracks.find((t) => t.kind === 'video' && t.isMain);
    const vMain = videoSegments
      .filter((s) => s.trackId === mainTrack?.id)
      .reduce((acc, s) => acc + getSegmentTimelineDuration(s), 0);
    const vSubMax = videoSegments
      .filter((s) => s.trackId !== mainTrack?.id)
      .reduce((m, s) => Math.max(m, s.timelineStart + getSegmentTimelineDuration(s)), 0);
    const aMax = audioSegments.reduce(
      (m, a) => Math.max(m, a.timelineStart + (a.sourceOut - a.sourceIn) / Math.max(0.25, a.playbackRate)),
      0,
    );
    return Math.max(0.5, vMain, vSubMax, aMax);
  }, [audioSegments, tracks, videoSegments]);

  totalDurationRef.current = totalDuration;
  const activeVisualRef = useRef(activeVisualState);
  activeVisualRef.current = activeVisualState;
  const mediaElRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  mediaElRef.current = mediaEl;
  const latestSceneRef = useRef<GradeSceneState>(scene);
  latestSceneRef.current = scene;

  const activeCustomLut = useMemo(() => {
    const sel = scene.nodes.find((n) => n.id === scene.selectedNodeId);
    const lutNode =
      (sel?.enabled && sel.params.lutPresetId === 100 && sel.params.customLutId ? sel : undefined) ??
      scene.nodes.find((n) => n.enabled && n.params.lutPresetId === 100 && n.params.customLutId);
    if (!lutNode?.params.customLutId) return null;
    return customLuts.find((l) => l.id === lutNode.params.customLutId) ?? null;
  }, [customLuts, scene.nodes, scene.selectedNodeId]);
  const latestCustomLutRef = useRef<ParsedCubeLut | null>(activeCustomLut);
  latestCustomLutRef.current = activeCustomLut;

  useEffect(() => {
    if (!selectedNode) return;
    const timer = window.setTimeout(() => {
      void syncGradeToRust(selectedNode.params, splitEnabled, splitPosition, 0);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [selectedNode, splitEnabled, splitPosition]);

  useEffect(() => {
    const renderer = rendererRef.current;
    if (!renderer) return;
    renderer.setCustomLut(activeCustomLut);
  }, [activeCustomLut]);

  const lastAppliedSegIdRef = useRef<string | null>(null);
  const lastAppliedSeekTokenRef = useRef<number>(-1);

  useEffect(() => {
    if (!isPlaying) {
      mediaPoolRef.current.forEach((el) => {
        if (el instanceof HTMLVideoElement && !el.paused) el.pause();
      });
      if (detachedAudioElRef.current && !detachedAudioElRef.current.paused) detachedAudioElRef.current.pause();
      return;
    }

    let last = performance.now();
    let lastUiSync = last;
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const vs = activeVisualRef.current;
      const el = mediaElRef.current;
      const durTotal = totalDurationRef.current;

      if (el instanceof HTMLVideoElement && vs && !el.paused && el.readyState >= 2) {
        const speed = Math.max(0.25, vs.seg.playbackRate || 1);
        const derivedTime = vs.segTimelineStart + Math.max(0, el.currentTime - vs.seg.sourceIn) / speed;
        const fadeMul = computeFadeMultiplier(
          Math.max(0, derivedTime - vs.segTimelineStart),
          vs.segDur,
          vs.seg.fadeInSec,
          vs.seg.fadeOutSec,
        );
        const targetVol = Math.max(0, Math.min(1, vs.seg.volume * fadeMul));
        if (Math.abs(el.volume - targetVol) > 0.02) el.volume = targetVol;

        if (el.ended || el.currentTime >= vs.seg.sourceOut - 0.02) {
          const segEnd = vs.segTimelineStart + vs.segDur;
          if (segEnd >= durTotal - 0.05) {
            playheadRef.current = durTotal;
            manualSeekTokenRef.current += 1;
            lastUiSync = now;
            setPlayheadTime(durTotal);
            setIsPlaying(false);
            return;
          }
          const nextPos = segEnd + 0.015;
          playheadRef.current = nextPos;
          manualSeekTokenRef.current += 1;
          lastUiSync = now;
          setPlayheadTime(nextPos);
        } else {
          playheadRef.current = derivedTime;
          if (now - lastUiSync >= 80) {
            lastUiSync = now;
            setPlayheadTime(derivedTime);
          }
        }
      } else {
        const nextPos = playheadRef.current + dt;
        if (nextPos >= durTotal) {
          playheadRef.current = durTotal;
          manualSeekTokenRef.current += 1;
          lastUiSync = now;
          setPlayheadTime(durTotal);
          setIsPlaying(false);
          return;
        } else {
          playheadRef.current = nextPos;
          if (now - lastUiSync >= 80) {
            lastUiSync = now;
            setPlayheadTime(nextPos);
          }
        }
      }

      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [isPlaying]);

  // Sync active pooled <video> element + pause inactive ones (hardware video drives clock during playback)
  useEffect(() => {
    mediaPoolRef.current.forEach((el) => {
      if (el instanceof HTMLVideoElement && el !== mediaEl && !el.paused) {
        el.pause();
      }
    });

    if (!(mediaEl instanceof HTMLVideoElement) || !activeVisualState) return;
    const { seg, track, localTime, segDur } = activeVisualState;
    const speed = Math.max(0.25, seg.playbackRate || 1);
    const sourceTime = Math.min(seg.sourceOut, seg.sourceIn + localTime * speed);

    const fadeMul = computeFadeMultiplier(localTime, segDur, seg.fadeInSec, seg.fadeOutSec);
    mediaEl.muted = seg.muted || seg.audioDetached || Boolean(track?.muted);
    mediaEl.volume = Math.max(0, Math.min(1, seg.volume * fadeMul));
    if (Math.abs(mediaEl.playbackRate - speed) > 0.01) mediaEl.playbackRate = speed;

    const segChanged = lastAppliedSegIdRef.current !== seg.id;
    const manualSought = lastAppliedSeekTokenRef.current !== manualSeekTokenRef.current;

    if (!isPlaying) {
      if (Math.abs(mediaEl.currentTime - sourceTime) > 0.015) {
        mediaEl.currentTime = sourceTime;
      }
      lastAppliedSegIdRef.current = seg.id;
      lastAppliedSeekTokenRef.current = manualSeekTokenRef.current;
    } else {
      if (segChanged || manualSought) {
        if (Math.abs(mediaEl.currentTime - sourceTime) > 0.04) {
          mediaEl.currentTime = sourceTime;
        }
        lastAppliedSegIdRef.current = seg.id;
        lastAppliedSeekTokenRef.current = manualSeekTokenRef.current;
      }
      if (mediaEl.paused) {
        void mediaEl.play().catch(() => {});
      }
    }
  }, [activeVisualState, isPlaying, mediaEl]);

  useEffect(() => {
    const activeAudio = audioSegments.find((a) => {
      const dur = (a.sourceOut - a.sourceIn) / Math.max(0.25, a.playbackRate);
      return playheadTime >= a.timelineStart && playheadTime <= a.timelineStart + dur;
    });
    if (!activeAudio || !activeAudio.srcUrl) {
      if (detachedAudioElRef.current && !detachedAudioElRef.current.paused) {
        detachedAudioElRef.current.pause();
      }
      return;
    }
    if (!detachedAudioElRef.current) detachedAudioElRef.current = new Audio();
    const audEl = detachedAudioElRef.current;
    if (audEl.src !== activeAudio.srcUrl) audEl.src = activeAudio.srcUrl;

    const aTrack = tracks.find((t) => t.id === activeAudio.trackId);
    const localTime = playheadTime - activeAudio.timelineStart;
    const dur = Math.max(0.2, (activeAudio.sourceOut - activeAudio.sourceIn) / Math.max(0.25, activeAudio.playbackRate));
    const fadeMul = computeFadeMultiplier(localTime, dur, activeAudio.fadeInSec, activeAudio.fadeOutSec);

    audEl.muted = activeAudio.muted || Boolean(aTrack?.muted);
    audEl.volume = Math.max(0, Math.min(1, activeAudio.volume * fadeMul));
    const targetTime = activeAudio.sourceIn + localTime * activeAudio.playbackRate;
    if (Math.abs(audEl.currentTime - targetTime) > (isPlaying ? 0.55 : 0.03)) {
      audEl.currentTime = targetTime;
    }
    if (isPlaying && audEl.paused) {
      void audEl.play().catch(() => {});
    }
  }, [audioSegments, isPlaying, playheadTime, tracks]);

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
      if (activeClip?.id === clip.id && activeVisualState?.seg?.srcUrl === clip.srcUrl) return;
      saveActiveClipWorkspace();

      setIsPlaying(false);
      setActiveClip(clip);
      lastAppliedSegIdRef.current = '';
      manualSeekTokenRef.current += 1;

      const saved = clipWorkspacesRef.current[clip.id];
      if (saved) {
        setTracks(structuredClone(saved.tracks));
        setVideoSegments(structuredClone(saved.videoSegments));
        setAudioSegments(structuredClone(saved.audioSegments));
        setSelectedSegId(saved.selectedSegId);
        setSelectedAudioId(saved.selectedAudioId);
        setSelectedNodeId(saved.selectedNodeId);
        setPlayheadTime(saved.playheadTime);
        setUndoStack(structuredClone(saved.undoStack));
        setRedoStack(structuredClone(saved.redoStack));
        saved.videoSegments.forEach((s) => {
          if (s.srcUrl) ensureMediaLoaded(s.srcUrl, s.isVideo);
        });
      } else {
        const cachedThumbs = clip.srcUrl ? thumbCacheRef.current.get(clip.srcUrl) : undefined;
        const seg = makeInitialVideoSegment(clip, 'vtrack-1', 0, cachedThumbs);
        setTracks(createDefaultTracks());
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setSelectedAudioId(null);
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setPlayheadTime(0);
        setUndoStack([]);
        setRedoStack([]);
        if (clip.srcUrl) ensureMediaLoaded(clip.srcUrl, clip.isVideo);
      }
    },
    [activeClip?.id, activeVisualState?.seg?.srcUrl, ensureMediaLoaded, saveActiveClipWorkspace],
  );

  const populateSegmentThumbnails = useCallback((url: string, dur: number) => {
    void extractVideoThumbnails(url, dur, 12, (firstThumb) => {
      setClips((prev) =>
        prev.map((c) => (c.srcUrl === url && !c.thumbnailUrl ? { ...c, thumbnailUrl: firstThumb } : c)),
      );
    }).then((thumbs) => {
      if (thumbs.length === 0) return;
      thumbCacheRef.current.set(url, thumbs);
      setClips((prev) =>
        prev.map((c) => (c.srcUrl === url && !c.thumbnailUrl ? { ...c, thumbnailUrl: thumbs[0] } : c)),
      );
      setVideoSegments((prev) =>
        prev.map((s) => (s.srcUrl === url ? { ...s, thumbnails: thumbs } : s)),
      );
      Object.values(clipWorkspacesRef.current).forEach((ws) => {
        ws.videoSegments = ws.videoSegments.map((s) =>
          s.srcUrl === url ? { ...s, thumbnails: thumbs } : s,
        );
      });
    });
  }, []);

  const loadLocalFile = (file: File, activate = true) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|aac|ogg|flac|m4a)$/i.test(file.name);
    const isVid = !isAudio && (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name));

    if (isAudio) {
      const aud = new Audio(url);
      aud.onloadedmetadata = () => {
        const dur = Number.isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 10;
        const firstAudioTrack = tracks.find((t) => t.kind === 'audio')?.id ?? 'atrack-1';
        const seg: AudioSegment = {
          id: `aud-${Date.now()}`,
          trackId: firstAudioTrack,
          name: file.name,
          srcUrl: url,
          timelineStart: Number(playheadTime.toFixed(2)),
          maxSourceDuration: dur,
          sourceIn: 0,
          sourceOut: dur,
          playbackRate: 1,
          muted: false,
          volume: 1,
          fadeInSec: 0,
          fadeOutSec: 0,
          waveform: [0.45, 0.75, 0.55, 0.9, 0.65, 0.5, 0.8, 0.85, 0.6, 0.45, 0.7, 0.8, 0.55, 0.75, 0.65, 0.45],
        };
        pushHistory();
        setAudioSegments((prev) => [...prev, seg]);
        setSelectedAudioId(seg.id);
        setTimelineOpen(true);
      };
      return;
    }

    ensureMediaLoaded(url, isVid, (_el, dur, w, h) => {
      const imported: ClipItem = {
        id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: file.name,
        subtitle: isVid ? 'Local Video' : 'Still Image',
        codec: `${w}×${h}`,
        fps: isVid ? '24 fps' : 'STILL',
        durationSec: dur,
        isVideo: isVid,
        srcUrl: url,
        palette: ['#1d2126', '#6e7782', '#e4e8ee'],
      };
      const seg = makeInitialVideoSegment(imported);
      setClips((prev) => [imported, ...prev]);

      if (activate) {
        saveActiveClipWorkspace();
        setActiveClip(imported);
        setTracks(createDefaultTracks());
        setVideoSegments([seg]);
        setSelectedSegId(seg.id);
        setSelectedAudioId(null);
        setSelectedNodeId(seg.nodes[0]?.id ?? '');
        setAudioSegments([]);
        setUndoStack([]);
        setRedoStack([]);
        setPlayheadTime(0);
        setIsPlaying(false);
      } else {
        clipWorkspacesRef.current[imported.id] = {
          tracks: createDefaultTracks(),
          videoSegments: [seg],
          audioSegments: [],
          selectedSegId: seg.id,
          selectedAudioId: null,
          selectedNodeId: seg.nodes[0]?.id ?? '',
          playheadTime: 0,
          undoStack: [],
          redoStack: [],
        };
      }

      if (isVid) populateSegmentThumbnails(url, dur);
    });
  };

  // --- Direct File / Media-Rail Clip Drop onto ANY Track ---
  const handleDropExternalFileToTrack = (file: File, targetTrackId: string, atTime: number) => {
    const url = URL.createObjectURL(file);
    const isAudio = file.type.startsWith('audio/') || /\.(mp3|wav|aac|ogg|flac|m4a)$/i.test(file.name);
    const isVid = !isAudio && (file.type.startsWith('video/') || /\.(mp4|mov|webm|m4v|mkv)$/i.test(file.name));

    const targetTrack = tracks.find((t) => t.id === targetTrackId);
    if (isAudio || targetTrack?.kind === 'audio') {
      const aud = new Audio(url);
      aud.onloadedmetadata = () => {
        pushHistory();
        const dur = Number.isFinite(aud.duration) && aud.duration > 0 ? aud.duration : 10;
        const resolvedAudioTrackId =
          targetTrack?.kind === 'audio' ? targetTrack.id : tracks.find((t) => t.kind === 'audio')?.id ?? 'atrack-1';
        const seg: AudioSegment = {
          id: `aud-${Date.now()}`,
          trackId: resolvedAudioTrackId,
          name: file.name,
          srcUrl: url,
          timelineStart: atTime,
          maxSourceDuration: dur,
          sourceIn: 0,
          sourceOut: dur,
          playbackRate: 1,
          muted: false,
          volume: 1,
          fadeInSec: 0,
          fadeOutSec: 0,
          waveform: [0.45, 0.75, 0.55, 0.9, 0.65, 0.5, 0.8, 0.85, 0.6, 0.45, 0.7, 0.8, 0.55, 0.75, 0.65, 0.45],
        };
        setAudioSegments((prev) => [...prev, seg]);
        setSelectedAudioId(seg.id);
      };
      return;
    }

    ensureMediaLoaded(url, isVid, (_el, dur, w, h) => {
      pushHistory();
      const imported: ClipItem = {
        id: `local-${Date.now()}`,
        name: file.name,
        subtitle: isVid ? 'Local Video' : 'Still Image',
        codec: `${w}×${h}`,
        fps: isVid ? '24 fps' : 'STILL',
        durationSec: dur,
        isVideo: isVid,
        srcUrl: url,
        palette: ['#1d2126', '#6e7782', '#e4e8ee'],
      };
      setClips((prev) => [imported, ...prev]);

      let destTrackId = targetTrackId;
      if (targetTrackId === NEW_SUBTRACK_TARGET) {
        const count = tracks.filter((t) => t.kind === 'video').length + 1;
        const newTrack: TimelineTrackMeta = {
          id: `vtrack-${Date.now()}`,
          name: `副视频 V${count}`,
          kind: 'video',
          visible: true,
          muted: false,
        };
        destTrackId = newTrack.id;
        setTracks((prev) => [newTrack, ...prev]);
      }

      const seg = makeInitialVideoSegment(imported, destTrackId, atTime);
      setVideoSegments((prev) => [...prev, seg]);
      setSelectedSegId(seg.id);
      setSelectedNodeId(seg.nodes[0]?.id ?? '');
      if (!activeClip) setActiveClip(imported);
      if (isVid) populateSegmentThumbnails(url, dur);
    });
  };

  const handleDropClipIdToTrack = (clipId: string, targetTrackId: string, atTime: number) => {
    const clip = clips.find((c) => c.id === clipId);
    if (!clip) return;
    pushHistory();

    let destTrackId = targetTrackId;
    if (targetTrackId === NEW_SUBTRACK_TARGET) {
      const count = tracks.filter((t) => t.kind === 'video').length + 1;
      const newTrack: TimelineTrackMeta = {
        id: `vtrack-${Date.now()}`,
        name: `副视频 V${count}`,
        kind: 'video',
        visible: true,
        muted: false,
      };
      destTrackId = newTrack.id;
      setTracks((prev) => [newTrack, ...prev]);
    }

    if (clip.srcUrl) ensureMediaLoaded(clip.srcUrl, clip.isVideo);
    const cachedThumbs = clip.srcUrl ? thumbCacheRef.current.get(clip.srcUrl) : undefined;
    const seg = makeInitialVideoSegment(clip, destTrackId, atTime, cachedThumbs);
    setVideoSegments((prev) => [...prev, seg]);
    setSelectedSegId(seg.id);
    setSelectedNodeId(seg.nodes[0]?.id ?? '');
  };

  // --- 2D Vertical + Horizontal Segment Move (Auto-creates Overlay Track when dragged upward!) ---
  const handleMoveVideoSegment = (
    segId: string,
    targetTrackId: string,
    targetStartTime: number,
    insertIndexInMain?: number,
  ) => {
    const moving = videoSegments.find((s) => s.id === segId);
    if (!moving) return;
    pushHistory();

    let resolvedTrackId = targetTrackId;
    if (targetTrackId === NEW_SUBTRACK_TARGET) {
      const count = tracks.filter((t) => t.kind === 'video').length + 1;
      const newTrack: TimelineTrackMeta = {
        id: `vtrack-${Date.now()}`,
        name: `副视频 V${count}`,
        kind: 'video',
        visible: true,
        muted: false,
      };
      resolvedTrackId = newTrack.id;
      setTracks((prev) => [newTrack, ...prev]);
    }

    const mainId = tracks.find((t) => t.kind === 'video' && t.isMain)?.id;

    if (resolvedTrackId === mainId && insertIndexInMain !== undefined) {
      const mainWithout = videoSegments.filter((s) => s.trackId === mainId && s.id !== segId);
      const others = videoSegments.filter((s) => s.trackId !== mainId && s.id !== segId);
      const clampedIdx = Math.max(0, Math.min(mainWithout.length, insertIndexInMain));
      const updatedMoving: VideoSegment = { ...moving, trackId: mainId };
      mainWithout.splice(clampedIdx, 0, updatedMoving);
      setVideoSegments([...mainWithout, ...others]);
    } else {
      setVideoSegments((prev) =>
        prev.map((s) =>
          s.id === segId ? { ...s, trackId: resolvedTrackId, timelineStart: targetStartTime } : s,
        ),
      );
    }
  };

  const handleInsertAfterNode = (afterId: string, kind: NodeKind, worldX: number, worldY: number) => {
    if (!activeEditingSegment || activeEditingSegment.nodes.length >= MAX_GPU_NODES) return;
    const created = createNodeTemplate(kind, activeEditingSegment.nodes.length + 1, worldX, worldY, [afterId]);
    mutateActiveSegment((seg) => {
      const wasFeedingOutput = seg.outputInputIds.includes(afterId);
      const nextNodes = seg.nodes.map((n) => {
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

  const handleAddTrack = (kind: 'video' | 'audio') => {
    pushHistory();
    const count = tracks.filter((t) => t.kind === kind).length + 1;
    const newTrack: TimelineTrackMeta = {
      id: `${kind === 'video' ? 'vtrack' : 'atrack'}-${Date.now()}`,
      name: kind === 'video' ? `副视频 V${count}` : `音频轨 A${count}`,
      kind,
      visible: true,
      muted: false,
    };
    setTracks((prev) => (kind === 'video' ? [newTrack, ...prev] : [...prev, newTrack]));
  };

  const handleDuplicateToSubTrack = (trackId: string) => {
    const baseSeg = activeEditingSegment ?? videoSegments[0];
    if (!baseSeg) return;
    pushHistory();
    const copy: VideoSegment = {
      ...structuredClone(baseSeg),
      id: `vseg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
      trackId,
      timelineStart: Number(playheadTime.toFixed(2)),
    };
    setVideoSegments((prev) => [...prev, copy]);
    setSelectedSegId(copy.id);
  };

  const handleSeek = (t: number) => {
    playheadRef.current = t;
    manualSeekTokenRef.current += 1;
    setPlayheadTime(t);
    const mainTrack = tracks.find((tr) => tr.kind === 'video' && tr.isMain);
    let acc = 0;
    for (const seg of videoSegments) {
      if (seg.trackId !== mainTrack?.id) continue;
      const dur = getSegmentTimelineDuration(seg);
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
    const mainTrack = tracks.find((t) => t.kind === 'video' && t.isMain);
    let acc = 0;
    for (let i = 0; i < videoSegments.length; i++) {
      const seg = videoSegments[i];
      if (seg.trackId !== mainTrack?.id) continue;
      const dur = getSegmentTimelineDuration(seg);
      if (playheadTime > acc + 0.08 && playheadTime < acc + dur - 0.08) {
        pushHistory();
        const cutPoint = seg.sourceIn + (playheadTime - acc) * seg.playbackRate;
        const left: VideoSegment = { ...seg, sourceOut: cutPoint };
        const right: VideoSegment = {
          ...seg,
          id: `vseg-${Date.now()}-${Math.floor(Math.random() * 999)}`,
          sourceIn: cutPoint,
          keyframes: [],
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
    const seg = videoSegments.find((v) => v.id === selectedSegId);
    if (!seg || seg.audioDetached) return;
    pushHistory();

    let startOffset = seg.timelineStart;
    const mainTrack = tracks.find((t) => t.kind === 'video' && t.isMain);
    if (seg.trackId === mainTrack?.id) {
      startOffset = 0;
      for (const item of videoSegments) {
        if (item.id === seg.id) break;
        if (item.trackId === mainTrack.id) startOffset += getSegmentTimelineDuration(item);
      }
    }

    const firstAudioTrack = tracks.find((t) => t.kind === 'audio');
    const detached: AudioSegment = {
      id: `aud-${Date.now()}`,
      trackId: firstAudioTrack?.id ?? 'atrack-1',
      name: `${seg.name} (音轨)`,
      srcUrl: seg.srcUrl,
      timelineStart: Number(startOffset.toFixed(2)),
      maxSourceDuration: seg.maxSourceDuration,
      sourceIn: seg.sourceIn,
      sourceOut: seg.sourceOut,
      playbackRate: seg.playbackRate,
      muted: seg.muted,
      volume: seg.volume,
      fadeInSec: seg.fadeInSec,
      fadeOutSec: seg.fadeOutSec,
      waveform: seg.waveform,
    };

    setVideoSegments((prev) => prev.map((v) => (v.id === seg.id ? { ...v, audioDetached: true } : v)));
    setAudioSegments((prev) => [...prev, detached]);
    setSelectedAudioId(detached.id);
  };

  const handleToggleKeyframe = () => {
    const seg = activeEditingSegment;
    if (!seg || !selectedNode) return;
    pushHistory();
    const localTime = Number((activeVisualState?.localTime ?? 0).toFixed(3));
    const p = selectedNode.params;
    const kf: GradeKeyframe = {
      id: `kf-${Date.now()}`,
      timeOffset: localTime,
      exposure: p.exposure,
      contrast: p.contrast,
      saturation: p.saturation,
      maskX: p.maskX,
      maskY: p.maskY,
      maskRadius: p.maskRadius,
    };
    setVideoSegments((prev) =>
      prev.map((s) => {
        if (s.id !== seg.id) return s;
        const filtered = s.keyframes.filter((item) => Math.abs(item.timeOffset - localTime) > 0.08);
        return { ...s, keyframes: [...filtered, kf] };
      }),
    );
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
    if (selectedSegId) {
      const seg = videoSegments.find((v) => v.id === selectedSegId);
      const mainTrack = tracks.find((t) => t.kind === 'video' && t.isMain);
      const mainCount = videoSegments.filter((v) => v.trackId === mainTrack?.id).length;
      if (seg?.trackId === mainTrack?.id && mainCount <= 1) return;
      pushHistory();
      setVideoSegments((prev) => prev.filter((v) => v.id !== selectedSegId));
      setSelectedSegId(null);
    } else if (selectedAudioId) {
      pushHistory();
      setAudioSegments((prev) => prev.filter((a) => a.id !== selectedAudioId));
      setSelectedAudioId(null);
    }
  };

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
      rendererRef.current.setCustomLut(latestCustomLutRef.current);
      const exportScene: GradeSceneState = { ...scene, splitEnabled: false };
      const blob = await rendererRef.current.captureGradedBlob(mediaEl, w, h, exportScene, opts.mimeType, opts.quality);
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

  const handleExportVideo = async (opts: VideoExportOptions) => {
    setExportError(null);
    setExportStatus(null);
    if (!(mediaEl instanceof HTMLVideoElement)) {
      setExportError('请先导入视频后再导出成片。');
      return;
    }

    setExportProgress(1);
    setIsPlaying(false);
    playheadRef.current = 0;
    lastAppliedSegIdRef.current = '';
    manualSeekTokenRef.current += 1;
    setPlayheadTime(0);

    const exportCanvas = document.createElement('canvas');
    const exportRenderer = new GpuGradingRenderer(exportCanvas, {
      forceWebGL2: true,
      preserveDrawingBuffer: true,
      maxRenderDim: 3840,
    });
    let exportRaf = 0;

    try {
      await exportRenderer.init();

      const firstSeg = videoSegments[0] ?? activeVisualRef.current?.seg;
      const startSourceTime = firstSeg ? firstSeg.sourceIn : 0;
      const startEl = (firstSeg?.srcUrl ? mediaPoolRef.current.get(firstSeg.srcUrl) : null) ?? mediaEl;
      const startW = startEl instanceof HTMLVideoElement ? startEl.videoWidth || 1920 : startEl.naturalWidth || 1920;
      const startH = startEl instanceof HTMLVideoElement ? startEl.videoHeight || 1080 : startEl.naturalHeight || 1080;

      if (startEl instanceof HTMLVideoElement && Math.abs(startEl.currentTime - startSourceTime) > 0.02) {
        await new Promise<void>((resolve) => {
          let done = false;
          const finish = () => {
            if (done) return;
            done = true;
            startEl.removeEventListener('seeked', finish);
            resolve();
          };
          startEl.addEventListener('seeked', finish, { once: true });
          startEl.currentTime = startSourceTime;
          window.setTimeout(finish, 400);
        });
      }

      const drawExportFrame = () => {
        const currMedia = mediaElRef.current;
        if (!currMedia) return;
        const currScene: GradeSceneState = { ...latestSceneRef.current, splitEnabled: false };
        exportRenderer.setCustomLut(latestCustomLutRef.current);
        if (currMedia instanceof HTMLVideoElement) {
          if (currMedia.readyState >= 2 && currMedia.videoWidth > 0) {
            exportRenderer.renderFrame(currMedia, currMedia.videoWidth, currMedia.videoHeight, currScene, false);
          }
        } else if (currMedia instanceof HTMLImageElement && currMedia.complete && currMedia.naturalWidth > 0) {
          exportRenderer.renderFrame(currMedia, currMedia.naturalWidth, currMedia.naturalHeight, currScene, false);
        }
      };

      exportRenderer.setCustomLut(latestCustomLutRef.current);
      exportRenderer.renderFrame(
        startEl,
        startW,
        startH,
        { ...latestSceneRef.current, splitEnabled: false },
        false,
      );

      const stream = exportCanvas.captureStream(opts.fps);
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

      const exportLoop = () => {
        drawExportFrame();
        exportRaf = requestAnimationFrame(exportLoop);
      };
      exportRaf = requestAnimationFrame(exportLoop);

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

      cancelAnimationFrame(exportRaf);
      exportRaf = 0;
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
      if (savedPath) setExportStatus(`高画质视频已导出保存至：${savedPath}`);
      else setExportProgress(null);
    } catch (err) {
      setIsPlaying(false);
      setExportProgress(null);
      setExportError(`视频导出失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      if (exportRaf) cancelAnimationFrame(exportRaf);
      exportRenderer.dispose();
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
      {/* Hidden DOM container hosting decoded video elements for all tracks */}
      <div
        ref={videoPoolContainerRef}
        style={{ position: 'fixed', left: 0, top: 0, width: 16, height: 16, zIndex: -1, overflow: 'hidden', pointerEvents: 'none', opacity: 0.01 }}
      />

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="video/*,audio/*,image/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          const files = Array.from(e.target.files ?? []);
          files.forEach((f, idx) => loadLocalFile(f, idx === 0));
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
          mutateActiveSegment((seg) => ({ ...seg, nodes: resetNodes, outputInputIds: resetOuts, keyframes: [] }));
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
          flexDirection: 'column',
          gap: 8,
          padding: '6px 20px 8px',
        }}
      >
        {/* Upper 3-Column Studio Row: Media Rail + Cinema Viewport + Scopes & Look Stack */}
        <div
          style={{
            flex: 1,
            minHeight: 240,
            display: 'flex',
            alignItems: 'stretch',
            gap: 12,
          }}
        >
          <LeftClipLookRail
            clips={clips}
            activeClipId={activeClip?.id ?? null}
            onSelectClip={mountClipToViewport}
            onImportMedia={() => fileInputRef.current?.click()}
          />

          <div style={{ flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
            <CinemaViewport
              scene={scene}
              customLuts={customLuts}
              selectedNode={selectedNode}
              activeClip={activeClip}
              mediaElement={mediaEl}
              playheadTime={playheadTime}
              totalDuration={totalDuration}
              isPlaying={isPlaying}
              eyedropperMode={eyedropperMode}
              onEyedropperPick={handleEyedropperPick}
              onCancelEyedropper={() => setEyedropperMode(null)}
              onTogglePlay={() => {
                if (!isPlaying && playheadRef.current >= totalDuration - 0.05) {
                  playheadRef.current = 0;
                  manualSeekTokenRef.current += 1;
                  setPlayheadTime(0);
                }
                setIsPlaying((p) => !p);
              }}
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
              onScopesUpdate={handleScopesFrame}
              canvasRefExternal={viewportCanvasRef}
              rendererRefExternal={rendererRef}
            />
          </div>

          <RightTelemetryStack
            registerScopeListener={registerScopeListener}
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
        </div>

        {/* Lower Full-Width Workbench Dock (spans across Media Rail, Viewport, and Look Stack) */}
        {(nodeGraphOpen || timelineOpen) && (
          <div
            style={{
              flexShrink: 0,
              width: '100%',
              display: 'flex',
              flexDirection: 'column',
              gap: 8,
              maxHeight: nodeGraphOpen && timelineOpen ? '48vh' : '38vh',
              overflowY: nodeGraphOpen && timelineOpen ? 'auto' : 'visible',
            }}
          >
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
                  tracks={tracks}
                  videoSegments={videoSegments}
                  audioSegments={audioSegments}
                  selectedSegId={selectedSegId}
                  selectedAudioId={selectedAudioId}
                  playheadTime={playheadTime}
                  totalDuration={totalDuration}
                  isPlaying={isPlaying}
                  canUndo={undoStack.length > 0}
                  canRedo={redoStack.length > 0}
                  onUndo={handleUndo}
                  onRedo={handleRedo}
                  onAddTrack={handleAddTrack}
                  onToggleTrackVisible={(trackId) => {
                    pushHistory();
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, visible: !t.visible } : t)));
                  }}
                  onToggleTrackMuted={(trackId) => {
                    pushHistory();
                    setTracks((prev) => prev.map((t) => (t.id === trackId ? { ...t, muted: !t.muted } : t)));
                  }}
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
                  onTogglePlay={() => {
                if (!isPlaying && playheadRef.current >= totalDuration - 0.05) {
                  playheadRef.current = 0;
                  manualSeekTokenRef.current += 1;
                  setPlayheadTime(0);
                }
                setIsPlaying((p) => !p);
              }}
                  onSplitAtPlayhead={handleSplitAtPlayhead}
                  onDetachAudio={handleDetachAudio}
                  onToggleMuteSelected={handleToggleMuteSelected}
                  onDeleteSelected={handleDeleteSelected}
                  onMoveVideoSegment={handleMoveVideoSegment}
                  onTrimVideoSegment={(id, nextIn, nextOut, nextStart) => {
                    pushHistory(700);
                    setVideoSegments((prev) =>
                      prev.map((s) =>
                        s.id === id
                          ? { ...s, sourceIn: nextIn, sourceOut: nextOut, timelineStart: nextStart ?? s.timelineStart }
                          : s,
                      ),
                    );
                  }}
                  onUpdateVideoSegment={(id, patch) => {
                    pushHistory(400);
                    setVideoSegments((prev) => prev.map((s) => (s.id === id ? { ...s, ...patch } : s)));
                  }}
                  onMoveAudioSegment={(id, nextStart, targetTrackId) => {
                    pushHistory(700);
                    setAudioSegments((prev) =>
                      prev.map((a) =>
                        a.id === id ? { ...a, timelineStart: nextStart, trackId: targetTrackId ?? a.trackId } : a,
                      ),
                    );
                  }}
                  onTrimAudioSegment={(id, nextIn, nextOut, nextStart) => {
                    pushHistory(700);
                    setAudioSegments((prev) =>
                      prev.map((a) =>
                        a.id === id ? { ...a, sourceIn: nextIn, sourceOut: nextOut, timelineStart: nextStart } : a,
                      ),
                    );
                  }}
                  onUpdateAudioSegment={(id, patch) => {
                    pushHistory(400);
                    setAudioSegments((prev) => prev.map((a) => (a.id === id ? { ...a, ...patch } : a)));
                  }}
                  onDuplicateToSubTrack={handleDuplicateToSubTrack}
                  onDropExternalFileToTrack={handleDropExternalFileToTrack}
                  onDropClipIdToTrack={handleDropClipIdToTrack}
                  onToggleKeyframe={handleToggleKeyframe}
                  onDeleteKeyframe={(segId, kfId) => {
                    pushHistory();
                    setVideoSegments((prev) =>
                      prev.map((s) =>
                        s.id === segId ? { ...s, keyframes: s.keyframes.filter((k) => k.id !== kfId) } : s,
                      ),
                    );
                  }}
                  onClose={() => setTimelineOpen(false)}
                />
              )}
            </AnimatePresence>
          </div>
        )}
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
