import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  Scissors,
  Volume2,
  VolumeX,
  Music2,
  Trash2,
  Play,
  Pause,
  Undo2,
  Redo2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  Plus,
  Diamond,
  X,
} from 'lucide-react';
import {
  getSegmentTimelineDuration,
  type AudioSegment,
  type TimelineTrackMeta,
  type TransitionKind,
  type VideoSegment,
} from '../types/grading';

export const NEW_SUBTRACK_TARGET = '__NEW_SUBTRACK__';
export const NEW_AUDIO_TRACK_TARGET = '__NEW_AUDIO_TRACK__';

interface TimelineTrackProps {
  tracks: TimelineTrackMeta[];
  videoSegments: VideoSegment[];
  audioSegments: AudioSegment[];
  selectedSegId: string | null;
  selectedAudioId: string | null;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onAddTrack: (kind: 'video' | 'audio') => void;
  onToggleTrackVisible: (trackId: string) => void;
  onToggleTrackMuted: (trackId: string) => void;
  onSelectVideoSeg: (id: string) => void;
  onSelectAudioSeg: (id: string) => void;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onSplitAtPlayhead: () => void;
  onDetachAudio: () => void;
  onToggleMuteSelected: () => void;
  onDeleteSelected: () => void;
  onMoveVideoSegment: (
    segId: string,
    targetTrackId: string,
    targetStartTime: number,
    insertIndexInMain?: number,
  ) => void;
  onTrimVideoSegment: (id: string, nextIn: number, nextOut: number, nextStart?: number) => void;
  onUpdateVideoSegment: (id: string, patch: Partial<VideoSegment>) => void;
  onMoveAudioSegment: (id: string, nextStart: number, targetTrackId?: string) => void;
  onTrimAudioSegment: (id: string, nextIn: number, nextOut: number, nextStart: number) => void;
  onUpdateAudioSegment: (id: string, patch: Partial<AudioSegment>) => void;
  onDuplicateToSubTrack: (trackId: string) => void;
  onDropExternalFileToTrack: (file: File, trackId: string, atTime: number) => void;
  onDropClipIdToTrack: (clipId: string, trackId: string, atTime: number) => void;
  onToggleKeyframe: () => void;
  onDeleteKeyframe: (segId: string, kfId: string) => void;
  onClose: () => void;
}

const FPS = 24;
const TRACK_HEADER_W = 118;

function formatTimeAndFrame(t: number): { tc: string; frame: number } {
  const safe = Math.max(0, t);
  const m = Math.floor(safe / 60);
  const s = Math.floor(safe % 60);
  const f = Math.floor((safe % 1) * FPS);
  const frame = Math.round(safe * FPS);
  return {
    tc: `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`,
    frame,
  };
}

const SharpBtn: React.FC<
  React.ButtonHTMLAttributes<HTMLButtonElement> & { active?: boolean; danger?: boolean }
> = ({ active = false, danger = false, disabled, style, children, ...rest }) => (
  <button
    disabled={disabled}
    style={{
      display: 'inline-flex',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 4,
      height: 24,
      padding: '0 8px',
      borderRadius: 4,
      border: active ? '1px solid #df1b2f' : '1px solid rgba(148, 163, 184, 0.36)',
      background: active ? '#df1b2f' : 'rgba(255, 255, 255, 0.8)',
      color: active ? '#ffffff' : danger ? '#c8192b' : '#151922',
      fontSize: 11,
      fontWeight: 560,
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.38 : 1,
      whiteSpace: 'nowrap',
      ...style,
    }}
    {...rest}
  >
    {children}
  </button>
);

interface SegDragState {
  segId: string;
  origTrackId: string;
  origStart: number;
  startClientX: number;
  startClientY: number;
  dx: number;
  dy: number;
  hoverTrackId: string | null;
}

