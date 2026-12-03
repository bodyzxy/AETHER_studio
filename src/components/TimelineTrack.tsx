import React, { useMemo, useRef, useState } from 'react';
import { Reorder, motion } from 'motion/react';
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
  ZoomIn,
  ZoomOut,
  X,
} from 'lucide-react';
import type { AudioSegment, VideoSegment } from '../types/grading';

interface TimelineTrackProps {
  videoSegments: VideoSegment[];
  audioSegments: AudioSegment[];
  selectedSegId: string | null;
  selectedAudioId: string | null;
  playheadTime: number;
  totalDuration: number;
  sourceTotalDuration: number;
  isPlaying: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onSelectVideoSeg: (id: string) => void;
  onSelectAudioSeg: (id: string) => void;
  onSeek: (time: number) => void;
  onTogglePlay: () => void;
  onSplitAtPlayhead: () => void;
  onDetachAudio: () => void;
  onToggleMuteSelected: () => void;
  onDeleteSelected: () => void;
  onReorderVideoSegments: (next: VideoSegment[]) => void;
  onMoveAudioSegment: (id: string, nextStart: number) => void;
  onClose: () => void;
}

const FPS = 24;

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
      gap: 5,
      height: 26,
      padding: '0 9px',
      borderRadius: 4,
      border: active
        ? '1px solid #df1b2f'
        : '1px solid rgba(148, 163, 184, 0.36)',
      background: active
        ? '#df1b2f'
        : 'rgba(255, 255, 255, 0.72)',
      color: active ? '#ffffff' : danger ? '#c8192b' : '#151922',
      fontSize: 11.5,
      fontWeight: 560,
      letterSpacing: '-0.01em',
      cursor: disabled ? 'not-allowed' : 'pointer',
      opacity: disabled ? 0.38 : 1,
      transition: 'background 140ms ease, border-color 140ms ease',
      ...style,
    }}
    {...rest}
  >
    {children}
  </button>
);

