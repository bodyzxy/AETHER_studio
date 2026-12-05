import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Play, Pause, SkipBack, Maximize2, Minimize2, Upload, Pipette, RotateCw } from 'lucide-react';
import { GpuGradingRenderer, type ActiveBackend, type ScopeTelemetry } from '../engine/webgpuPipeline';
import type { ClipItem, EyedropperMode, GradeNode, GradeSceneState, NodeGradeParams } from '../types/grading';
import type { ParsedCubeLut } from '../utils/cubeLutParser';
import { GlassButton } from './GlassButton';

interface CinemaViewportProps {
  scene: GradeSceneState;
  customLuts: ParsedCubeLut[];
  selectedNode: GradeNode | undefined;
  activeClip: ClipItem | null;
  mediaElement: HTMLVideoElement | HTMLImageElement | null;
  playheadTime: number;
  totalDuration: number;
  isPlaying: boolean;
  eyedropperMode: EyedropperMode;
  onEyedropperPick: (r: number, g: number, b: number) => void;
  onCancelEyedropper: () => void;
  onTogglePlay: () => void;
  onSeekZero: () => void;
  onSplitChange: (pos: number) => void;
  onMaskTransform: (patch: Partial<NodeGradeParams>) => void;
  onPolygonVertexMove: (index: number, x: number, y: number) => void;
  onDropFile: (file: File, activate?: boolean) => void;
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

type MaskDragHandle = 'split' | 'mask-move' | 'mask-width' | 'mask-height' | 'mask-rotate' | null;

export const CinemaViewport: React.FC<CinemaViewportProps> = ({
  scene,
  customLuts,
  selectedNode,
  activeClip,
  mediaElement,
  playheadTime,
  totalDuration,
  isPlaying,
  eyedropperMode,
  onEyedropperPick,
  onCancelEyedropper,
  onTogglePlay,
  onSeekZero,
  onSplitChange,
  onMaskTransform,
  onPolygonVertexMove,
  onDropFile,
  onImportMedia,
  onBackendReady,
  onScopesUpdate,
  canvasRefExternal,
  rendererRefExternal,
}) => {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const videoHostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);

  const [dragHandle, setDragHandle] = useState<MaskDragHandle>(null);
  const [dragPolyIdx, setDragPolyIdx] = useState<number | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [canvasPaintedMedia, setCanvasPaintedMedia] = useState<HTMLVideoElement | HTMLImageElement | null>(null);
  const canvasPaintedMediaRef = useRef<HTMLVideoElement | HTMLImageElement | null>(null);
  canvasPaintedMediaRef.current = canvasPaintedMedia;

  const isVideo = mediaElement instanceof HTMLVideoElement;

  const isNeutralScene = useMemo(() => {
    if (scene.splitEnabled || (scene.transitionType ?? 0) !== 0) return false;
    return scene.nodes.every((n) => {
      if (!n.enabled) return true;
      const p = n.params;
      const curveNeutral =
        Math.abs(p.curvePoints[0]) < 0.001 &&
        Math.abs(p.curvePoints[1] - 0.25) < 0.001 &&
        Math.abs(p.curvePoints[2] - 0.5) < 0.001 &&
        Math.abs(p.curvePoints[3] - 0.75) < 0.001 &&
        Math.abs(p.curvePoints[4] - 1) < 0.001;
      const hslNeutral =
        p.hueShift.every((v) => Math.abs(v) < 0.001) &&
        p.hueSat.every((v) => Math.abs(v - 1) < 0.001) &&
        p.hueLum.every((v) => Math.abs(v) < 0.001);
      const wheelNeutral = (w: { r: number; g: number; b: number; master: number }) =>
        Math.abs(w.r) < 0.001 && Math.abs(w.g) < 0.001 && Math.abs(w.b) < 0.001 && Math.abs(w.master) < 0.001;
      return (
        Math.abs(p.exposure) < 0.001 &&
        Math.abs(p.contrast - 1) < 0.001 &&
        Math.abs(p.saturation - 1) < 0.001 &&
        Math.abs(p.temperature) < 0.001 &&
        Math.abs(p.tint) < 0.001 &&
        Math.abs(p.highlights) < 0.001 &&
        Math.abs(p.shadows) < 0.001 &&
        wheelNeutral(p.lift) &&
        wheelNeutral(p.gamma) &&
        wheelNeutral(p.gain) &&
        (p.lutPresetId === 0 || p.lutIntensity < 0.001) &&
        Math.abs(p.clarity) < 0.001 &&
        p.sharpen < 0.001 &&
        p.halation < 0.001 &&
        p.filmGrain < 0.001 &&
        p.vignette < 0.001 &&
        !p.maskEnabled &&
        curveNeutral &&
        hslNeutral
      );
    });
  }, [scene]);