export const TimelineTrack: React.FC<TimelineTrackProps> = ({
  tracks,
  videoSegments,
  audioSegments,
  selectedSegId,
  selectedAudioId,
  playheadTime,
  totalDuration,
  isPlaying,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onAddTrack,
  onToggleTrackVisible,
  onToggleTrackMuted,
  onSelectVideoSeg,
  onSelectAudioSeg,
  onSeek,
  onTogglePlay,
  onSplitAtPlayhead,
  onDetachAudio,
  onToggleMuteSelected,
  onDeleteSelected,
  onMoveVideoSegment,
  onTrimVideoSegment,
  onUpdateVideoSegment,
  onMoveAudioSegment,
  onTrimAudioSegment,
  onUpdateAudioSegment,
  onDuplicateToSubTrack,
  onDropExternalFileToTrack,
  onDropClipIdToTrack,
  onToggleKeyframe,
  onDeleteKeyframe,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const trackRowRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const [containerWidth, setContainerWidth] = useState<number>(700);
  const [zoomFactor, setZoomFactor] = useState<number>(1);
  const [hoverTime, setHoverTime] = useState<number | null>(null);
  const [segDrag, setSegDrag] = useState<SegDragState | null>(null);
  const [fileDragOverTrackId, setFileDragOverTrackId] = useState<string | null>(null);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      setContainerWidth(Math.max(280, el.clientWidth - 12));
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const safeDuration = Math.max(0.5, totalDuration);
  const trackWidth = Math.round(containerWidth * zoomFactor);
  const pxPerSec = trackWidth / safeDuration;

  const selectedVideo = videoSegments.find((v) => v.id === selectedSegId);
  const selectedAudio = audioSegments.find((a) => a.id === selectedAudioId);
  const isSelectedMuted = selectedVideo ? selectedVideo.muted : selectedAudio?.muted ?? false;
  const { tc, frame } = formatTimeAndFrame(playheadTime);

  const mainTrack = tracks.find((t) => t.kind === 'video' && t.isMain) ?? tracks[0];
  const mainSegments = videoSegments.filter((s) => s.trackId === mainTrack?.id);

  // Precompute sequential start times for Main Track V1 segments
  const mainStartTimes = useMemo(() => {
    const map = new Map<string, number>();
    let acc = 0;
    for (const seg of mainSegments) {
      map.set(seg.id, acc);
      acc += getSegmentTimelineDuration(seg);
    }
    return map;
  }, [mainSegments]);

  const timeFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return 0;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 6;
    return Math.max(0, Math.min(safeDuration, x / pxPerSec));
  };

  const seekFromClientX = (clientX: number) => {
    const raw = timeFromClientX(clientX);
    const snapped = pxPerSec >= 120 ? Math.round(raw * FPS) / FPS : raw;
    onSeek(snapped);
  };

  const stepFrame = (deltaFrames: number) => {
    const next = Math.max(0, Math.min(safeDuration, playheadTime + deltaFrames / FPS));
    onSeek(Number(next.toFixed(4)));
  };

  const detectHoverVideoTrack = (clientY: number): string => {
    const videoTracks = tracks.filter((t) => t.kind === 'video');
    if (videoTracks.length === 0) return NEW_SUBTRACK_TARGET;

    const topEl = trackRowRefs.current[videoTracks[0].id];
    if (topEl) {
      const topRect = topEl.getBoundingClientRect();
      // Dragging above the topmost video track -> auto-create a new overlay track!
      if (clientY < topRect.top + 4) {
        return NEW_SUBTRACK_TARGET;
      }
    }

    for (const tr of videoTracks) {
      const el = trackRowRefs.current[tr.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY <= r.bottom) {
        return tr.id;
      }
    }
    return mainTrack?.id ?? videoTracks[videoTracks.length - 1].id;
  };

  const handleTrackDrop = (e: React.DragEvent, targetTrackId: string) => {
    e.preventDefault();
    e.stopPropagation();
    setFileDragOverTrackId(null);
    const atTime = Number(timeFromClientX(e.clientX).toFixed(2));

    const clipId = e.dataTransfer.getData('application/x-aether-clip');
    if (clipId) {
      onDropClipIdToTrack(clipId, targetTrackId, atTime);
      return;
    }

    const file = e.dataTransfer.files?.[0];
    if (file) {
      onDropExternalFileToTrack(file, targetTrackId, atTime);
    }
  };

  const ticks = useMemo(() => {
    const list: { x: number; label?: string; major: boolean }[] = [];
    if (pxPerSec >= 160) {
      const totalFrames = Math.ceil(safeDuration * FPS);
      for (let f = 0; f <= totalFrames; f += 2) {
        const major = f % 12 === 0;
        list.push({
          x: (f / FPS) * pxPerSec,
          major,
          label: major ? `${(f / FPS).toFixed(1)}s · ${f}f` : undefined,
        });
      }
    } else {
      const step = Math.max(1, Math.round(60 / Math.max(12, pxPerSec)));
      const maxSec = Math.floor(safeDuration);
      for (let s = 0; s <= maxSec; s += step) {
        list.push({ x: s * pxPerSec, major: true, label: `${s}s` });
        if (pxPerSec >= 60 && s + step * 0.5 <= safeDuration) {
          list.push({ x: (s + step * 0.5) * pxPerSec, major: false });
        }
      }
    }
    return list;
  }, [pxPerSec, safeDuration]);

  // Unified segment renderer so BOTH Main V1 and Overlay V2/V3 show identical filmstrip thumbnails, trim handles, and keyframes!
  const renderVideoSegmentCard = (
    seg: VideoSegment,
    segIdx: number,
    segStartTime: number,
    isMainTrack: boolean,
  ) => {
    const dur = getSegmentTimelineDuration(seg);
    const segW = Math.max(40, (dur / safeDuration) * trackWidth - (isMainTrack && segIdx < mainSegments.length - 1 ? 2 : 0));
    const isSel = seg.id === selectedSegId;
    const isDraggingThis = segDrag?.segId === seg.id;
    const leftPx = isMainTrack ? undefined : Math.min(trackWidth - segW, segStartTime * pxPerSec);

    const thumbs = seg.thumbnails ?? [];
    const thumbSlices: string[] = [];
    if (thumbs.length > 0) {
      const count = Math.max(2, Math.min(20, Math.floor(segW / 44)));
      for (let k = 0; k < count; k++) {
        const tPos = seg.sourceIn + ((k + 0.5) / count) * (seg.sourceOut - seg.sourceIn);
        const ratio = Math.max(0, Math.min(0.999, tPos / Math.max(0.5, seg.maxSourceDuration)));
        const tIdx = Math.min(thumbs.length - 1, Math.floor(ratio * thumbs.length));
        thumbSlices.push(thumbs[tIdx]);
      }
    }

    return (
      <div
        key={seg.id}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          e.stopPropagation();
          onSelectVideoSeg(seg.id);
          e.currentTarget.setPointerCapture(e.pointerId);
          setSegDrag({
            segId: seg.id,
            origTrackId: seg.trackId,
            origStart: segStartTime,
            startClientX: e.clientX,
            startClientY: e.clientY,
            dx: 0,
            dy: 0,
            hoverTrackId: seg.trackId,
          });
        }}
        onPointerMove={(e) => {
          if (!segDrag || segDrag.segId !== seg.id) return;
          const dx = e.clientX - segDrag.startClientX;
          const dy = e.clientY - segDrag.startClientY;
          const hoverTrackId = Math.abs(dy) > 18 ? detectHoverVideoTrack(e.clientY) : seg.trackId;
          setSegDrag((prev) => (prev ? { ...prev, dx, dy, hoverTrackId } : null));
        }}
        onPointerUp={(e) => {
          if (!segDrag || segDrag.segId !== seg.id) return;
          e.stopPropagation();
          const dx = e.clientX - segDrag.startClientX;
          const dy = e.clientY - segDrag.startClientY;
          const movedDist = Math.hypot(dx, dy);

          if (movedDist > 6) {
            const targetTrackId = Math.abs(dy) > 18 ? detectHoverVideoTrack(e.clientY) : seg.trackId;
            const targetStart = Math.max(0, Number((segDrag.origStart + dx / pxPerSec).toFixed(2)));

            if (targetTrackId === mainTrack?.id) {
              // Compute insertion index within Main Track
              let insertIdx = 0;
              for (let i = 0; i < mainSegments.length; i++) {
                const s = mainSegments[i];
                if (s.id === seg.id) continue;
                const sStart = mainStartTimes.get(s.id) ?? 0;
                const sMid = sStart + getSegmentTimelineDuration(s) * 0.5;
                if (targetStart > sMid) insertIdx++;
              }
              onMoveVideoSegment(seg.id, targetTrackId, targetStart, insertIdx);
            } else {
              onMoveVideoSegment(seg.id, targetTrackId, targetStart);
            }
          }
          setSegDrag(null);
        }}
        onPointerCancel={() => setSegDrag(null)}
        title="左右拖动移动位置 · 向上拖动可直接移入/新建副视频轨 · 拖动边缘可裁剪"
        style={{
          position: isMainTrack ? 'relative' : 'absolute',
          left: leftPx,
          top: isMainTrack ? undefined : 2,
          width: segW,
          marginRight: isMainTrack && segIdx < mainSegments.length - 1 ? 2 : 0,
          height: isMainTrack ? 48 : 44,
          borderRadius: 4,
          background: '#161b22',
          border: isSel ? '2px solid #df1b2f' : '1px solid rgba(15,23,42,0.28)',
          color: '#fff',
          cursor: isDraggingThis ? 'grabbing' : 'grab',
          overflow: 'hidden',
          flexShrink: 0,
          transform: isDraggingThis ? `translate(${segDrag.dx}px, ${segDrag.dy}px)` : undefined,
          zIndex: isDraggingThis ? 40 : isSel ? 6 : 2,
          boxShadow: isDraggingThis ? '0 14px 28px rgba(223,27,47,0.35)' : undefined,
          opacity: isDraggingThis ? 0.92 : 1,
        }}
      >
        {/* Filmstrip Video Preview Thumbnails */}
        {thumbSlices.length > 0 && (
          <div style={{ position: 'absolute', inset: 0, display: 'flex', pointerEvents: 'none' }}>
            {thumbSlices.map((src, ti) => (
              <img
                key={ti}
                src={src}
                alt=""
                draggable={false}
                style={{
                  flex: 1,
                  height: '100%',
                  objectFit: 'cover',
                  borderRight: '1px solid rgba(0,0,0,0.22)',
                }}
              />
            ))}
          </div>
        )}

        {/* Left Trim Handle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            const sx = e.clientX;
            const origIn = seg.sourceIn;
            const origStart = seg.timelineStart;
            const onMove = (ev: PointerEvent) => {
              const dt = ((ev.clientX - sx) / pxPerSec) * seg.playbackRate;
              const nextIn = Math.max(0, Math.min(seg.sourceOut - 0.25, origIn + dt));
              const startDelta = (nextIn - origIn) / seg.playbackRate;
              onTrimVideoSegment(
                seg.id,
                Number(nextIn.toFixed(3)),
                seg.sourceOut,
                isMainTrack ? undefined : Math.max(0, Number((origStart + startDelta).toFixed(2))),
              );
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
          title="向右拖动裁剪片头"
          style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, background: 'rgba(255,255,255,0.45)', cursor: 'ew-resize', zIndex: 8 }}
        />

        {/* Right Trim Handle */}
        <div
          onPointerDown={(e) => {
            e.stopPropagation();
            e.currentTarget.setPointerCapture(e.pointerId);
            const sx = e.clientX;
            const origOut = seg.sourceOut;
            const onMove = (ev: PointerEvent) => {
              const dt = ((ev.clientX - sx) / pxPerSec) * seg.playbackRate;
              const nextOut = Math.min(seg.maxSourceDuration, Math.max(seg.sourceIn + 0.25, origOut + dt));
              onTrimVideoSegment(seg.id, seg.sourceIn, Number(nextOut.toFixed(3)));
            };
            const onUp = () => {
              window.removeEventListener('pointermove', onMove);
              window.removeEventListener('pointerup', onUp);
            };
            window.addEventListener('pointermove', onMove);
            window.addEventListener('pointerup', onUp);
          }}
          title="向左拖动裁剪片尾"
          style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 6, background: 'rgba(255,255,255,0.45)', cursor: 'ew-resize', zIndex: 8 }}
        />

        {/* Keyframe Diamonds */}
        {seg.keyframes.map((kf) => (
          <button
            key={kf.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              onDeleteKeyframe(seg.id, kf.id);
            }}
            title={`关键帧 @ ${kf.timeOffset.toFixed(2)}s（点击删除）`}
            style={{
              position: 'absolute',
              left: Math.max(8, Math.min(segW - 12, (kf.timeOffset / dur) * segW)),
              bottom: 3,
              width: 8,
              height: 8,
              background: '#ffcf33',
              border: '1px solid #111',
              transform: 'rotate(45deg)',
              cursor: 'pointer',
              zIndex: 9,
            }}
          />
        ))}

        {/* Overlay Info Header */}
        <div
          style={{
            position: 'relative',
            zIndex: 3,
            padding: '2px 8px',
            background: 'linear-gradient(180deg, rgba(10,14,20,0.74), transparent)',
            display: 'flex',
            justifyContent: 'space-between',
            fontSize: 9.5,
            pointerEvents: 'none',
          }}
        >
          <span style={{ fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
            {isMainTrack ? `#${segIdx + 1} ` : ''}{seg.name} {seg.playbackRate !== 1 ? `(${seg.playbackRate}x)` : ''}
          </span>
          <div style={{ display: 'flex', gap: 3, flexShrink: 0 }}>
            {seg.transitionIn.kind !== 'none' && (
              <span style={{ background: '#df1b2f', padding: '0 4px', borderRadius: 2 }}>{seg.transitionIn.kind}</span>
            )}
            <span style={{ background: 'rgba(0,0,0,0.55)', padding: '0 4px', borderRadius: 2 }}>{dur.toFixed(1)}s</span>
          </div>
        </div>
      </div>
    );
  };

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.16 }}
      style={{
        width: '100%',
        flexShrink: 0,
        background: 'rgba(245, 248, 252, 0.90)',
        backdropFilter: 'blur(24px)',
        border: '1px solid rgba(255, 255, 255, 0.94)',
        boxShadow: '0 14px 36px -12px rgba(15, 23, 42, 0.16)',
        borderRadius: 8,
        padding: '7px 10px 8px',
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
      }}
    >
      {/* Row 1: Primary Timeline Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 5 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <SharpBtn onClick={onUndo} disabled={!canUndo} title="撤销 (Ctrl+Z)"><Undo2 size={11.5} /></SharpBtn>
          <SharpBtn onClick={onRedo} disabled={!canRedo} title="重做 (Ctrl+Shift+Z)"><Redo2 size={11.5} /></SharpBtn>

          <SharpBtn active={isPlaying} onClick={onTogglePlay} disabled={videoSegments.length === 0}>
            {isPlaying ? <Pause size={11.5} /> : <Play size={11.5} />}
          </SharpBtn>
          <SharpBtn onClick={() => stepFrame(-1)} disabled={videoSegments.length === 0} title="-1 帧">
            <ChevronLeft size={11.5} />
          </SharpBtn>
          <SharpBtn onClick={() => stepFrame(1)} disabled={videoSegments.length === 0} title="+1 帧">
            <ChevronRight size={11.5} />
          </SharpBtn>

          <div
            className="tabular-nums"
            style={{
              height: 24,
              padding: '0 7px',
              borderRadius: 4,
              border: '1px solid rgba(148,163,184,0.28)',
              background: 'rgba(255,255,255,0.72)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 10.5,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
            }}
          >
            <span>{tc}</span>
            <span style={{ color: '#df1b2f' }}>#{frame}F</span>
          </div>

          <SharpBtn onClick={onSplitAtPlayhead} disabled={videoSegments.length === 0}><Scissors size={11.5} color="#df1b2f" /><span>切割</span></SharpBtn>
          <SharpBtn onClick={onDetachAudio} disabled={!selectedVideo || selectedVideo.audioDetached}><Music2 size={11.5} /><span>分离音频</span></SharpBtn>
          <SharpBtn onClick={onToggleMuteSelected} disabled={!selectedVideo && !selectedAudio}>
            {isSelectedMuted ? <VolumeX size={11.5} color="#df1b2f" /> : <Volume2 size={11.5} />}
          </SharpBtn>
          <SharpBtn onClick={onToggleKeyframe} disabled={!selectedVideo} title="在当前时间打/更新调色关键帧">
            <Diamond size={11} color="#df1b2f" /><span>关键帧</span>
          </SharpBtn>
          <SharpBtn danger onClick={onDeleteSelected} disabled={(!selectedVideo || (selectedVideo.trackId === mainTrack?.id && mainSegments.length <= 1)) && !selectedAudio}>
            <Trash2 size={11.5} />
          </SharpBtn>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <span style={{ fontSize: 10, color: '#64748b' }}>片段往上拖可自动建副轨 · 支持拖入视频/音乐到轨道</span>
          <SharpBtn onClick={() => onAddTrack('video')} title="新建副视频轨"><Plus size={11} /><span>副视频轨</span></SharpBtn>
          <SharpBtn onClick={() => onAddTrack('audio')} title="新建副音频轨"><Plus size={11} /><span>音频轨</span></SharpBtn>
          <SharpBtn onClick={onClose} style={{ padding: '0 6px' }} title="收起轨道"><X size={11.5} /></SharpBtn>
        </div>
      </div>

      {/* Row 2: Contextual Segment Inspector */}
      {(selectedVideo || selectedAudio) && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
            padding: '4px 8px',
            borderRadius: 4,
            background: 'rgba(255,255,255,0.65)',
            border: '1px solid rgba(148,163,184,0.24)',
            fontSize: 10.5,
          }}
        >
          {selectedVideo && (
            <>
              <span style={{ fontWeight: 700, color: '#df1b2f' }}>片段：{selectedVideo.name}</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>倍速</span>
                <select
                  value={selectedVideo.playbackRate}
                  onChange={(e) => onUpdateVideoSegment(selectedVideo.id, { playbackRate: parseFloat(e.target.value) })}
                  style={{ height: 22, borderRadius: 3, border: '1px solid rgba(148,163,184,0.4)', fontSize: 10.5, padding: '0 4px' }}
                >
                  {[0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4].map((r) => (
                    <option key={r} value={r}>{r}x</option>
                  ))}
                </select>
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>片头转场</span>
                <select
                  value={selectedVideo.transitionIn.kind}
                  onChange={(e) =>
                    onUpdateVideoSegment(selectedVideo.id, {
                      transitionIn: { ...selectedVideo.transitionIn, kind: e.target.value as TransitionKind },
                    })
                  }
                  style={{ height: 22, borderRadius: 3, border: '1px solid rgba(148,163,184,0.4)', fontSize: 10.5, padding: '0 4px' }}
                >
                  <option value="none">无转场</option>
                  <option value="dissolve">叠化 Dissolve</option>
                  <option value="dipBlack">闪黑 Dip Black</option>
                  <option value="dipWhite">闪白 Dip White</option>
                </select>
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>音量 {Math.round(selectedVideo.volume * 100)}%</span>
                <input
                  type="range" min={0} max={2} step={0.05} value={selectedVideo.volume}
                  onChange={(e) => onUpdateVideoSegment(selectedVideo.id, { volume: parseFloat(e.target.value) })}
                  style={{ width: 58, accentColor: '#df1b2f' }}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>淡入 {selectedVideo.fadeInSec.toFixed(1)}s</span>
                <input
                  type="range" min={0} max={2} step={0.1} value={selectedVideo.fadeInSec}
                  onChange={(e) => onUpdateVideoSegment(selectedVideo.id, { fadeInSec: parseFloat(e.target.value) })}
                  style={{ width: 46, accentColor: '#df1b2f' }}
                />
              </label>

              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>淡出 {selectedVideo.fadeOutSec.toFixed(1)}s</span>
                <input
                  type="range" min={0} max={2} step={0.1} value={selectedVideo.fadeOutSec}
                  onChange={(e) => onUpdateVideoSegment(selectedVideo.id, { fadeOutSec: parseFloat(e.target.value) })}
                  style={{ width: 46, accentColor: '#df1b2f' }}
                />
              </label>
            </>
          )}

          {selectedAudio && (
            <>
              <span style={{ fontWeight: 700, color: '#df1b2f' }}>音轨：{selectedAudio.name}</span>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>音量 {Math.round(selectedAudio.volume * 100)}%</span>
                <input
                  type="range" min={0} max={2} step={0.05} value={selectedAudio.volume}
                  onChange={(e) => onUpdateAudioSegment(selectedAudio.id, { volume: parseFloat(e.target.value) })}
                  style={{ width: 68, accentColor: '#df1b2f' }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>淡入 {selectedAudio.fadeInSec.toFixed(1)}s</span>
                <input
                  type="range" min={0} max={3} step={0.1} value={selectedAudio.fadeInSec}
                  onChange={(e) => onUpdateAudioSegment(selectedAudio.id, { fadeInSec: parseFloat(e.target.value) })}
                  style={{ width: 54, accentColor: '#df1b2f' }}
                />
              </label>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                <span>淡出 {selectedAudio.fadeOutSec.toFixed(1)}s</span>
                <input
                  type="range" min={0} max={3} step={0.1} value={selectedAudio.fadeOutSec}
                  onChange={(e) => onUpdateAudioSegment(selectedAudio.id, { fadeOutSec: parseFloat(e.target.value) })}
                  style={{ width: 54, accentColor: '#df1b2f' }}
                />
              </label>
            </>
          )}
        </div>
      )}

      {/* Row 3: Fixed Max-Height Multi-Track Body */}
      <div
        style={{
          display: 'flex',
          maxHeight: 175,
          overflowY: 'auto',
          borderRadius: 5,
          background: '#e5ebf2',
          border: '1px solid rgba(148, 163, 184, 0.34)',
        }}
      >
        {/* Left Fixed Track Headers */}
        <div
          style={{
            width: TRACK_HEADER_W,
            flexShrink: 0,
            paddingTop: 22,
            borderRight: '1px solid rgba(148,163,184,0.35)',
            background: 'rgba(241, 245, 249, 0.94)',
            display: 'flex',
            flexDirection: 'column',
            gap: 4,
            paddingBottom: 6,
          }}
        >
          {tracks.map((tr) => (
            <div
              key={tr.id}
              style={{
                height: tr.kind === 'video' ? 48 : 30,
                padding: '0 6px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                borderBottom: '1px solid rgba(148,163,184,0.18)',
                fontSize: 10.5,
                fontWeight: 650,
              }}
            >
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {tr.name}
              </span>
              <div style={{ display: 'flex', gap: 3 }}>
                {tr.kind === 'video' && (
                  <>
                    {!tr.isMain && (
                      <button
                        onClick={() => onDuplicateToSubTrack(tr.id)}
                        title="复制当前片段到此副轨道"
                        style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: '#475569', padding: 1 }}
                      >
                        <Plus size={11} />
                      </button>
                    )}
                    <button
                      onClick={() => onToggleTrackVisible(tr.id)}
                      title={tr.visible ? '隐藏该轨道画面' : '显示该轨道画面'}
                      style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: tr.visible ? '#151922' : '#94a3b8', padding: 1 }}
                    >
                      {tr.visible ? <Eye size={11.5} /> : <EyeOff size={11.5} />}
                    </button>
                  </>
                )}
                <button
                  onClick={() => onToggleTrackMuted(tr.id)}
                  title={tr.muted ? '取消轨道静音' : '静音该轨道'}
                  style={{ border: 'none', background: 'transparent', cursor: 'pointer', color: tr.muted ? '#df1b2f' : '#475569', padding: 1 }}
                >
                  {tr.muted ? <VolumeX size={11.5} /> : <Volume2 size={11.5} />}
                </button>
              </div>
            </div>
          ))}
        </div>

        {/* Right Horizontal Scrollable Multi-Track Canvas */}
        <div
          ref={scrollRef}
          onWheel={(e) => {
            if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
              e.preventDefault();
              const factor = e.deltaY < 0 ? 1.2 : 0.83;
              setZoomFactor((z) => Math.max(1, Math.min(14, Number((z * factor).toFixed(2)))));
            }
          }}
          style={{
            flex: 1,
            position: 'relative',
            overflowX: zoomFactor > 1.01 ? 'auto' : 'hidden',
            padding: '22px 6px 6px',
          }}
        >
          <div style={{ position: 'relative', width: trackWidth, display: 'flex', flexDirection: 'column', gap: 4 }}>
            {/* Precision Frame Ruler (also shows auto-new-subtrack hint when dragging segment upward!) */}
            <div
              onDoubleClick={() => setZoomFactor(1)}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
                seekFromClientX(e.clientX);
              }}
              onPointerMove={(e) => {
                const el = scrollRef.current;
                if (el) {
                  const rect = el.getBoundingClientRect();
                  const x = e.clientX - rect.left + el.scrollLeft - 6;
                  setHoverTime(Math.max(0, Math.min(safeDuration, x / pxPerSec)));
                }
                if (e.buttons === 1) seekFromClientX(e.clientX);
              }}
              onPointerLeave={() => setHoverTime(null)}
              onDragOver={(e) => {
                e.preventDefault();
                setFileDragOverTrackId(NEW_SUBTRACK_TARGET);
              }}
              onDragLeave={() => setFileDragOverTrackId(null)}
              onDrop={(e) => handleTrackDrop(e, NEW_SUBTRACK_TARGET)}
              style={{
                position: 'absolute',
                top: -22,
                left: 0,
                right: 0,
                height: 20,
                cursor: 'ew-resize',
                borderBottom: '1px solid rgba(100,116,139,0.28)',
                background:
                  segDrag?.hoverTrackId === NEW_SUBTRACK_TARGET || fileDragOverTrackId === NEW_SUBTRACK_TARGET
                    ? 'rgba(223, 27, 47, 0.16)'
                    : 'rgba(255,255,255,0.48)',
              }}
            >
              {ticks.map((tk, idx) => (
                <div
                  key={idx}
                  style={{
                    position: 'absolute',
                    left: tk.x,
                    bottom: 0,
                    height: tk.major ? 8 : 4,
                    borderLeft: tk.major ? '1px solid rgba(71,85,105,0.55)' : '1px solid rgba(148,163,184,0.5)',
                    fontSize: 9,
                    fontFamily: 'var(--font-mono)',
                    color: '#475569',
                    paddingLeft: 3,
                    whiteSpace: 'nowrap',
                    pointerEvents: 'none',
                  }}
                >
                  {tk.label}
                </div>
              ))}

              {(segDrag?.hoverTrackId === NEW_SUBTRACK_TARGET || fileDragOverTrackId === NEW_SUBTRACK_TARGET) && (
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: 1,
                    transform: 'translateX(-50%)',
                    padding: '1px 10px',
                    borderRadius: 3,
                    background: '#df1b2f',
                    color: '#fff',
                    fontSize: 10,
                    fontWeight: 700,
                    pointerEvents: 'none',
                  }}
                >
                  + 松手自动新建副视频轨并放入此处
                </div>
              )}

              {hoverTime !== null && segDrag?.hoverTrackId !== NEW_SUBTRACK_TARGET && (
                <div
                  style={{
                    position: 'absolute',
                    left: Math.min(trackWidth - 38, hoverTime * pxPerSec + 4),
                    top: 2,
                    padding: '1px 4px',
                    borderRadius: 2,
                    background: '#11151c',
                    color: '#fff',
                    fontSize: 9,
                    fontFamily: 'var(--font-mono)',
                    pointerEvents: 'none',
                  }}
                >
                  {formatTimeAndFrame(hoverTime).frame}F
                </div>
              )}
            </div>

            {/* Render Each Track */}
            {tracks.map((tr) => {
              const isDropHighlight =
                segDrag?.hoverTrackId === tr.id || fileDragOverTrackId === tr.id;

              if (tr.kind === 'video' && tr.isMain) {
                return (
                  <div
                    key={tr.id}
                    ref={(el) => {
                      trackRowRefs.current[tr.id] = el;
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setFileDragOverTrackId(tr.id);
                    }}
                    onDragLeave={() => setFileDragOverTrackId(null)}
                    onDrop={(e) => handleTrackDrop(e, tr.id)}
                    style={{
                      position: 'relative',
                      display: 'flex',
                      alignItems: 'center',
                      width: trackWidth,
                      height: 48,
                      borderRadius: 4,
                      background: mainSegments.length === 0 ? 'rgba(255,255,255,0.42)' : undefined,
                      border: mainSegments.length === 0 ? '1px dashed rgba(148,163,184,0.35)' : undefined,
                      outline: isDropHighlight ? '1.5px dashed #df1b2f' : undefined,
                      opacity: tr.visible ? 1 : 0.45,
                    }}
                  >
                    {mainSegments.length === 0 && (
                      <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: '#64748b', pointerEvents: 'none' }}>
                        主视频轨 V1（可从左侧素材库、本地文件或副轨拖入）
                      </span>
                    )}
                    {mainSegments.map((seg, segIdx) =>
                      renderVideoSegmentCard(seg, segIdx, mainStartTimes.get(seg.id) ?? 0, true),
                    )}
                  </div>
                );
              }

              if (tr.kind === 'video') {
                const subSegs = videoSegments.filter((s) => s.trackId === tr.id);
                return (
                  <div
                    key={tr.id}
                    ref={(el) => {
                      trackRowRefs.current[tr.id] = el;
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setFileDragOverTrackId(tr.id);
                    }}
                    onDragLeave={() => setFileDragOverTrackId(null)}
                    onDrop={(e) => handleTrackDrop(e, tr.id)}
                    style={{
                      position: 'relative',
                      width: trackWidth,
                      height: 48,
                      borderRadius: 4,
                      background: isDropHighlight ? 'rgba(223, 27, 47, 0.12)' : 'rgba(255,255,255,0.48)',
                      border: isDropHighlight ? '1.5px dashed #df1b2f' : '1px dashed rgba(148,163,184,0.35)',
                      opacity: tr.visible ? 1 : 0.4,
                    }}
                  >
                    {subSegs.length === 0 && (
                      <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: '#64748b', pointerEvents: 'none' }}>
                        副视频轨（直接拖入本地视频、左侧素材，或把主轨片段往上拖入此处）
                      </span>
                    )}
                    {subSegs.map((seg, idx) => renderVideoSegmentCard(seg, idx, seg.timelineStart, false))}
                  </div>
                );
              }

              // Audio Track
              const trackAudios = audioSegments.filter((a) => a.trackId === tr.id);
              return (
                <div
                  key={tr.id}
                  onDragOver={(e) => {
                    e.preventDefault();
                    setFileDragOverTrackId(tr.id);
                  }}
                  onDragLeave={() => setFileDragOverTrackId(null)}
                  onDrop={(e) => handleTrackDrop(e, tr.id)}
                  style={{
                    position: 'relative',
                    width: trackWidth,
                    height: 30,
                    borderRadius: 4,
                    background: isDropHighlight ? 'rgba(223, 27, 47, 0.12)' : 'rgba(255,255,255,0.54)',
                    border: isDropHighlight ? '1.5px dashed #df1b2f' : '1px solid rgba(148,163,184,0.28)',
                    opacity: tr.muted ? 0.45 : 1,
                  }}
                >
                  {trackAudios.length === 0 && (
                    <span style={{ position: 'absolute', left: 8, top: '50%', transform: 'translateY(-50%)', fontSize: 10, color: '#64748b', pointerEvents: 'none' }}>
                      {tr.name}（可直接拖入 MP3 / WAV / AAC 音乐文件或视频分离音频）
                    </span>
                  )}
                  {trackAudios.map((aud) => {
                    const dur = Math.max(0.2, (aud.sourceOut - aud.sourceIn) / Math.max(0.25, aud.playbackRate));
                    const w = Math.max(40, (dur / safeDuration) * trackWidth);
                    const left = Math.min(trackWidth - w, aud.timelineStart * pxPerSec);
                    const isSel = aud.id === selectedAudioId;
                    const fadeInPct = Math.min(45, (aud.fadeInSec / dur) * 100);
                    const fadeOutPct = Math.min(45, (aud.fadeOutSec / dur) * 100);
                    return (
                      <div
                        key={aud.id}
                        onPointerDown={(e) => {
                          e.stopPropagation();
                          onSelectAudioSeg(aud.id);
                          e.currentTarget.setPointerCapture(e.pointerId);
                          const sx = e.clientX;
                          const origStart = aud.timelineStart;
                          const onMove = (ev: PointerEvent) => {
                            onMoveAudioSegment(aud.id, Math.max(0, Number((origStart + (ev.clientX - sx) / pxPerSec).toFixed(2))));
                          };
                          const onUp = () => {
                            window.removeEventListener('pointermove', onMove);
                            window.removeEventListener('pointerup', onUp);
                          };
                          window.addEventListener('pointermove', onMove);
                          window.addEventListener('pointerup', onUp);
                        }}
                        style={{
                          position: 'absolute',
                          left,
                          top: 2,
                          width: w,
                          height: 24,
                          borderRadius: 3,
                          padding: '0 8px',
                          background: aud.muted ? '#94a3b8' : '#1e293b',
                          border: isSel ? '1.5px solid #df1b2f' : '1px solid rgba(255,255,255,0.45)',
                          color: '#fff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          cursor: 'ew-resize',
                          overflow: 'hidden',
                        }}
                      >
                        {(fadeInPct > 0 || fadeOutPct > 0) && (
                          <svg viewBox="0 0 100 100" preserveAspectRatio="none" style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none' }}>
                            <polygon
                              points={`0,100 ${fadeInPct},0 ${100 - fadeOutPct},0 100,100`}
                              fill="rgba(223, 27, 47, 0.25)"
                            />
                          </svg>
                        )}
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            const sx = e.clientX;
                            const origIn = aud.sourceIn;
                            const origStart = aud.timelineStart;
                            const onMove = (ev: PointerEvent) => {
                              const dt = (ev.clientX - sx) / pxPerSec;
                              const nextIn = Math.max(0, Math.min(aud.sourceOut - 0.25, origIn + dt));
                              onTrimAudioSegment(aud.id, Number(nextIn.toFixed(3)), aud.sourceOut, Math.max(0, origStart + (nextIn - origIn)));
                            };
                            const onUp = () => {
                              window.removeEventListener('pointermove', onMove);
                              window.removeEventListener('pointerup', onUp);
                            };
                            window.addEventListener('pointermove', onMove);
                            window.addEventListener('pointerup', onUp);
                          }}
                          style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 5, background: 'rgba(255,255,255,0.4)', cursor: 'ew-resize' }}
                        />
                        <div
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            e.currentTarget.setPointerCapture(e.pointerId);
                            const sx = e.clientX;
                            const origOut = aud.sourceOut;
                            const onMove = (ev: PointerEvent) => {
                              const dt = (ev.clientX - sx) / pxPerSec;
                              const nextOut = Math.min(aud.maxSourceDuration, Math.max(aud.sourceIn + 0.25, origOut + dt));
                              onTrimAudioSegment(aud.id, aud.sourceIn, Number(nextOut.toFixed(3)), aud.timelineStart);
                            };
                            const onUp = () => {
                              window.removeEventListener('pointermove', onMove);
                              window.removeEventListener('pointerup', onUp);
                            };
                            window.addEventListener('pointermove', onMove);
                            window.addEventListener('pointerup', onUp);
                          }}
                          style={{ position: 'absolute', right: 0, top: 0, bottom: 0, width: 5, background: 'rgba(255,255,255,0.4)', cursor: 'ew-resize' }}
                        />
                        <span style={{ position: 'relative', zIndex: 2, fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                          ♪ {aud.name} ({Math.round(aud.volume * 100)}%)
                        </span>
                      </div>
                    );
                  })}
                </div>
              );
            })}

            {/* Playhead Needle */}
            <div
              style={{
                position: 'absolute',
                top: -22,
                bottom: 0,
                left: Math.min(trackWidth - 2, playheadTime * pxPerSec),
                width: 1.5,
                background: '#df1b2f',
                pointerEvents: 'none',
                zIndex: 14,
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: -5,
                  width: 11,
                  height: 10,
                  background: '#df1b2f',
                  clipPath: 'polygon(0 0, 100% 0, 100% 55%, 50% 100%, 0 55%)',
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </motion.section>
  );
};
