import React, { useEffect, useMemo, useRef, useState } from 'react';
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
      border: active ? '1px solid #df1b2f' : '1px solid rgba(148, 163, 184, 0.36)',
      background: active ? '#df1b2f' : 'rgba(255, 255, 255, 0.78)',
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
  const [containerWidth, setContainerWidth] = useState<number>(780);
  const [zoomFactor, setZoomFactor] = useState<number>(1);
  const [hoverTime, setHoverTime] = useState<number | null>(null);

  // Measure actual timeline width so clips always fill 100% width with ZERO blank tail
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const measure = () => {
      const w = Math.max(320, el.clientWidth - 16);
      setContainerWidth(w);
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

  const seekFromClientX = (clientX: number) => {
    const el = scrollRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft - 8;
    const raw = Math.max(0, Math.min(safeDuration, x / pxPerSec));
    const snapped = pxPerSec >= 120 ? Math.round(raw * FPS) / FPS : raw;
    onSeek(snapped);
  };

  const stepFrame = (deltaFrames: number) => {
    const next = Math.max(0, Math.min(safeDuration, playheadTime + deltaFrames / FPS));
    onSeek(Number(next.toFixed(4)));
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

  return (
    <motion.section
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 10 }}
      transition={{ duration: 0.16 }}
      style={{
        background: 'rgba(245, 248, 252, 0.88)',
        backdropFilter: 'blur(24px)',
        border: '1px solid rgba(255, 255, 255, 0.92)',
        boxShadow: '0 14px 36px -12px rgba(15, 23, 42, 0.16)',
        borderRadius: 8,
        padding: '8px 12px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 7,
      }}
    >
      {/* Crisp Minimalist Editing Toolbar (No manual zoom slider/buttons!) */}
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

          <SharpBtn active={isPlaying} onClick={onTogglePlay} disabled={videoSegments.length === 0}>
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            <span>{isPlaying ? '暂停' : '播放'}</span>
          </SharpBtn>

          <SharpBtn onClick={() => stepFrame(-1)} disabled={videoSegments.length === 0} title="后退 1 帧 (←)">
            <ChevronLeft size={12} />
            <span>-1帧</span>
          </SharpBtn>
          <SharpBtn onClick={() => stepFrame(1)} disabled={videoSegments.length === 0} title="前进 1 帧 (→)">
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
              background: 'rgba(255,255,255,0.68)',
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

          <SharpBtn onClick={onSplitAtPlayhead} disabled={videoSegments.length === 0} title="在当前帧切割">
            <Scissors size={12} color="#df1b2f" />
            <span>切割</span>
          </SharpBtn>

          <SharpBtn
            onClick={onDetachAudio}
            disabled={!selectedVideo || selectedVideo.audioDetached}
            title="分离视频声音到独立音频轨"
          >
            <Music2 size={12} />
            <span>分离音频</span>
          </SharpBtn>

          <SharpBtn onClick={onToggleMuteSelected} disabled={!selectedVideo && !selectedAudio}>
            {isSelectedMuted ? <VolumeX size={12} color="#df1b2f" /> : <Volume2 size={12} />}
            <span>{isSelectedMuted ? '取消静音' : '静音'}</span>
          </SharpBtn>

          <SharpBtn danger onClick={onDeleteSelected} disabled={(!selectedVideo || videoSegments.length <= 1) && !selectedAudio}>
            <Trash2 size={12} />
            <span>删除</span>
          </SharpBtn>
        </div>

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
              独立调色段：<strong>{selectedVideo.nodes.length} 节点</strong>
            </span>
          )}
          <span style={{ fontSize: 10.5, color: '#64748b' }}>
            滚轮直接缩放轨道{zoomFactor > 1.05 ? ` (${zoomFactor.toFixed(1)}x · 双击标尺复位)` : ''}
          </span>
          <SharpBtn onClick={onClose} style={{ padding: '0 6px' }} title="收起轨道">
            <X size={12} />
          </SharpBtn>
        </div>
      </div>

      {/* Auto-Fit Frame-Scrubbable Multi-Track Lane */}
      <div
        ref={scrollRef}
        onWheel={(e) => {
          e.preventDefault();
          const factor = e.deltaY < 0 ? 1.2 : 0.83;
          setZoomFactor((z) => Math.max(1, Math.min(14, Number((z * factor).toFixed(2)))));
        }}
        style={{
          position: 'relative',
          overflowX: zoomFactor > 1.01 ? 'auto' : 'hidden',
          borderRadius: 5,
          background: '#e5ebf2',
          border: '1px solid rgba(148, 163, 184, 0.32)',
          padding: '24px 8px 8px',
        }}
      >
        {videoSegments.length === 0 ? (
          <div
            style={{
              height: 76,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 11.5,
              color: '#64748b',
            }}
          >
            暂无视频片段，请先导入视频文件
          </div>
        ) : (
          <div style={{ position: 'relative', width: trackWidth, display: 'flex', flexDirection: 'column', gap: 5 }}>
            {/* Precision Frame Ruler */}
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
                  const x = e.clientX - rect.left + el.scrollLeft - 8;
                  setHoverTime(Math.max(0, Math.min(safeDuration, x / pxPerSec)));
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
                background: 'rgba(255,255,255,0.48)',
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
                    borderLeft: tk.major ? '1px solid rgba(71,85,105,0.55)' : '1px solid rgba(148,163,184,0.5)',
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
                    left: Math.min(trackWidth - 42, hoverTime * pxPerSec + 4),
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

            {/* Main Video Track (Fills 100% track width seamlessly!) */}
            <Reorder.Group
              axis="x"
              values={videoSegments}
              onReorder={onReorderVideoSegments}
              style={{
                listStyle: 'none',
                display: 'flex',
                alignItems: 'center',
                width: trackWidth,
                minHeight: 52,
              }}
            >
              {videoSegments.map((seg, segIdx) => {
                const dur = Math.max(0.2, seg.sourceOut - seg.sourceIn);
                const segW = Math.max(40, (dur / safeDuration) * trackWidth - (segIdx < videoSegments.length - 1 ? 2 : 0));
                const isSel = seg.id === selectedSegId;

                const thumbs = seg.thumbnails ?? [];
                const thumbSlices: string[] = [];
                if (thumbs.length > 0) {
                  const count = Math.max(2, Math.min(20, Math.floor(segW / 48)));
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
                      marginRight: segIdx < videoSegments.length - 1 ? 2 : 0,
                      height: 52,
                      borderRadius: 4,
                      background: '#161b22',
                      border: isSel ? '2px solid #df1b2f' : '1px solid rgba(15, 23, 42, 0.28)',
                      color: '#fff',
                      cursor: 'grab',
                      overflow: 'hidden',
                      flexShrink: 0,
                      display: 'flex',
                    }}
                  >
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
                              borderRight: '1px solid rgba(0,0,0,0.25)',
                            }}
                          />
                        ))}
                      </div>
                    )}

                    <div
                      style={{
                        position: 'relative',
                        zIndex: 2,
                        width: '100%',
                        padding: '3px 6px',
                        background: 'linear-gradient(180deg, rgba(10,14,20,0.72) 0%, transparent 55%, rgba(10,14,20,0.75) 100%)',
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
                            background: 'rgba(223, 27, 47, 0.88)',
                            flexShrink: 0,
                          }}
                        >
                          {seg.nodes.length}调色层
                        </span>
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.92 }}>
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
                width: trackWidth,
                height: 28,
                borderRadius: 4,
                background: 'rgba(255, 255, 255, 0.54)',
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
                const w = Math.max(40, (dur / safeDuration) * trackWidth);
                const left = Math.min(trackWidth - w, aud.timelineStart * pxPerSec);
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

            {/* Sharp Precision Playhead Needle */}
            <div
              style={{
                position: 'absolute',
                top: -24,
                bottom: 0,
                left: Math.min(trackWidth - 2, playheadTime * pxPerSec),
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
        )}
      </div>
    </motion.section>
  );
};
