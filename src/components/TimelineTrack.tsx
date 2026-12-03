import React, { useRef } from 'react';
import { Reorder, motion } from 'motion/react';
import {
  Scissors,
  Volume2,
  VolumeX,
  Music2,
  Trash2,
  Play,
  Pause,
  GripHorizontal,
  X,
} from 'lucide-react';
import type { AudioSegment, VideoSegment } from '../types/grading';
import { GlassButton } from './GlassButton';

interface TimelineTrackProps {
  videoSegments: VideoSegment[];
  audioSegments: AudioSegment[];
  selectedSegId: string | null;
  selectedAudioId: string | null;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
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

const PX_PER_SEC = 44;

function formatSec(t: number): string {
  const m = Math.floor(t / 60);
  const s = Math.floor(t % 60);
  const f = Math.floor((t % 1) * 24);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}:${String(f).padStart(2, '0')}`;
}

export const TimelineTrack: React.FC<TimelineTrackProps> = ({
  videoSegments,
  audioSegments,
  selectedSegId,
  selectedAudioId,
  playheadTime,
  totalDuration,
  isPlaying,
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
  const trackContainerRef = useRef<HTMLDivElement | null>(null);
  const selectedVideo = videoSegments.find((v) => v.id === selectedSegId);
  const selectedAudio = audioSegments.find((a) => a.id === selectedAudioId);

  const trackWidth = Math.max(640, (totalDuration + 4) * PX_PER_SEC);

  const seekFromClientX = (clientX: number) => {
    const el = trackContainerRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const x = clientX - rect.left + el.scrollLeft;
    const t = Math.max(0, Math.min(totalDuration, x / PX_PER_SEC));
    onSeek(t);
  };

  const isSelectedMuted = selectedVideo ? selectedVideo.muted : selectedAudio?.muted ?? false;

  return (
    <motion.section
      initial={{ opacity: 0, y: 14 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 12 }}
      transition={{ type: 'spring', stiffness: 400, damping: 32 }}
      className="glass-panel"
      style={{
        padding: '9px 14px 10px',
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
      }}
    >
      {/* Jianying-style Edit Action Bar */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
          <GlassButton active={isPlaying} onClick={onTogglePlay} style={{ padding: '5px 11px', fontSize: 11.5 }}>
            {isPlaying ? <Pause size={12} /> : <Play size={12} />}
            <span>{isPlaying ? '暂停' : '播放'}</span>
          </GlassButton>

          <span
            className="tabular-nums"
            style={{
              fontSize: 11.5,
              fontFamily: 'var(--font-mono)',
              fontWeight: 600,
              padding: '4px 10px',
              borderRadius: 999,
              background: 'rgba(148, 163, 184, 0.16)',
            }}
          >
            {formatSec(playheadTime)} / {formatSec(totalDuration)}
          </span>

          <span style={{ width: 1, height: 15, background: 'rgba(134,146,162,0.28)' }} />

          <GlassButton onClick={onSplitAtPlayhead} style={{ padding: '5px 10px', fontSize: 11.5 }} title="在红线位置切割视频片段">
            <Scissors size={12} color="#df1b2f" />
            <span>切割</span>
          </GlassButton>

          <GlassButton
            onClick={onDetachAudio}
            disabled={!selectedVideo || selectedVideo.audioDetached}
            style={{
              padding: '5px 10px',
              fontSize: 11.5,
              opacity: !selectedVideo || selectedVideo.audioDetached ? 0.45 : 1,
            }}
            title="将选中视频段的声音分离到独立音频轨"
          >
            <Music2 size={12} />
            <span>声音分离</span>
          </GlassButton>

          <GlassButton onClick={onToggleMuteSelected} style={{ padding: '5px 10px', fontSize: 11.5 }}>
            {isSelectedMuted ? <VolumeX size={12} color="#df1b2f" /> : <Volume2 size={12} />}
            <span>{isSelectedMuted ? '取消静音' : '静音'}</span>
          </GlassButton>

          <GlassButton onClick={onDeleteSelected} style={{ padding: '5px 10px', fontSize: 11.5 }}>
            <Trash2 size={12} />
            <span>删除片段</span>
          </GlassButton>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
            拖动视频段可调整前后顺序 · 拖动音频段可左右对齐时间
          </span>
          <GlassButton onClick={onClose} style={{ padding: '4px 7px' }} title="收起剪辑轨道">
            <X size={12} />
          </GlassButton>
        </div>
      </div>

      {/* Scrollable Multi-Track Lane */}
      <div
        ref={trackContainerRef}
        style={{
          position: 'relative',
          overflowX: 'auto',
          borderRadius: 14,
          background: 'rgba(232, 238, 245, 0.65)',
          border: '1px solid rgba(255,255,255,0.9)',
          padding: '24px 10px 10px',
        }}
      >
        <div style={{ position: 'relative', width: trackWidth, display: 'flex', flexDirection: 'column', gap: 7 }}>
          {/* Interactive Time Ruler */}
          <div
            onPointerDown={(e) => {
              e.currentTarget.setPointerCapture(e.pointerId);
              seekFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (e.buttons === 1) seekFromClientX(e.clientX);
            }}
            style={{
              position: 'absolute',
              top: -22,
              left: 0,
              right: 0,
              height: 20,
              cursor: 'ew-resize',
              borderBottom: '1px solid rgba(148,163,184,0.32)',
            }}
          >
            {Array.from({ length: Math.ceil(totalDuration) + 4 }).map((_, sec) => (
              <div
                key={sec}
                style={{
                  position: 'absolute',
                  left: sec * PX_PER_SEC,
                  bottom: 0,
                  height: sec % 2 === 0 ? 8 : 4,
                  borderLeft: '1px solid rgba(100,116,139,0.4)',
                  fontSize: 9.5,
                  fontFamily: 'var(--font-mono)',
                  color: 'var(--text-muted)',
                  paddingLeft: 3,
                }}
              >
                {sec % 2 === 0 ? `${sec}s` : ''}
              </div>
            ))}
          </div>

          {/* Main Video Track (Reorderable horizontal segments) */}
          <Reorder.Group
            axis="x"
            values={videoSegments}
            onReorder={onReorderVideoSegments}
            style={{
              listStyle: 'none',
              display: 'flex',
              alignItems: 'center',
              gap: 3,
              minHeight: 42,
            }}
          >
            {videoSegments.map((seg) => {
              const dur = Math.max(0.4, seg.sourceOut - seg.sourceIn);
              const segW = Math.max(66, dur * PX_PER_SEC - 3);
              const isSel = seg.id === selectedSegId;
              return (
                <Reorder.Item
                  key={seg.id}
                  value={seg}
                  onClick={() => onSelectVideoSeg(seg.id)}
                  style={{
                    width: segW,
                    height: 42,
                    borderRadius: 11,
                    padding: '4px 8px',
                    background: `linear-gradient(135deg, ${seg.palette[0]}, ${seg.palette[1]})`,
                    border: isSel ? '2px solid var(--accent-red)' : '1px solid rgba(255,255,255,0.65)',
                    boxShadow: isSel ? '0 6px 16px rgba(223,27,47,0.28)' : '0 2px 8px rgba(15,23,42,0.12)',
                    color: '#fff',
                    display: 'flex',
                    flexDirection: 'column',
                    justifyContent: 'space-between',
                    cursor: 'grab',
                    overflow: 'hidden',
                    flexShrink: 0,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 4 }}>
                    <span style={{ fontSize: 10.5, fontWeight: 650, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {seg.name}
                    </span>
                    <GripHorizontal size={11} style={{ opacity: 0.7, flexShrink: 0 }} />
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: 9.5, fontFamily: 'var(--font-mono)', opacity: 0.85 }}>
                    <span>{dur.toFixed(1)}s</span>
                    <span>{seg.audioDetached ? '已分离音频' : seg.muted ? '静音' : '含音频'}</span>
                  </div>
                </Reorder.Item>
              );
            })}
          </Reorder.Group>

          {/* Detached Audio Track (Freely draggable horizontally) */}
          <div
            style={{
              position: 'relative',
              height: 32,
              borderRadius: 10,
              background: 'rgba(255,255,255,0.45)',
              border: '1px dashed rgba(148,163,184,0.35)',
            }}
          >
            {audioSegments.length === 0 && (
              <span
                style={{
                  position: 'absolute',
                  left: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  fontSize: 10.5,
                  color: 'var(--text-muted)',
                }}
              >
                独立音频轨（选中视频段后点击「声音分离」即可拆出独立波形音轨）
              </span>
            )}

            {audioSegments.map((aud) => {
              const dur = Math.max(0.4, aud.sourceOut - aud.sourceIn);
              const w = Math.max(60, dur * PX_PER_SEC);
              const left = aud.timelineStart * PX_PER_SEC;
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
                      const next = Math.max(0, origStart + (ev.clientX - startX) / PX_PER_SEC);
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
                    height: 26,
                    borderRadius: 8,
                    padding: '0 8px',
                    background: aud.muted
                      ? 'rgba(148,163,184,0.45)'
                      : 'linear-gradient(90deg, rgba(223,27,47,0.82), rgba(242,40,61,0.72))',
                    border: isSel ? '1.5px solid #11151c' : '1px solid rgba(255,255,255,0.7)',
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
                  <div style={{ display: 'flex', alignItems: 'center', gap: 1.5, height: 14 }}>
                    {aud.waveform.slice(0, 18).map((v, i) => (
                      <span
                        key={i}
                        style={{
                          width: 2,
                          height: `${Math.max(25, v * 100)}%`,
                          background: 'rgba(255,255,255,0.82)',
                          borderRadius: 1,
                        }}
                      />
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          {/* Red Playhead Needle */}
          <div
            style={{
              position: 'absolute',
              top: -22,
              bottom: 0,
              left: playheadTime * PX_PER_SEC,
              width: 1.5,
              background: 'var(--accent-red)',
              boxShadow: '0 0 8px rgba(223,27,47,0.55)',
              pointerEvents: 'none',
              zIndex: 10,
            }}
          >
            <div
              style={{
                position: 'absolute',
                top: 0,
                left: -5,
                width: 11,
                height: 11,
                borderRadius: '3px 3px 50% 50%',
                background: 'var(--accent-red)',
              }}
            />
          </div>
        </div>
      </div>
    </motion.section>
  );
};