  const useNativeVideo = isVideo && isNeutralScene;

  const activeCustomLut = useMemo(() => {
    const sel = scene.nodes.find((n) => n.id === scene.selectedNodeId);
    const lutNode =
      (sel?.enabled && sel.params.lutPresetId === 100 && sel.params.customLutId ? sel : undefined) ??
      scene.nodes.find((n) => n.enabled && n.params.lutPresetId === 100 && n.params.customLutId);
    if (!lutNode?.params.customLutId) return null;
    return customLuts.find((l) => l.id === lutNode.params.customLutId) ?? null;
  }, [customLuts, scene.nodes, scene.selectedNodeId]);

  const sceneRef = useRef(scene);
  const activeCustomLutRef = useRef(activeCustomLut);
  const mediaRef = useRef(mediaElement);
  const isPlayingRef = useRef(isPlaying);
  const useNativeVideoRef = useRef(useNativeVideo);
  const onScopesUpdateRef = useRef(onScopesUpdate);
  const forceDrawRef = useRef(true);

  sceneRef.current = scene;
  activeCustomLutRef.current = activeCustomLut;
  mediaRef.current = mediaElement;
  isPlayingRef.current = isPlaying;
  useNativeVideoRef.current = useNativeVideo;
  onScopesUpdateRef.current = onScopesUpdate;

  useEffect(() => {
    const host = videoHostRef.current;
    if (!host || !(mediaElement instanceof HTMLVideoElement)) return;
    const prevParent = mediaElement.parentElement;
    const prevCss = mediaElement.style.cssText;
    mediaElement.style.cssText = 'width:100%;height:100%;object-fit:contain;display:block;pointer-events:none;';
    host.appendChild(mediaElement);
    return () => {
      mediaElement.style.cssText = prevCss;
      if (prevParent && mediaElement.parentElement === host) {
        prevParent.appendChild(mediaElement);
      }
    };
  }, [mediaElement]);

  useLayoutEffect(() => {
    forceDrawRef.current = true;
    const renderer = rendererRef.current;
    if (!mediaElement || useNativeVideo) {
      if (canvasPaintedMediaRef.current !== null) {
        setCanvasPaintedMedia(null);
      }
      renderer?.clear();
      return;
    }

    if (renderer) {
      if (
        mediaElement instanceof HTMLVideoElement &&
        mediaElement.readyState >= 2 &&
        !mediaElement.seeking &&
        mediaElement.videoWidth > 0
      ) {
        renderer.setCustomLut(activeCustomLut);
        renderer.renderFrame(mediaElement, mediaElement.videoWidth, mediaElement.videoHeight, scene, false);
        if (canvasPaintedMediaRef.current !== mediaElement) {
          setCanvasPaintedMedia(mediaElement);
        }
      } else if (mediaElement instanceof HTMLImageElement && mediaElement.complete && mediaElement.naturalWidth > 0) {
        renderer.setCustomLut(activeCustomLut);
        renderer.renderFrame(mediaElement, mediaElement.naturalWidth, mediaElement.naturalHeight, scene, false);
        if (canvasPaintedMediaRef.current !== mediaElement) {
          setCanvasPaintedMedia(mediaElement);
        }
      } else if (canvasPaintedMediaRef.current !== mediaElement) {
        setCanvasPaintedMedia(null);
        renderer.clear();
      }
    }
  }, [scene, activeCustomLut, mediaElement, isPlaying, useNativeVideo]);