export const TimelineTrack: React.FC<TimelineTrackProps> = ({
  videoSegments,
  audioSegments,
  selectedSegId,
  selectedAudioId,
  playheadTime,
  totalDuration,
  sourceTotalDuration,
  isPlaying,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onSelectVideoSeg,
  onSelectAudioSeg,
  onSeek,
  onTogglePlay,
  onSplitAtPlayhead,
  onDetachAudio,
  onToggleMuteSelected,
  onDeleteSelected,
  onReorderVideoSegments,
  onMoveAudioSegment,
  onClose,
}) => {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [pxPerSec, setPxPerSec] = useState<number>(84); // 24..360 px/s for frame-level zoom
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  const selectedVideo = videoSegments.find((v) => v.id === selectedSegId);
  const selectedAudio = audioSegments.find((a) => a.id === selectedAudioId);
  const isSelectedMuted = selectedVideo ? selectedVideo.muted : selectedAudio?.muted ?? false;

  const trackWidth = Math.max(720, (totalDuration + 3) * pxPerSec);
  const { tc, frame } = formatTimeAndFrame(playheadTime);

  const seekFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 10;
    const raw = Math.max(0, Math.min(totalDuration, x / pxPerSec));
    // Snap cleanly to exact frame boundaries when zoomed in
    const snapped = pxPerSec >= 120 ? Math.round(raw * FPS) / FPS : raw;
    onSeek(snapped);
  };

  const stepFrame = (deltaFrames: number) => {
    const next = Math.max(0, Math.min(totalDuration, playheadTime + deltaFrames / FPS));
    onSeek(Number(next.toFixed(4)));
  };

  // Build adaptive ruler ticks (seconds vs sub-second frames)
  const ticks = useMemo(() => {
    const list: { x: number; label?: string; major: boolean }[] = [];
    const maxSec = Math.ceil(totalDuration) + 3;
    if (pxPerSec >= 160) {
      // Frame-level ticks (every 2 frames, major every 12 frames = 0.5s)
      const totalFrames = maxSec * FPS;
      for (let f = 0; f <= totalFrames; f += 2) {
        const major = f % 12 === 0;
        list.push({
          x: (f / FPS) * pxPerSec,
          major,
          label: major ? `${(f / FPS).toFixed(1)}s · ${f}f` : undefined,
        });
      }
    } else {
      const step = pxPerSec < 45 ? 2 : 1;
      for (let s = 0; s <= maxSec; s += step) {
        list.push({ x: s * pxPerSec, major: true, label: `${s}s` });
        if (pxPerSec >= 75) {
          list.push({ x: (s + 0.5) * pxPerSec, major: false });
        }
      }
    }
    return list;
  }, [pxPerSec, totalDuration]);

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.18 }}
      style={{
        background: 'rgba(245, 248, 252, 0.86)',
        backdropFilter: 'blur(24px)',
        border: '1px solid rgba(255, 255, 255, 0.92)',
        boxShadow: '0 14px 36px -12px rgba(15, 23, 42, 0.16)',
        borderRadius: 10,
        padding: '8px 12px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      {/* Crisp Sharp-Edged Practical Editing Toolbar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
          <SharpBtn onClick={onUndo} disabled={!canUndo} title="撤销 (Ctrl+Z)">
            <Undo2 size={12} />
            <span>撤销</span>
          </SharpBtn>
          <SharpBtn onClick={onRedo} disabled={!canRedo} title="重做 (Ctrl+Shift+Z)">
            <Redo2 size={12} />
            <span>重做</span>
          </SharpBtn>

          <span style={{ width: 1, height: 16, background: 'rgba(148,163,184,0.32)', margin: '0 2px' }} />

          <SharpBtn active={isPlaying} onClick={onTogglePlay}>
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            <span>{isPlaying ? '暂停' : '播放'}</span>
          </SharpBtn>

          <SharpBtn onClick={() => stepFrame(-1)} title="后退 1 帧">
            <ChevronLeft size={12} />
            <span>-1帧</span>
          </SharpBtn>
          <SharpBtn onClick={() => stepFrame(1)} title="前进 1 帧">
            <span>+1帧</span>
            <ChevronRight size={12} />
          </SharpBtn>

          <div
            className="tabular-nums"
            style={{
              height: 26,
              padding: '0 9px',
              borderRadius: 4,
              border: '1px solid rgba(148,163,184,0.28)',
              background: 'rgba(255,255,255,0.65)',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
            }}
          >
            <span>{tc}</span>
            <span style={{ color: '#df1b2f' }}>#{frame}F</span>
          </div>

          <span style={{ width: 1, height: 16, background: 'rgba(148,163,184,0.32)', margin: '0 2px' }} />

          <SharpBtn onClick={onSplitAtPlayhead} title="在当前帧切割片段">
            <Scissors size={12} color="#df1b2f" />
            <span>切割</span>
          </SharpBtn>

          <SharpBtn
            onClick={onDetachAudio}
            disabled={!selectedVideo || selectedVideo.audioDetached}
            title="将选中视频段声音分离到独立音频轨"
          >
            <Music2 size={12} />
            <span>分离音频</span>
          </SharpBtn>

          <SharpBtn onClick={onToggleMuteSelected}>
            {isSelectedMuted ? <VolumeX size={12} color="#df1b2f" /> : <Volume2 size={12} />}
            <span>{isSelectedMuted ? '取消静音' : '静音'}</span>
          </SharpBtn>

          <SharpBtn danger onClick={onDeleteSelected}>
            <Trash2 size={12} />
            <span>删除</span>
          </SharpBtn>
        </div>

        {/* Right: Frame Zoom Controls & Active Segment Indicator */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {selectedVideo && (
            <span
              style={{
                fontSize: 11,
                color: '#4a5565',
                padding: '0 8px',
                height: 24,
                borderRadius: 4,
                background: 'rgba(223,27,47,0.08)',
                border: '1px solid rgba(223,27,47,0.2)',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              正在调色选中段：<strong>{selectedVideo.nodes.length} 节点</strong>
            </span>
          )}

          <SharpBtn onClick={() => setPxPerSec((z) => Math.max(24, z - 36))} style={{ padding: '0 6px' }} title="缩小时间轴">
            <ZoomOut size={12} />
          </SharpBtn>
          <input
            type="range"
            min={24}
            max={360}
            step={6}
            value={pxPerSec}
            onChange={(e) => setPxPerSec(Number(e.target.value))}
            title="拖动缩放时间轴到单帧精度"
            style={{ width: 84, accentColor: '#df1b2f', cursor: 'pointer' }}
          />
          <SharpBtn onClick={() => setPxPerSec((z) => Math.min(360, z + 36))} style={{ padding: '0 6px' }} title="放大到帧级视图">
            <ZoomIn size={12} />
          </SharpBtn>

          <SharpBtn onClick={onClose} style={{ padding: '0 6px' }} title="收起轨道">
            <X size={12} />
          </SharpBtn>
        </div>
      </div>

      {/* Frame-Scrubbable Multi-Track Lane */}
      <div
        ref={scrollRef}
        onWheel={(e) => {
          if (e.ctrlKey || Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            e.preventDefault();
            setPxPerSec((z) => Math.max(24, Math.min(360, z + (e.deltaY < 0 ? 22 : -22))));
          }
        }}
        style={{
          position: 'relative',
          overflowX: 'auto',
          borderRadius: 6,
          background: '#e5ebf2',
          border: '1px solid rgba(148, 163, 184, 0.32)',
          padding: '24px 10px 8px',
        }}
      >
        <div style={{ position: 'relative', width: trackWidth, display: 'flex', flexDirection: 'column', gap: 5 }}>
          {/* Precision Frame Ruler (Click/Drag to Scrub Exact Frame!) */}
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              const el = scrollRef.current;
              if (el) {
                const rect = el.getBoundingClientRect();
                const x = e.clientX - rect.left + el.scrollLeft - 10;
                setHoverTime(Math.max(0, Math.min(totalDuration, x / pxPerSec)));
              }
              if (e.buttons === 1) seekFromClientX(e.clientX);
            }}
            onPointerLeave={() => setHoverTime(null)}
            style={{
              position: 'absolute',
              top: -24,
              left: 0,
              right: 0,
              height: 22,
              cursor: 'ew-resize',
              borderBottom: '1px solid rgba(100,116,139,0.28)',
              background: 'rgba(255,255,255,0.45)',
            }}
          >
            {ticks.map((tk, idx) => (
              <div
                key={idx}
                style={{
                  position: 'absolute',
                  left: tk.x,
                  bottom: 0,
                  height: tk.major ? 9 : 4,
                  borderLeft: tk.major
                    ? '1px solid rgba(71,85,105,0.55)'
                    : '1px solid rgba(148,163,184,0.5)',
                  fontSize: 9.5,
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

            {hoverTime !== null && (
              <div
                style={{
                  position: 'absolute',
                  left: hoverTime * pxPerSec + 4,
                  top: 2,
                  padding: '1px 5px',
                  borderRadius: 3,
                  background: '#11151c',
                  color: '#fff',
                  fontSize: 9.5,
                  fontFamily: 'var(--font-mono)',
                  pointerEvents: 'none',
                }}
              >
                {formatTimeAndFrame(hoverTime).frame}F
              </div>
            )}
          </div>

          {/* Main Video Track with Real Filmstrip Frames & Per-Segment Grade Indicator */}
          <Reorder.Group
            axis="x"
            values={videoSegments}
            onReorder={onReorderVideoSegments}
            style={{
              listStyle: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 2,
              minHeight: 50,
            }}
          >
            {videoSegments.map((seg, segIdx) => {
              const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
              const segW = Math.max(58, dur * pxPerSec - 2);
              const isSel = seg.id === selectedSegId;

              // Slice matching filmstrip thumbnails for this segment's [sourceIn .. sourceOut]
              const thumbs = seg.thumbnails ?? [];
              const thumbSlices: string[] = [];
              if (thumbs.length > 0) {
                const count = Math.max(2, Math.min(16, Math.floor(segW / 54)));
                for (let k = 0; k < count; k++) {
                  const tPos = seg.sourceIn + ((k + 0.5) / count) * dur;
                  const ratio = Math.max(0, Math.min(0.999, tPos / Math.max(0.5, sourceTotalDuration)));
                  const tIdx = Math.min(thumbs.length - 1, Math.floor(ratio * thumbs.length));
                  thumbSlices.push(thumbs[tIdx]);
                }
              }

              return (
                <Reorder.Item
                  key={seg.id}
                  value={seg}
                  onClick={() => {
                    onSelectVideoSeg(seg.id);
                    // Jump playhead into this segment if currently outside it, so user sees it immediately
                    let segStart = 0;
                    for (let i = 0; i < segIdx; i++) {
                      segStart += Math.max(0.2, videoSegments[i].sourceOut - videoSegments[i].sourceIn);
                    }
                    if (playheadTime < segStart || playheadTime > segStart + dur) {
                      onSeek(segStart + 0.02);
                    }
                  }}
                  style={{
                    position: 'relative',
                    width: segW,
                    height: 50,
                    borderRadius: 4,
                    background: `linear-gradient(135deg, ${seg.palette[0]}, ${seg.palette[1]})`,
                    border: isSel ? '2px solid #df1b2f' : '1px solid rgba(15, 23, 42, 0.25)',
                    color: '#fff',
                    cursor: 'grab',
                    overflow: 'hidden',
                    flexShrink: 0,
                    display: 'flex',
                  }}
                >
                  {/* Continuous Filmstrip Frames */}
                  {thumbSlices.length > 0 && (
                    <div style={{ position: 'absolute', inset: 0, display: 'flex' }}>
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

                  {/* Segment Overlay Info */}
                  <div
                    style={{
                      position: 'relative',
                      zIndex: 2,
                      width: '100%',
                      padding: '3px 6px',
                      background: 'linear-gradient(180deg, rgba(10,14,20,0.68) 0%, transparent 55%, rgba(10,14,20,0.72) 100%)',
                      display: 'flex',
                      flexDirection: 'column',
                      justifyContent: 'space-between',
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 4 }}>
                      <span style={{ fontSize: 10, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        #{segIdx + 1} {seg.name}
                      </span>
                      <span
                        style={{
                          fontSize: 9,
                          fontFamily: 'var(--font-mono)',
                          padding: '1px 4px',
                          borderRadius: 2,
                          background: 'rgba(223, 27, 47, 0.85)',
                          flexShrink: 0,
                        }}
                      >
                        {seg.nodes.length}调色层
                      </span>
                    </div>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.9 }}>
                      <span>{dur.toFixed(2)}s ({Math.round(dur * FPS)}F)</span>
                      <span>{seg.audioDetached ? '已拆音轨' : seg.muted ? '静音' : '音画同步'}</span>
                    </div>
                  </div>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>

          {/* Detached Audio Track */}
          <div
            style={{
              position: 'relative',
              height: 28,
              borderRadius: 4,
              background: 'rgba(255, 255, 255, 0.52)',
              border: '1px solid rgba(148, 163, 184, 0.28)',
            }}
          >
            {audioSegments.length === 0 && (
              <span
                style={{
                  position: 'absolute',
                  left: 8,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: 10,
                  color: '#64748b',
                }}
              >
                独立音频轨（选中视频片段后点击「分离音频」）
              </span>
            )}

            {audioSegments.map((aud) => {
              const dur = Math.max(0.2, aud.sourceOut - aud.sourceIn);
              const w = Math.max(48, dur * pxPerSec);
              const left = aud.timelineStart * pxPerSec;
              const isSel = aud.id === selectedAudioId;

              return (
                <div
                  key={aud.id}
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    onSelectAudioSeg(aud.id);
                    e.currentTarget.setPointerCapture(e.pointerId);
                    const startX = e.clientX;
                    const origStart = aud.timelineStart;
                    const onMove = (ev: PointerEvent) => {
                      const next = Math.max(0, origStart + (ev.clientX - startX) / pxPerSec);
                      onMoveAudioSegment(aud.id, Number(next.toFixed(2)));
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
                    height: 22,
                    borderRadius: 3,
                    padding: '0 7px',
                    background: aud.muted ? '#94a3b8' : '#1e293b',
                    border: isSel ? '1.5px solid #df1b2f' : '1px solid rgba(255,255,255,0.45)',
                    color: '#fff',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 6,
                    cursor: 'ew-resize',
                    overflow: 'hidden',
                  }}
                >
                  <span style={{ fontSize: 10, fontWeight: 600, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                    ♪ {aud.name}
                  </span>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 1.5, height: 12 }}>
                    {aud.waveform.slice(0, 16).map((v, i) => (
                      <span
                        key={i}
                        style={{
                          width: 2,
                          height: `${Math.max(25, v * 100)}%`,
                          background: aud.muted ? 'rgba(255,255,255,0.5)' : '#df1b2f',
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Sharp Precision Playhead Line */}
          <div
            style={{
              position: 'absolute',
              top: -24,
              bottom: 0,
              left: playheadTime * pxPerSec,
              width: 1.5,
              background: '#df1b2f',
              pointerEvents: 'none',
              zIndex: 12,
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
    </motion.section>
  );
};
