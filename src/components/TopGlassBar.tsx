import React from 'react';
import { Upload, SplitSquareHorizontal, RotateCcw, Download, GitBranch, FileCode2 } from 'lucide-react';
import { GlassButton } from './GlassButton';
import type { ActiveBackend } from '../engine/webgpuPipeline';
import type { ClipItem } from '../types/grading';

interface TopGlassBarProps {
  activeClip: ClipItem;
  backend: ActiveBackend;
  splitEnabled: boolean;
  nodeCount: number;
  nodeGraphOpen: boolean;
  onToggleSplit: () => void;
  onToggleNodeGraph: () => void;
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
  onToggleSplit,
  onToggleNodeGraph,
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
        padding: '12px 20px 6px',
        zIndex: 20,
      }}
    >
      {/* Left: Brand Identity + Active Clip Capsule + Import */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
        <div
          className="glass-panel"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '6px 14px 6px 10px',
            borderRadius: 9999,
          }}
        >
          <span
            style={{
              width: 22,
              height: 22,
              borderRadius: '50%',
              background: 'radial-gradient(circle at 32% 30%, #2b323d, #11151c)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              boxShadow: 'inset 0 1px 1px rgba(255,255,255,0.35)',
            }}
          >
            <span
              style={{
                width: 7,
                height: 7,
                borderRadius: '50%',
                background: 'var(--accent-red)',
                boxShadow: '0 0 8px var(--accent-red-glow)',
              }}
            />
          </span>
          <span style={{ fontSize: 12.5, fontWeight: 700, letterSpacing: '0.04em' }}>AETHER</span>
          <span style={{ width: 1, height: 14, background: 'rgba(134, 146, 162, 0.28)' }} />
          <span style={{ fontSize: 12.5, fontWeight: 560, color: 'var(--text-primary)' }}>
            {activeClip.name}
          </span>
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
        </div>

        <GlassButton onClick={onImportMedia} title="导入本地视频或图片素材">
          <Upload size={13.5} />
          <span>导入素材</span>
        </GlassButton>
      </div>

      {/* Right: Studio Actions */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <div
          className="glass-panel"
          style={{
            padding: '6px 11px',
            borderRadius: 999,
            fontSize: 10.5,
            fontFamily: 'var(--font-mono)',
            color: 'var(--text-secondary)',
          }}
        >
          ENGINE · <strong style={{ color: 'var(--text-primary)' }}>{backend}</strong>
        </div>

        <GlassButton active={nodeGraphOpen} onClick={onToggleNodeGraph}>
          <GitBranch size={13.5} />
          <span>自由节点画布 ({nodeCount})</span>
        </GlassButton>

        <GlassButton active={splitEnabled} onClick={onToggleSplit}>
          <SplitSquareHorizontal size={13.5} />
          <span>A/B 对比</span>
        </GlassButton>

        <GlassButton onClick={onResetGrade} title="恢复当前镜头默认调色栈">
          <RotateCcw size={13.5} />
          <span>复位</span>
        </GlassButton>

        <GlassButton onClick={onExportCubeLut} title="导出当前调色链路为 3D .cube LUT 文件">
          <FileCode2 size={13.5} />
          <span>导出 .cube</span>
        </GlassButton>

        <GlassButton
          onClick={onExportFrame}
          style={{
            borderColor: 'rgba(223, 27, 47, 0.35)',
          }}
        >
          <Download size={13.5} color="#df1b2f" />
          <span>导出成片帧</span>
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: '50%',
              background: 'var(--accent-red)',
            }}
          />
        </GlassButton>
      </div>
    </header>
  );
};
