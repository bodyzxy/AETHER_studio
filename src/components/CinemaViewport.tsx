import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, Maximize2, Minimize2, Upload } from 'lucide-react';
import { GpuGradingRenderer, type ActiveBackend, type ScopeTelemetry } from '../engine/webgpuPipeline';
import type { ClipItem, GradeNode, GradeSceneState } from '../types/grading';
import { GlassButton } from './GlassButton';

interface CinemaViewportProps {
  scene: GradeSceneState;
  selectedNode: GradeNode | undefined;
  activeClip: ClipItem | null;
  mediaElement: HTMLVideoElement | HTMLImageElement | null;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeekZero: () => void;
  onSplitChange: (pos: number) => void;
  onMaskMove: (x: number, y: number) => void;
  onDropFile: (file: File) => void;
  onImportMedia: () => void;
  onBackendReady: (backend: ActiveBackend) => void;
  onScopesUpdate: (scopes: ScopeTelemetry | null) => void;
  canvasRefExternal: React.MutableRefObject<HTMLCanvasElement | null>;
  rendererRefExternal: React.MutableRefObject<GpuGradingRenderer | null>;
}

function formatTimecode(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00:00:00';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  const frames = Math.floor((seconds % 1) * 24);
  return [hrs, mins, secs, frames].map((n) => String(n).padStart(2, '0')).join(':');
}