  useEffect(() => {
    if (!mediaElement) return;
    const markDirty = () => {
      forceDrawRef.current = true;
    };
    if (mediaElement instanceof HTMLVideoElement) {
      mediaElement.addEventListener('loadeddata', markDirty);
      mediaElement.addEventListener('canplay', markDirty);
      mediaElement.addEventListener('seeked', markDirty);

      let vfcId = 0;
      let cancelled = false;
      const hasVfc = typeof (mediaElement as HTMLVideoElement & { requestVideoFrameCallback?: unknown }).requestVideoFrameCallback === 'function';
      const onVfc = () => {
        if (cancelled) return;
        forceDrawRef.current = true;
        vfcId = (mediaElement as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(onVfc);
      };
      if (hasVfc && isPlaying && !useNativeVideo) {
        vfcId = (mediaElement as HTMLVideoElement & { requestVideoFrameCallback: (cb: () => void) => number }).requestVideoFrameCallback(onVfc);
      }

      return () => {
        cancelled = true;
        mediaElement.removeEventListener('loadeddata', markDirty);
        mediaElement.removeEventListener('canplay', markDirty);
        mediaElement.removeEventListener('seeked', markDirty);
        if (hasVfc && vfcId) {
          (mediaElement as HTMLVideoElement & { cancelVideoFrameCallback: (id: number) => void }).cancelVideoFrameCallback(vfcId);
        }
      };
    } else {
      mediaElement.addEventListener('load', markDirty);
      return () => mediaElement.removeEventListener('load', markDirty);
    }
  }, [mediaElement, isPlaying, useNativeVideo]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasRefExternal.current = canvas;
    const renderer = new GpuGradingRenderer(canvas);
    rendererRef.current = renderer;
    rendererRefExternal.current = renderer;
    renderer.init().then((b) => {
      forceDrawRef.current = true;
      onBackendReady(b);
    });
  }, [canvasRefExternal, onBackendReady, rendererRefExternal]);

