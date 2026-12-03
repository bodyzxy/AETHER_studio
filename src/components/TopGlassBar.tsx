import React from 'react';
import { Upload, SplitSquareHorizontal, RotateCcw, Sparkles } from 'lucide-react';
import { GlassButton } from './GlassButton';
import type { ActiveBackend } from '../engine/webgpuPipeline';
import type { ClipItem } from '../types/grading';

interface TopGlassBarProps {
  activeClip: ClipItem;
  backend: ActiveBackend;
  splitEnabled: boolean;
  onToggleSplit: () => void;
  onResetGrade: () => void;
  onImportMedia: () => void;
  onExportFrame: () => void;
}

export const TopGlassBar: React.FC<TopGlassBarProps> = ({
  activeClip,
  backend,
  splitEnabled,
  onToggleSplit,
  onResetGrade,
  onImportMedia,
  onExportFrame,
}) => {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '14px 22px 6px',
        zIndex: 20,
      }}
    >
      {/* Left: Clip capsule + Import */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          className="glass-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '7px 14px',
            borderRadius: 9999,
          }}
        >
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: 'var(--accent-red)',
              boxShadow: '0 0 10px var(--accent-red-glow)',
            }}
          />
          <span style={{ fontSize: 13, fontWeight: 600, letterSpacing: '-0.01em' }}>
            {activeClip.name}
          </span>
          <span
            style={{
              fontSize: 11,
              fontFamily: 'var(--font-mono)',
              color: 'var(--text-secondary)',
              background: 'rgba(165, 176, 189, 0.22)',
              padding: '2px 8px',
              borderRadius: 999,
            }}
          >
            {activeClip.codec}
          </span>
        </div>

        <GlassButton onClick={onImportMedia} title="导入本地视频或图片素材">
          <Upload size={14} />
          <span>导入素材</span>
        </GlassButton>
      </div>

      {/* Right: Quick ergonomic actions (No multi-page switching!) */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          className="glass-panel"
          style={{
            padding: '7px 12px',
            borderRadius: 999,
            fontSize: 11,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-secondary)',
          }}
        >
          GPU: <strong style={{ color: 'var(--text-primary)' }}>{backend}</strong>
        </div>

        <GlassButton active={splitEnabled} onClick={onToggleSplit}>
          <SplitSquareHorizontal size={14} />
          <span>A/B 对比</span>
        </GlassButton>

        <GlassButton onClick={onResetGrade} title="一键还原默认色彩">
          <RotateCcw size={14} />
          <span>复位</span>
        </GlassButton>

        <GlassButton
          onClick={onExportFrame}
          style={{
            background: 'rgba(255, 255, 255, 0.72)',
            borderColor: 'rgba(230, 25, 46, 0.35)',
          }}
        >
          <Sparkles size={14} color="#e6192e" />
          <span>导出静帧 / 渲染</span>
          <span
            style={{
              width: 7,
              height: 7,
              borderRadius: '50%',
              background: 'var(--accent-red)',
            }}
          />
        </GlassButton>
      </div>
    </header>
  );
};