export const CinemaViewport: React.FC<CinemaViewportProps> = ({
  scene,
  selectedNode,
  activeClip,
  mediaElement,
  playheadTime,
  totalDuration,
  isPlaying,
  onTogglePlay,
  onSeekZero,
  onSplitChange,
  onMaskMove,
  onDropFile,
  onImportMedia,
  onBackendReady,
  onScopesUpdate,
  canvasRefExternal,
  rendererRefExternal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);

  const [draggingMode, setDraggingMode] = useState<'split' | 'mask' | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);

  const isVideo = mediaElement instanceof HTMLVideoElement;

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasRefExternal.current = canvas;
    const renderer = new GpuGradingRenderer(canvas);
    rendererRef.current = renderer;
    rendererRefExternal.current = renderer;
    renderer.init().then((b) => onBackendReady(b));
  }, [canvasRefExternal, onBackendReady, rendererRefExternal]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsFullscreen(false);
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, []);

  useEffect(() => {
    let raf = 0;
    let frameCounter = 0;

    const renderLoop = () => {
      frameCounter += 1;
      const renderer = rendererRef.current;

      if (renderer && mediaElement) {
        if (mediaElement instanceof HTMLVideoElement && mediaElement.readyState >= 2) {
          const vw = mediaElement.videoWidth || 1280;
          const vh = mediaElement.videoHeight || 720;
          const scopes = renderer.renderFrame(mediaElement, vw, vh, scene);
          if (frameCounter % 2 === 0) onScopesUpdate(scopes);
        } else if (mediaElement instanceof HTMLImageElement && mediaElement.complete) {
          const iw = mediaElement.naturalWidth || 1280;
          const ih = mediaElement.naturalHeight || 720;
          const scopes = renderer.renderFrame(mediaElement, iw, ih, scene);
          if (frameCounter % 6 === 0) onScopesUpdate(scopes);
        }
      }

      raf = requestAnimationFrame(renderLoop);
    };

    raf = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(raf);
  }, [mediaElement, onScopesUpdate, scene]);

  const toggleFullscreen = async () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    try {
      if (next && containerRef.current && !document.fullscreenElement) {
        await containerRef.current.requestFullscreen();
      } else if (!next && document.fullscreenElement) {
        await document.exitFullscreen();
      }
    } catch {
      // Fallback fixed-inset studio fullscreen handles WebView environments cleanly
    }
  };

  const updatePointerAction = (clientX: number, clientY: number, box: HTMLDivElement, mode: 'split' | 'mask') => {
    const rect = box.getBoundingClientRect();
    const rx = Math.min(0.96, Math.max(0.04, (clientX - rect.left) / rect.width));
    const ry = Math.min(0.95, Math.max(0.05, (clientY - rect.top) / rect.height));
    if (mode === 'split') onSplitChange(rx);
    else onMaskMove(rx, ry);
  };

  const showMaskOverlay = Boolean(mediaElement && selectedNode?.enabled && selectedNode.params.maskEnabled);

  return (
    <div
      ref={containerRef}
      className={isFullscreen ? '' : 'glass-panel'}
      style={
        isFullscreen
          ? {
              position: 'fixed',
              inset: 0,
              zIndex: 999,
              background: '#080a0d',
              padding: 16,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }
          : {
              position: 'relative',
              flex: 1,
              minHeight: 0,
              padding: 10,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              overflow: 'hidden',
            }
      }
      onDragOver={(e) => {
        e.preventDefault();
        setDragOver(true);
      }}
      onDragLeave={() => setDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        const file = e.dataTransfer.files?.[0];
        if (file) onDropFile(file);
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          borderRadius: isFullscreen ? 10 : 18,
          overflow: 'hidden',
          background: mediaElement ? '#0b0e12' : 'linear-gradient(155deg, rgba(255,255,255,0.55), rgba(226,232,240,0.45))',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.28)',
          cursor: mediaElement && scene.splitEnabled ? 'ew-resize' : 'default',
        }}
        onPointerDown={(e) => {
          if (!mediaElement || !scene.splitEnabled) return;
          setDraggingMode('split');
          updatePointerAction(e.clientX, e.clientY, e.currentTarget, 'split');
        }}
        onPointerMove={(e) => {
          if (!draggingMode) return;
          updatePointerAction(e.clientX, e.clientY, e.currentTarget, draggingMode);
        }}
        onPointerUp={() => setDraggingMode(null)}
        onPointerLeave={() => setDraggingMode(null)}
      >
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            opacity: mediaElement ? 1 : 0,
          }}
        />

        {/* Clean Empty-State Studio Dropzone (No fake templates!) */}
        {!mediaElement && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 14,
            }}
          >
            <div
              style={{
                width: 56,
                height: 56,
                borderRadius: '50%',
                background: 'rgba(255,255,255,0.85)',
                border: '1px solid rgba(255,255,255,0.95)',
                boxShadow: 'var(--shadow-glass-sm)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'var(--accent-red)',
              }}
            >
              <Upload size={22} />
            </div>
            <div style={{ textAlign: 'center' }}>
              <div style={{ fontSize: 15, fontWeight: 680, color: 'var(--text-primary)' }}>
                导入你的视频或图片开始创作
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-secondary)', marginTop: 4 }}>
                支持拖拽 MP4 / MOV / WebM / JPG / PNG 直接进入画布
              </div>
            </div>
            <GlassButton active onClick={onImportMedia} style={{ padding: '9px 20px' }}>
              <Upload size={14} />
              <span>选择本地文件</span>
            </GlassButton>
          </div>
        )}

        {showMaskOverlay && selectedNode && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingMode('mask');
            }}
            style={{
              position: 'absolute',
              left: `${selectedNode.params.maskX * 100}%`,
              top: `${selectedNode.params.maskY * 100}%`,
              width: `${selectedNode.params.maskRadius * 112}%`,
              height: `${selectedNode.params.maskRadius * 200}%`,
              transform: 'translate(-50%, -50%)',
              borderRadius: '50%',
              border: '1.5px dashed rgba(255, 255, 255, 0.9)',
              boxShadow: '0 0 0 1px rgba(223, 27, 47, 0.7)',
              cursor: 'grab',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <div style={{ width: 10, height: 10, borderRadius: '50%', background: 'var(--accent-red)', border: '2px solid #fff' }} />
          </div>
        )}

        {mediaElement && scene.splitEnabled && (
          <>
            <span
              style={{
                position: 'absolute',
                top: 14,
                left: 14,
                padding: '4px 11px',
                borderRadius: 999,
                background: 'rgba(17, 21, 28, 0.45)',
                backdropFilter: 'blur(12px)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 580,
                border: '1px solid rgba(255,255,255,0.28)',
                pointerEvents: 'none',
              }}
            >
              原片 Source
            </span>
            <span
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                padding: '4px 11px',
                borderRadius: 999,
                background: 'rgba(223, 27, 47, 0.78)',
                backdropFilter: 'blur(12px)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 580,
                border: '1px solid rgba(255,205,210,0.42)',
                pointerEvents: 'none',
              }}
            >
              调色 Grade
            </span>

            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${scene.splitPosition * 100}%`,
                width: 1.5,
                background: 'var(--accent-red)',
                boxShadow: '0 0 12px rgba(223, 27, 47, 0.65)',
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  padding: '5px 10px',
                  borderRadius: 999,
                  background: 'rgba(255, 255, 255, 0.88)',
                  color: 'var(--accent-red)',
                  fontSize: 10.5,
                  fontWeight: 700,
                  border: '1px solid rgba(223, 27, 47, 0.45)',
                }}
              >
                A / B
              </div>
            </div>
          </>
        )}

        {dragOver && (
          <div
            style={{
              position: 'absolute',
              inset: 0,
              background: 'rgba(247, 249, 252, 0.72)',
              backdropFilter: 'blur(14px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 15,
              fontWeight: 650,
              color: 'var(--accent-red)',
              border: '2px dashed var(--accent-red)',
              borderRadius: 18,
              zIndex: 20,
            }}
          >
            松开即可载入视频或图片开始剪辑与调色
          </div>
        )}

        {/* Transport & Fullscreen Capsule (shown when media is loaded) */}
        {mediaElement && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              bottom: 14,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: 9,
              padding: '5px 12px',
              borderRadius: 9999,
              background: 'rgba(255, 255, 255, 0.68)',
              backdropFilter: 'blur(22px) saturate(160%)',
              border: '1px solid rgba(255, 255, 255, 0.9)',
              boxShadow: '0 10px 26px rgba(15, 23, 42, 0.16)',
            }}
          >
            {isVideo ? (
              <>
                <GlassButton style={{ padding: '5px 7px' }} onClick={onSeekZero} title="回到片头">
                  <SkipBack size={12.5} />
                </GlassButton>
                <GlassButton active={isPlaying} style={{ padding: '6px 11px' }} onClick={onTogglePlay}>
                  {isPlaying ? <Pause size={12.5} /> : <Play size={12.5} />}
                </GlassButton>
              </>
            ) : (
              <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
                {activeClip?.name}
              </span>
            )}

            <span style={{ width: 1, height: 12, background: 'rgba(134, 146, 162, 0.3)' }} />

            <span className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' }}>
              {isVideo ? `${formatTimecode(playheadTime)} / ${formatTimecode(totalDuration)}` : 'STILL IMAGE'}
            </span>

            <span style={{ width: 1, height: 12, background: 'rgba(134, 146, 162, 0.3)' }} />

            <GlassButton
              active={isFullscreen}
              onClick={toggleFullscreen}
              style={{ padding: '5px 9px', fontSize: 11 }}
              title={isFullscreen ? '退出全屏 (Esc)' : '全屏观看'}
            >
              {isFullscreen ? <Minimize2 size={12.5} /> : <Maximize2 size={12.5} />}
              <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
            </GlassButton>
          </div>
        )}
      </div>
    </div>
  );
};
