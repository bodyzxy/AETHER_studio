import React from 'react';
import { motion } from 'motion/react';
import { Film } from 'lucide-react';
import type { ClipItem } from '../types/grading';

interface LeftClipLookRailProps {
  clips: ClipItem[];
  activeClipId: string;
  onSelectClip: (clip: ClipItem) => void;
}

export const LeftClipLookRail: React.FC<LeftClipLookRailProps> = ({
  clips,
  activeClipId,
  onSelectClip,
}) => {
  return (
    <aside
      className="glass-panel"
      style={{
        width: 112,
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
          display: 'flex',
          alignItems: 'center',
          gap: 5,
          fontSize: 11,
          fontWeight: 600,
          color: 'var(--text-secondary)',
        }}
      >
        <Film size={13} />
        <span>镜头库</span>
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
              whileTap={{ scale: 0.96 }}
              onClick={() => onSelectClip(clip)}
              style={{
                position: 'relative',
                width: '100%',
                aspectRatio: '16 / 10',
                borderRadius: 14,
                border: isActive
                  ? '2px solid var(--accent-red)'
                  : '1px solid rgba(255,255,255,0.75)',
                background: `linear-gradient(135deg, ${clip.palette[0]}, ${clip.palette[1]}, ${clip.palette[2]})`,
                boxShadow: isActive
                  ? '0 8px 20px rgba(230, 25, 46, 0.28)'
                  : '0 4px 12px rgba(15, 23, 42, 0.08)',
                cursor: 'pointer',
                overflow: 'hidden',
                padding: 0,
              }}
            >
              <span
                style={{
                  position: 'absolute',
                  bottom: 5,
                  left: 6,
                  fontSize: 10,
                  fontFamily: 'var(--font-mono)',
                  fontWeight: 700,
                  color: '#ffffff',
                  textShadow: '0 1px 4px rgba(0,0,0,0.65)',
                }}
              >
                0{idx + 1}
              </span>
            </motion.button>
          );
        })}
      </div>
    </aside>
  );
};
