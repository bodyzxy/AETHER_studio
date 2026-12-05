import React, { useState } from 'react';
import { motion } from 'motion/react';
import { Film, Plus, PanelLeftClose, PanelLeftOpen } from 'lucide-react';
import type { ClipItem } from '../types/grading';

interface LeftClipLookRailProps {
  clips: ClipItem[];
  activeClipId: string | null;
  onSelectClip: (clip: ClipItem) => void;
  onImportMedia: () => void;
}

export const LeftClipLookRail: React.FC<LeftClipLookRailProps> = ({
  clips,
  activeClipId,
  onSelectClip,
  onImportMedia,
}) => {
  const [collapsed, setCollapsed] = useState(false);

  if (collapsed) {
    return (
      <aside
        className="glass-panel"
        style={{
          width: 42,
          height: '100%',
          padding: '10px 6px',
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <button
          onClick={() => setCollapsed(false)}
          title="展开素材库"
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: '1px solid rgba(255,255,255,0.9)',
            background: 'rgba(255,255,255,0.72)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--text-primary)',
          }}
        >
          <PanelLeftOpen size={14} />
        </button>

        <button
          onClick={onImportMedia}
          title="导入视频或图片"
          style={{
            width: 28,
            height: 28,
            borderRadius: '50%',
            border: '1px solid rgba(223,27,47,0.35)',
            background: 'rgba(223,27,47,0.1)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: '#df1b2f',
          }}
        >
          <Plus size={14} />
        </button>

        <span
          style={{
            writingMode: 'vertical-rl',
            fontSize: 10.5,
            fontWeight: 600,
            color: 'var(--text-muted)',
            letterSpacing: '0.08em',
            marginTop: 6,
          }}
        >
          素材 ({clips.length})
        </span>
      </aside>
    );
  }

  return (
    <aside
      className="glass-panel"
      style={{
        width: 132,
        height: '100%',
        minHeight: 0,
        padding: '10px 9px',
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        gap: 10,
      }}
    >
      <div
        style={{
          width: '100%',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          padding: '0 2px',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 650, color: 'var(--text-secondary)' }}>
          <Film size={12.5} />
          <span>素材库</span>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          <button
            onClick={onImportMedia}
            title="导入视频或图片"
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.88)',
              background: 'rgba(255,255,255,0.68)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: 'var(--text-primary)',
            }}
          >
            <Plus size={12} />
          </button>
          <button
            onClick={() => setCollapsed(true)}
            title="收起素材库"
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              border: '1px solid rgba(255,255,255,0.88)',
              background: 'rgba(255,255,255,0.68)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              color: 'var(--text-secondary)',
            }}
          >
            <PanelLeftClose size={12} />
          </button>
        </div>
      </div>

      <div
        style={{
          flex: 1,
          minHeight: 0,
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          overflowY: 'auto',
          paddingRight: 2,
        }}
      >
        {clips.length === 0 && (
          <button
            onClick={onImportMedia}
            style={{
              width: '100%',
              padding: '18px 8px',
              borderRadius: 12,
              border: '1px dashed rgba(148,163,184,0.45)',
              background: 'rgba(255,255,255,0.38)',
              color: 'var(--text-muted)',
              fontSize: 11,
              lineHeight: 1.5,
              cursor: 'pointer',
              textAlign: 'center',
            }}
          >
            + 添加视频
            <br />
            或图片
          </button>
        )}

        {clips.map((clip, idx) => {
          const isActive = clip.id === activeClipId;
          return (
            <div
              key={clip.id}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/x-aether-clip', clip.id);
                e.dataTransfer.effectAllowed = 'copy';
              }}
              style={{ width: '100%' }}
            >
              <motion.button
                whileHover={{ scale: 1.03 }}
                whileTap={{ scale: 0.97 }}
                onClick={() => onSelectClip(clip)}
                title="点击切换素材 · 或直接拖入右侧副视频轨/音频轨"
                style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 10',
                borderRadius: 12,
                border: isActive ? '2px solid var(--accent-red)' : '1px solid rgba(255,255,255,0.85)',
                background: '#161b22',
                boxShadow: isActive ? '0 8px 20px rgba(223, 27, 47, 0.24)' : '0 4px 12px rgba(15, 23, 42, 0.08)',
                cursor: 'pointer',
                overflow: 'hidden',
                padding: 0,
              }}
            >
              {clip.srcUrl && !clip.isVideo && (
                <img
                  src={clip.srcUrl}
                  alt={clip.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              {clip.isVideo && clip.thumbnailUrl && (
                <img
                  src={clip.thumbnailUrl}
                  alt={clip.name}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              {clip.srcUrl && clip.isVideo && !clip.thumbnailUrl && (
                <video
                  src={clip.srcUrl}
                  muted
                  playsInline
                  preload="auto"
                  onLoadedData={(e) => {
                    if (e.currentTarget.currentTime < 0.02) {
                      e.currentTarget.currentTime = 0.05;
                    }
                  }}
                  style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                />
              )}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, transparent 45%, rgba(10,14,20,0.68) 100%)',
                }}
              />
              <span
                className="tabular-nums"
                style={{
                  position: 'absolute',
                  bottom: 5,
                  left: 7,
                  fontSize: 10,
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  color: '#ffffff',
                }}
              >
                0{idx + 1}
              </span>
              </motion.button>
            </div>
          );
        })}
      </div>
    </aside>
  );
};