  useEffect(() => {
    const onFsChange = () => {
      if (!document.fullscreenElement) setIsFullscreen(false);
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsFullscreen(false);
        onCancelEyedropper();
      }
    };
    document.addEventListener('fullscreenchange', onFsChange);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('fullscreenchange', onFsChange);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onCancelEyedropper]);

  useEffect(() => {
    let raf = 0;
    let lastScene: GradeSceneState | null = null;
    let lastMedia: HTMLVideoElement | HTMLImageElement | null = null;
    let lastVideoTime = -1;
    let lastScopeSampleAt = 0;
    let pendingPausedScope = false;

    const renderLoop = (now: number) => {
      const renderer = rendererRef.current;
      const media = mediaRef.current;
      const currScene = sceneRef.current;
      const playing = isPlayingRef.current;

      if (renderer && media) {
        if (media instanceof HTMLVideoElement) {
          if (media.readyState < 2 || media.seeking || media.videoWidth === 0) {
            if (media !== lastMedia) lastMedia = null;
          } else {
            const vt = media.currentTime;
          const sceneChanged = currScene !== lastScene || media !== lastMedia || forceDrawRef.current;
          const frameChanged = vt !== lastVideoTime;

          if (sceneChanged || frameChanged) {
            forceDrawRef.current = false;
            lastScene = currScene;
            lastMedia = media;
            lastVideoTime = vt;

            const shouldSample = playing
              ? now - lastScopeSampleAt >= 750
              : sceneChanged && !pendingPausedScope
                ? now - lastScopeSampleAt >= 110
                : false;

            if (useNativeVideoRef.current) {
              if (shouldSample) {
                const scopes = renderer.sampleScopesFromSource(media);
                if (scopes) {
                  lastScopeSampleAt = now;
                  pendingPausedScope = false;
                  onScopesUpdateRef.current(scopes);
                }
              } else if (!playing && sceneChanged) {
                pendingPausedScope = true;
              }
            } else {
              renderer.setCustomLut(activeCustomLutRef.current);
              const vw = media.videoWidth || 1280;
              const vh = media.videoHeight || 720;
              const scopes = renderer.renderFrame(media, vw, vh, currScene, !playing && shouldSample);
              if (canvasPaintedMediaRef.current !== media) {
                setCanvasPaintedMedia(media);
              }
              if (playing && shouldSample) {
                const playScopes = renderer.sampleScopesFromSource(media);
                if (playScopes) {
                  lastScopeSampleAt = now;
                  onScopesUpdateRef.current(playScopes);
                }
              } else if (!playing && shouldSample && scopes) {
                lastScopeSampleAt = now;
                pendingPausedScope = false;
                onScopesUpdateRef.current(scopes);
              } else if (!playing && sceneChanged) {
                pendingPausedScope = true;
              }
            }
          } else if (!playing && pendingPausedScope && now - lastScopeSampleAt >= 110) {
            // Sample scopes once after rapid paused slider drags settle
            pendingPausedScope = false;
            lastScopeSampleAt = now;
            if (useNativeVideoRef.current) {
              const scopes = renderer.sampleScopesFromSource(media);
              if (scopes) onScopesUpdateRef.current(scopes);
            } else {
              renderer.setCustomLut(activeCustomLutRef.current);
              const vw = media.videoWidth || 1280;
              const vh = media.videoHeight || 720;
              const scopes = renderer.renderFrame(media, vw, vh, currScene, true);
              if (scopes) onScopesUpdateRef.current(scopes);
            }
          }
          }
        } else if (media instanceof HTMLImageElement && media.complete) {
          const sceneChanged = currScene !== lastScene || media !== lastMedia || forceDrawRef.current;
          if (sceneChanged) {
            forceDrawRef.current = false;
            lastScene = currScene;
            lastMedia = media;
            const shouldSample = now - lastScopeSampleAt >= 110;
            renderer.setCustomLut(activeCustomLutRef.current);
            const iw = media.naturalWidth || 1280;
            const ih = media.naturalHeight || 720;
            const scopes = renderer.renderFrame(media, iw, ih, currScene, shouldSample);
            if (canvasPaintedMediaRef.current !== media) {
              setCanvasPaintedMedia(media);
            }
            if (shouldSample && scopes) {
              lastScopeSampleAt = now;
              pendingPausedScope = false;
              onScopesUpdateRef.current(scopes);
            } else {
              pendingPausedScope = true;
            }
          } else if (pendingPausedScope && now - lastScopeSampleAt >= 110) {
            pendingPausedScope = false;
            lastScopeSampleAt = now;
            renderer.setCustomLut(activeCustomLutRef.current);
            const iw = media.naturalWidth || 1280;
            const ih = media.naturalHeight || 720;
            const scopes = renderer.renderFrame(media, iw, ih, currScene, true);
            if (scopes) onScopesUpdateRef.current(scopes);
          }
        }
      }

      raf = requestAnimationFrame(renderLoop);
    };

    raf = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(raf);
  }, []);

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
      // Fallback fixed-inset studio fullscreen
    }
  };

  const sampleSourcePixel = (rx: number, ry: number) => {
    if (!mediaElement) return;
    const sw = mediaElement instanceof HTMLVideoElement ? mediaElement.videoWidth : mediaElement.naturalWidth;
    const sh = mediaElement instanceof HTMLVideoElement ? mediaElement.videoHeight : mediaElement.naturalHeight;
    if (!sw || !sh) return;

    const c = document.createElement('canvas');
    c.width = 1;
    c.height = 1;
    const ctx = c.getContext('2d');
    if (!ctx) return;
    const sx = Math.max(0, Math.min(sw - 1, Math.floor(rx * sw)));
    const sy = Math.max(0, Math.min(sh - 1, Math.floor(ry * sh)));
    ctx.drawImage(mediaElement, sx, sy, 1, 1, 0, 0, 1, 1);
    const data = ctx.getImageData(0, 0, 1, 1).data;
    onEyedropperPick(data[0] / 255, data[1] / 255, data[2] / 255);
  };

  const getRelativeUV = (clientX: number, clientY: number, box: HTMLDivElement) => {
    const rect = box.getBoundingClientRect();
    return {
      rx: Math.min(0.98, Math.max(0.02, (clientX - rect.left) / rect.width)),
      ry: Math.min(0.98, Math.max(0.02, (clientY - rect.top) / rect.height)),
    };
  };

  const handleMaskPointerMove = (rx: number, ry: number) => {
    if (!selectedNode || !dragHandle) return;
    const p = selectedNode.params;

    if (dragHandle === 'split') {
      onSplitChange(rx);
      return;
    }
    if (dragHandle === 'mask-move') {
      onMaskTransform({
        maskX: Number(rx.toFixed(3)),
        maskY: Number(ry.toFixed(3)),
      });
      return;
    }

    // Aspect-corrected delta relative to mask center (matches shader's 1.7777 aspect factor)
    const dx = (rx - p.maskX) * 1.7777;
    const dy = ry - p.maskY;

    if (dragHandle === 'mask-rotate') {
      if (p.maskShape === 'gradient') {
        const ang = Math.atan2(dy, dx);
        onMaskTransform({ maskAngle: Number(ang.toFixed(3)) });
      } else {
        // Top stem is at local (0, -ry), so atan2(dx, -dy) aligns handle cleanly to pointer
        const ang = Math.atan2(dx, -dy);
        onMaskTransform({ maskAngle: Number(ang.toFixed(3)) });
      }
      return;
    }

    const cosA = Math.cos(p.maskAngle);
    const sinA = Math.sin(p.maskAngle);
    const localX = dx * cosA + dy * sinA;
    const localY = -dx * sinA + dy * cosA;

    if (dragHandle === 'mask-width') {
      const nextR = Math.max(0.06, Math.min(0.9, Math.abs(localX)));
      onMaskTransform({ maskRadius: Number(nextR.toFixed(3)) });
    } else if (dragHandle === 'mask-height') {
      const nextRY = Math.max(0.06, Math.min(0.9, Math.abs(localY)));
      onMaskTransform({ maskRadiusY: Number(nextRY.toFixed(3)) });
    }
  };

  const showMaskOverlay = Boolean(mediaElement && selectedNode?.enabled && selectedNode.params.maskEnabled);
  const maskShape = selectedNode?.params.maskShape ?? 'ellipse';
  const maskAngleDeg = ((selectedNode?.params.maskAngle ?? 0) * 180) / Math.PI;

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
              minHeight: 240,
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
        const files = Array.from(e.dataTransfer.files ?? []);
        files.forEach((file, idx) => onDropFile(file, idx === 0));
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
          cursor: eyedropperMode ? 'crosshair' : mediaElement && scene.splitEnabled ? 'ew-resize' : 'default',
        }}
        onPointerDown={(e) => {
          if (!mediaElement) return;
          const { rx, ry } = getRelativeUV(e.clientX, e.clientY, e.currentTarget);
          if (eyedropperMode) {
            sampleSourcePixel(rx, ry);
            return;
          }
          if (scene.splitEnabled) {
            setDragHandle('split');
            onSplitChange(rx);
          }
        }}
        onPointerMove={(e) => {
          const { rx, ry } = getRelativeUV(e.clientX, e.clientY, e.currentTarget);
          if (dragPolyIdx !== null) {
            onPolygonVertexMove(dragPolyIdx, rx, ry);
            return;
          }
          if (dragHandle) {
            handleMaskPointerMove(rx, ry);
          }
        }}
        onPointerUp={() => {
          setDragHandle(null);
          setDragPolyIdx(null);
        }}
        onPointerLeave={() => {
          setDragHandle(null);
          setDragPolyIdx(null);
        }}
      >
        <div
          ref={videoHostRef}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 1,
            pointerEvents: 'none',
            opacity: 1,
          }}
        />
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          style={{
            position: 'absolute',
            inset: 0,
            zIndex: 2,
            width: '100%',
            height: '100%',
            objectFit: 'contain',
            display: 'block',
            background: '#0b0e12',
            opacity: mediaElement && !useNativeVideo && canvasPaintedMedia === mediaElement ? 1 : 0,
            pointerEvents: 'none',
          }}
        />

        {eyedropperMode && mediaElement && (
          <div
            onPointerDown={(e) => e.stopPropagation()}
            style={{
              position: 'absolute',
              top: 14,
              left: '50%',
              transform: 'translateX(-50%)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              padding: '6px 14px',
              borderRadius: 999,
              background: 'rgba(17, 21, 28, 0.82)',
              color: '#fff',
              fontSize: 12,
              fontWeight: 600,
              zIndex: 25,
              border: '1px solid rgba(255,255,255,0.28)',
            }}
          >
            <Pipette size={13} color="#ff263d" />
            <span>
              {eyedropperMode === 'whiteBalance'
                ? '吸管模式：点击画面中的中性灰/白色区域自动校准白平衡'
                : '吸管模式：点击画面中想要抠像的颜色区域'}
            </span>
            <button
              onClick={onCancelEyedropper}
              style={{ border: 'none', background: 'rgba(255,255,255,0.18)', color: '#fff', borderRadius: 999, padding: '2px 8px', fontSize: 11, cursor: 'pointer' }}
            >
              取消
            </button>
          </div>
        )}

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

        {/* Direct On-Canvas Interactive Mask Handles (Center + Width + Height + Rotation) */}
        {showMaskOverlay && selectedNode && !eyedropperMode && (
          <>
            {(maskShape === 'ellipse' || maskShape === 'rect') && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragHandle('mask-move');
                }}
                title="拖动移动蒙版中心 · 拖动边缘手柄拉伸宽高或旋转"
                style={{
                  position: 'absolute',
                  left: `${selectedNode.params.maskX * 100}%`,
                  top: `${selectedNode.params.maskY * 100}%`,
                  width: `${selectedNode.params.maskRadius * 112.5}%`,
                  height: `${selectedNode.params.maskRadiusY * 200}%`,
                  transform: `translate(-50%, -50%) rotate(${maskAngleDeg}deg)`,
                  borderRadius: maskShape === 'ellipse' ? '50%' : 6,
                  border: '1.5px dashed rgba(255, 255, 255, 0.92)',
                  boxShadow: '0 0 0 1px rgba(223, 27, 47, 0.78)',
                  cursor: 'move',
                  zIndex: 15,
                }}
              >
                {/* Center Dot */}
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: '50%',
                    transform: 'translate(-50%, -50%)',
                    width: 10,
                    height: 10,
                    borderRadius: '50%',
                    background: '#df1b2f',
                    border: '2px solid #fff',
                    pointerEvents: 'none',
                  }}
                />

                {/* Top Rotation Stem Handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragHandle('mask-rotate');
                  }}
                  title="拖动旋转蒙版角度"
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: -26,
                    transform: 'translateX(-50%)',
                    width: 20,
                    height: 20,
                    borderRadius: '50%',
                    background: 'rgba(255,255,255,0.95)',
                    border: '1.5px solid #df1b2f',
                    color: '#df1b2f',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'grab',
                    boxShadow: '0 2px 8px rgba(0,0,0,0.35)',
                  }}
                >
                  <RotateCw size={10} />
                </div>
                <div
                  style={{
                    position: 'absolute',
                    left: '50%',
                    top: -8,
                    width: 1.5,
                    height: 8,
                    background: '#fff',
                    transform: 'translateX(-50%)',
                    pointerEvents: 'none',
                  }}
                />

                {/* Right Width Handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragHandle('mask-width');
                  }}
                  title="拖动拉伸宽度"
                  style={{
                    position: 'absolute',
                    right: -6,
                    top: '50%',
                    transform: 'translateY(-50%)',
                    width: 11,
                    height: 18,
                    borderRadius: 4,
                    background: '#ffffff',
                    border: '1.5px solid #df1b2f',
                    cursor: 'ew-resize',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                  }}
                />

                {/* Bottom Height Handle */}
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragHandle('mask-height');
                  }}
                  title="拖动拉伸高度"
                  style={{
                    position: 'absolute',
                    bottom: -6,
                    left: '50%',
                    transform: 'translateX(-50%)',
                    width: 18,
                    height: 11,
                    borderRadius: 4,
                    background: '#ffffff',
                    border: '1.5px solid #df1b2f',
                    cursor: 'ns-resize',
                    boxShadow: '0 2px 6px rgba(0,0,0,0.35)',
                  }}
                />
              </div>
            )}

            {maskShape === 'gradient' && (
              <div
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setDragHandle('mask-move');
                }}
                style={{
                  position: 'absolute',
                  left: `${selectedNode.params.maskX * 100}%`,
                  top: `${selectedNode.params.maskY * 100}%`,
                  width: 240,
                  height: 2,
                  transform: `translate(-50%, -50%) rotate(${maskAngleDeg + 90}deg)`,
                  background: 'rgba(255,255,255,0.9)',
                  boxShadow: '0 0 8px rgba(223,27,47,0.8)',
                  cursor: 'move',
                  zIndex: 15,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <div style={{ width: 12, height: 12, borderRadius: '50%', background: '#df1b2f', border: '2px solid #fff' }} />
                <div
                  onPointerDown={(e) => {
                    e.stopPropagation();
                    setDragHandle('mask-rotate');
                  }}
                  title="拖动旋转渐变方向"
                  style={{
                    position: 'absolute',
                    right: -12,
                    width: 18,
                    height: 18,
                    borderRadius: '50%',
                    background: '#fff',
                    border: '1.5px solid #df1b2f',
                    color: '#df1b2f',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    cursor: 'grab',
                  }}
                >
                  <RotateCw size={9} />
                </div>
              </div>
            )}

            {maskShape === 'polygon' && (
              <>
                <svg
                  viewBox="0 0 100 100"
                  preserveAspectRatio="none"
                  style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', pointerEvents: 'none', zIndex: 14 }}
                >
                  <polygon
                    points={selectedNode.params.maskPolygon.map(([x, y]) => `${x * 100},${y * 100}`).join(' ')}
                    fill="rgba(223, 27, 47, 0.08)"
                    stroke="#ffffff"
                    strokeWidth="0.35"
                    strokeDasharray="1.2 1"
                  />
                </svg>
                {selectedNode.params.maskPolygon.map(([vx, vy], idx) => (
                  <div
                    key={idx}
                    onPointerDown={(e) => {
                      e.stopPropagation();
                      setDragPolyIdx(idx);
                    }}
                    title={`拖动顶点 ${idx + 1}`}
                    style={{
                      position: 'absolute',
                      left: `${vx * 100}%`,
                      top: `${vy * 100}%`,
                      transform: 'translate(-50%, -50%)',
                      width: 12,
                      height: 12,
                      borderRadius: '50%',
                      background: '#df1b2f',
                      border: '2px solid #ffffff',
                      boxShadow: '0 2px 8px rgba(0,0,0,0.45)',
                      cursor: 'grab',
                      zIndex: 18,
                    }}
                  />
                ))}
              </>
            )}
          </>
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
                zIndex: 16,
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
                zIndex: 16,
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
                zIndex: 16,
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
              zIndex: 30,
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
