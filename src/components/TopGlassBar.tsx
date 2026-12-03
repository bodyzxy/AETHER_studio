import React from 'react';
import {
  Upload,
  SplitSquareHorizontal,
  RotateCcw,
  Download,
  GitBranch,
  FileCode2,
  Scissors,
  Undo2,
  Redo2,
} from 'lucide-react';
import { GlassButton } from './GlassButton';
import type { ActiveBackend } from '../engine/webgpuPipeline';
import type { ClipItem } from '../types/grading';

interface TopGlassBarProps {
  activeClip: ClipItem | null;
  backend: ActiveBackend;
  splitEnabled: boolean;
  nodeCount: number;
  nodeGraphOpen: boolean;
  timelineOpen: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  onToggleSplit: () => void;
  onToggleNodeGraph: () => void;
  onToggleTimeline: () => void;
  onResetGrade: () => void;
  onImportMedia: () => void;
  onExportFrame: () => void;
  onExportCubeLut: () => void;
}

export const TopGlassBar: React.FC<TopGlassBarProps> = ({
  activeClip,
  backend,
  splitEnabled,
  nodeCount,
  nodeGraphOpen,
  timelineOpen,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  onToggleSplit,
  onToggleNodeGraph,
  onToggleTimeline,
  onResetGrade,
  onImportMedia,
  onExportFrame,
  onExportCubeLut,
}) => {
  return (
    <header
      style={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        padding: '10px 20px 4px',
        zIndex: 20,
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          className="glass-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '6px 14px 6px 10px',
            borderRadius: 9999,
          }}
        >
          <span
            style={{
              width: 21,
              height: 21,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 32% 30%, #2b323d, #11151c)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--accent-red)' }} />
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.04em' }}>AETHER</span>
          <span style={{ width: 1, height: 13, background: 'rgba(134, 146, 162, 0.28)' }} />
          <span style={{ fontSize: 12, fontWeight: 560, color: activeClip ? 'var(--text-primary)' : 'var(--text-muted)' }}>
            {activeClip ? activeClip.name : '未载入素材'}
          </span>
          {activeClip && (
            <span
              style={{
                fontSize: 10.5,
                fontFamily: 'var(--font-mono)',
                color: 'var(--text-secondary)',
                background: 'rgba(148, 163, 184, 0.18)',
                padding: '2px 8px',
                borderRadius: 999,
              }}
            >
              {activeClip.codec}
            </span>
          )}
        </div>

        <GlassButton onClick={onImportMedia}>
          <Upload size={13.5} />
          <span>导入视频 / 图片</span>
        </GlassButton>

        <GlassButton onClick={onUndo} disabled={!canUndo} title="撤销 (Ctrl+Z)" style={{ padding: '7px 10px', opacity: canUndo ? 1 : 0.4 }}>
          <Undo2 size={13.5} />
        </GlassButton>
        <GlassButton onClick={onRedo} disabled={!canRedo} title="重做 (Ctrl+Shift+Z)" style={{ padding: '7px 10px', opacity: canRedo ? 1 : 0.4 }}>
          <Redo2 size={13.5} />
        </GlassButton>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: 7 }}>
        <div
          className="glass-panel"
          style={{
            padding: '6px 10px',
            borderRadius: 999,
            fontSize: 10.5,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-secondary)',
          }}
        >
          {backend}
        </div>

        <GlassButton active={timelineOpen} onClick={onToggleTimeline}>
          <Scissors size={13} />
          <span>剪辑轨道</span>
        </GlassButton>

        <GlassButton active={nodeGraphOpen} onClick={onToggleNodeGraph}>
          <GitBranch size={13} />
          <span>节点工作台 ({nodeCount})</span>
        </GlassButton>

        <GlassButton active={splitEnabled} onClick={onToggleSplit}>
          <SplitSquareHorizontal size={13} />
          <span>A/B 对比</span>
        </GlassButton>

        <GlassButton onClick={onResetGrade}>
          <RotateCcw size={13} />
          <span>复位</span>
        </GlassButton>

        <GlassButton onClick={onExportCubeLut}>
          <FileCode2 size={13} />
          <span>.cube</span>
        </GlassButton>

        <GlassButton onClick={onExportFrame} disabled={!activeClip} style={{ borderColor: 'rgba(223, 27, 47, 0.35)', opacity: activeClip ? 1 : 0.45 }}>
          <Download size={13} color="#df1b2f" />
          <span>导出帧</span>
          <span style={{ width: 6, height: 6, borderRadius: '50%', background: 'var(--accent-red)' }} />
        </GlassButton>
      </div>
    </header>
  );
};
