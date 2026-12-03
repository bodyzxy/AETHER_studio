import React from 'react';
import { motion } from 'motion/react';
import { Film, Plus } from 'lucide-react';
import type { ClipItem } from '../types/grading';

interface LeftClipLookRailProps {
  clips: ClipItem[];
  activeClipId: string;
  onSelectClip: (clip: ClipItem) => void;
  onImportMedia: () => void;
}

export const LeftClipLookRail: React.FC<LeftClipLookRailProps> = ({
  clips,
  activeClipId,
  onSelectClip,
  onImportMedia,
}) => {
  return (
    <aside
      className="glass-panel"
      style={{
        width: 124,
        height: '100%',
        padding: '12px 10px',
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
          <span>镜头素材</span>
        </div>
        <button
          onClick={onImportMedia}
          title="添加本地素材"
          style={{
            width: 22,
            height: 22,
            borderRadius: '50%',
            border: '1px solid rgba(255,255,255,0.88)',
            background: 'rgba(255,255,255,0.65)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            cursor: 'pointer',
            color: 'var(--text-primary)',
          }}
        >
          <Plus size={12} />
        </button>
      </div>

      <div
        style={{
          flex: 1,
          width: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
          overflowY: 'auto',
          paddingRight: 2,
        }}
      >
        {clips.map((clip, idx) => {
          const isActive = clip.id === activeClipId;
          return (
            <motion.button
              key={clip.id}
              whileHover={{ scale: 1.03 }}
              whileTap={{ scale: 0.97 }}
              onClick={() => onSelectClip(clip)}
              style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 10',
                borderRadius: 14,
                border: isActive
                  ? '2px solid var(--accent-red)'
                  : '1px solid rgba(255,255,255,0.85)',
                background: `linear-gradient(135deg, ${clip.palette[0]}, ${clip.palette[1]}, ${clip.palette[2]})`,
                boxShadow: isActive
                  ? '0 8px 20px rgba(223, 27, 47, 0.24)'
                  : '0 4px 12px rgba(15, 23, 42, 0.08)',
                cursor: 'pointer',
                overflow: 'hidden',
                padding: 0,
              }}
            >
              {clip.srcUrl && (
                <img
                  src={clip.srcUrl}
                  alt={clip.name}
                  style={{
                    width: '100%',
                    height: '100%',
                    objectFit: 'cover',
                    display: 'block',
                  }}
                />
              )}
              <div
                style={{
                  position: 'absolute',
                  inset: 0,
                  background: 'linear-gradient(180deg, transparent 45%, rgba(10,14,20,0.65) 100%)',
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
              {isActive && (
                <span
                  style={{
                    position: 'absolute',
                    top: 6,
                    right: 6,
                    width: 6,
                    height: 6,
                    borderRadius: '50%',
                    background: 'var(--accent-red)',
                    boxShadow: '0 0 8px rgba(223,27,47,0.8)',
                  }}
                />
              )}
            </motion.button>
          );
        })}
      </div>
    </aside>
  );
};
