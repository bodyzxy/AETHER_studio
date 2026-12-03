import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, Image as ImageIcon, Maximize2, Minimize2 } from 'lucide-react';
import { GpuGradingRenderer, type ActiveBackend, type ScopeTelemetry } from '../engine/webgpuPipeline';
import type { ClipItem, GradeNode, GradeSceneState } from '../types/grading';
import { GlassButton } from './GlassButton';

interface CinemaViewportProps {
  scene: GradeSceneState;
  selectedNode: GradeNode | undefined;
  activeClip: ClipItem;
  mediaElement: HTMLVideoElement | HTMLImageElement | null;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
  onTogglePlay: () => void;
  onSeekZero: () => void;
  onSplitChange: (pos: number) => void;
  onMaskMove: (x: number, y: number) => void;
  onDropFile: (file: File) => void;
  onBackendReady: (backend: ActiveBackend) => void;
  onScopesUpdate: (scopes: ScopeTelemetry | null) => void;
  canvasRefExternal: React.MutableRefObject<HTMLCanvasElement | null>;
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
  onBackendReady,
  onScopesUpdate,
  canvasRefExternal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);
  const sampleImageRef = useRef<HTMLImageElement | null>(null);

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
    renderer.init().then((b) => onBackendReady(b));
  }, [canvasRefExternal, onBackendReady]);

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
    if (!mediaElement && activeClip.srcUrl) {
      const img = new Image();
      img.src = activeClip.srcUrl;
      img.onload = () => {
        sampleImageRef.current = img;
      };
    }
  }, [activeClip, mediaElement]);

  useEffect(() => {
    let raf = 0;
    let frameCounter = 0;

    const renderLoop = () => {
      frameCounter += 1;
      const renderer = rendererRef.current;

      if (renderer) {
        if (mediaElement instanceof HTMLVideoElement && mediaElement.readyState >= 2) {
          const scopes = renderer.renderFrame(
            mediaElement,
            mediaElement.videoWidth || 1280,
            mediaElement.videoHeight || 720,
            scene,
          );
          if (frameCounter % 2 === 0) onScopesUpdate(scopes);
        } else if (mediaElement instanceof HTMLImageElement && mediaElement.complete) {
          const scopes = renderer.renderFrame(
            mediaElement,
            mediaElement.naturalWidth || 1280,
            mediaElement.naturalHeight || 720,
            scene,
          );
          if (frameCounter % 6 === 0) onScopesUpdate(scopes);
        } else if (sampleImageRef.current && sampleImageRef.current.complete) {
          const img = sampleImageRef.current;
          const scopes = renderer.renderFrame(img, img.naturalWidth || 1280, img.naturalHeight || 720, scene);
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

  const showMaskOverlay = Boolean(selectedNode?.enabled && selectedNode.params.maskEnabled);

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
          background: '#0f1318',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22)',
          cursor: scene.splitEnabled ? 'ew-resize' : 'default',
        }}
        onPointerDown={(e) => {
          if (!scene.splitEnabled) return;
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
          style={{ width: '100%', height: '100%', objectFit: 'contain', display: 'block' }}
        />

        {showMaskOverlay && selectedNode && (
          <div
            onPointerDown={(e) => {
              e.stopPropagation();
              setDraggingMode('mask');
            }}
            title="拖动调整局部遮罩中心位置"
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
            <div
              style={{
                width: 10,
                height: 10,
                borderRadius: '50%',
                background: 'var(--accent-red)',
                border: '2px solid #ffffff',
              }}
            />
          </div>
        )}

        {scene.splitEnabled && (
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
              原片 Log / Source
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
              成片 Grade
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
              background: 'rgba(247, 249, 252, 0.68)',
              backdropFilter: 'blur(14px)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontSize: 15,
              fontWeight: 650,
              color: 'var(--accent-red)',
              border: '2px dashed var(--accent-red)',
              borderRadius: 18,
            }}
          >
            松开即可载入视频或图片开始剪辑与调色
          </div>
        )}

        {/* Floating Transport & Fullscreen Capsule */}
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
            <span style={{ display: 'inline-flex', alignItems: 'center', gap: 5, fontSize: 11, fontWeight: 600, color: 'var(--text-secondary)' }}>
              <ImageIcon size={12} color="#df1b2f" />
              <span>样片静止帧</span>
            </span>
          )}

          <span style={{ width: 1, height: 12, background: 'rgba(134, 146, 162, 0.3)' }} />

          <span className="tabular-nums" style={{ fontFamily: 'var(--font-mono)', fontSize: 11.5, fontWeight: 600, color: 'var(--text-primary)' }}>
            {isVideo ? `${formatTimecode(playheadTime)} / ${formatTimecode(totalDuration)}` : 'STILL · 16-BIT LINEAR'}
          </span>

          <span style={{ width: 1, height: 12, background: 'rgba(134, 146, 162, 0.3)' }} />

          <GlassButton
            active={isFullscreen}
            onClick={toggleFullscreen}
            style={{ padding: '5px 9px', fontSize: 11 }}
            title={isFullscreen ? '退出全屏 (Esc)' : '全屏观看视频'}
          >
            {isFullscreen ? <Minimize2 size={12.5} /> : <Maximize2 size={12.5} />}
            <span>{isFullscreen ? '退出全屏' : '全屏'}</span>
          </GlassButton>
        </div>
      </div>
    </div>
  );
};
