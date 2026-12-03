import React, { useEffect, useRef, useState } from 'react';
import { Play, Pause, SkipBack, SkipForward } from 'lucide-react';
import { GpuGradingRenderer, type ActiveBackend, type ScopeTelemetry } from '../engine/webgpuPipeline';
import type { ClipItem, GradeParams } from '../types/grading';
import { GlassButton } from './GlassButton';

interface CinemaViewportProps {
  params: GradeParams;
  activeClip: ClipItem;
  mediaElement: HTMLVideoElement | HTMLImageElement | null;
  onSplitChange: (pos: number) => void;
  onBackendReady: (backend: ActiveBackend) => void;
  onScopesUpdate: (scopes: ScopeTelemetry | null) => void;
  canvasRefExternal: React.MutableRefObject<HTMLCanvasElement | null>;
}

export const CinemaViewport: React.FC<CinemaViewportProps> = ({
  params,
  activeClip,
  mediaElement,
  onSplitChange,
  onBackendReady,
  onScopesUpdate,
  canvasRefExternal,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<GpuGradingRenderer | null>(null);
  const synthCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const [isPlaying, setIsPlaying] = useState(true);
  const [draggingSplit, setDraggingSplit] = useState(false);
  const [timecode, setTimecode] = useState('00:01:14:08');

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvasRefExternal.current = canvas;

    const renderer = new GpuGradingRenderer(canvas);
    rendererRef.current = renderer;
    renderer.init().then((b) => onBackendReady(b));

    const synth = document.createElement('canvas');
    synth.width = 1280;
    synth.height = 720;
    synthCanvasRef.current = synth;
  }, [canvasRefExternal, onBackendReady]);

  useEffect(() => {
    let raf = 0;
    let tick = 0;

    const drawSyntheticCinemaFrame = (t: number) => {
      const c = synthCanvasRef.current;
      if (!c) return null;
      const ctx = c.getContext('2d');
      if (!ctx) return null;

      const [c0, c1, c2] = activeClip.palette;
      const w = c.width;
      const h = c.height;

      const bg = ctx.createLinearGradient(0, 0, w, h);
      bg.addColorStop(0, c0);
      bg.addColorStop(0.55, c1);
      bg.addColorStop(1, c2);
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Subtle architectural light shafts & portrait silhouette for authentic grading feedback
      const drift = Math.sin(t * 0.015) * 40;
      const sun = ctx.createRadialGradient(w * 0.56 + drift, h * 0.34, 24, w * 0.56 + drift, h * 0.34, 420);
      sun.addColorStop(0, 'rgba(255, 246, 232, 0.92)');
      sun.addColorStop(0.45, 'rgba(235, 195, 165, 0.34)');
      sun.addColorStop(1, 'rgba(15, 20, 26, 0.0)');
      ctx.fillStyle = sun;
      ctx.fillRect(0, 0, w, h);

      // Architectural arches
      ctx.fillStyle = 'rgba(14, 18, 24, 0.34)';
      ctx.fillRect(0, 0, w * 0.19, h);
      ctx.fillRect(w * 0.81, 0, w * 0.19, h);

      // Editorial subject silhouette + crimson highlight accent
      ctx.fillStyle = 'rgba(18, 20, 24, 0.88)';
      ctx.beginPath();
      ctx.ellipse(w * 0.48, h * 0.92, 165, 240, 0, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(w * 0.48, h * 0.45, 74, 96, 0, 0, Math.PI * 2);
      ctx.fill();

      // Specular rim light on profile
      ctx.strokeStyle = 'rgba(255, 232, 208, 0.55)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(w * 0.48, h * 0.45, 74, -0.75, 0.85);
      ctx.stroke();

      // Subtle crimson focal accent for skin/red-separation testing
      ctx.fillStyle = '#d42034';
      ctx.beginPath();
      ctx.ellipse(w * 0.53, h * 0.49, 10, 5, 0, 0, Math.PI * 2);
      ctx.fill();

      return c;
    };

    const renderLoop = () => {
      if (isPlaying) {
        tick += 1;
        if (tick % 6 === 0) {
          const secs = Math.floor(tick / 24);
          const f = tick % 24;
          setTimecode(`00:01:${String(14 + (secs % 45)).padStart(2, '0')}:${String(f).padStart(2, '0')}`);
        }
      }

      const renderer = rendererRef.current;
      if (renderer) {
        if (mediaElement instanceof HTMLVideoElement && mediaElement.readyState >= 2) {
          const scopes = renderer.renderFrame(
            mediaElement,
            mediaElement.videoWidth || 1280,
            mediaElement.videoHeight || 720,
            params,
          );
          if (tick % 2 === 0) onScopesUpdate(scopes);
        } else if (mediaElement instanceof HTMLImageElement && mediaElement.complete) {
          const scopes = renderer.renderFrame(
            mediaElement,
            mediaElement.naturalWidth || 1280,
            mediaElement.naturalHeight || 720,
            params,
          );
          if (tick % 4 === 0) onScopesUpdate(scopes);
        } else {
          const synth = drawSyntheticCinemaFrame(tick);
          if (synth) {
            const scopes = renderer.renderFrame(synth, synth.width, synth.height, params);
            if (tick % 3 === 0) onScopesUpdate(scopes);
          }
        }
      }

      raf = requestAnimationFrame(renderLoop);
    };

    raf = requestAnimationFrame(renderLoop);
    return () => cancelAnimationFrame(raf);
  }, [activeClip, isPlaying, mediaElement, onScopesUpdate, params]);

  const handlePointerSplit = (clientX: number, target: HTMLDivElement) => {
    const rect = target.getBoundingClientRect();
    const ratio = Math.min(0.96, Math.max(0.04, (clientX - rect.left) / rect.width));
    onSplitChange(ratio);
  };

  return (
    <div
      className="glass-panel"
      style={{
        position: 'relative',
        flex: 1,
        height: '100%',
        padding: 10,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        overflow: 'hidden',
      }}
    >
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: '100%',
          borderRadius: 18,
          overflow: 'hidden',
          background: '#111418',
          boxShadow: 'inset 0 0 0 1px rgba(255,255,255,0.22)',
          cursor: params.splitEnabled ? 'ew-resize' : 'default',
        }}
        onPointerDown={(e) => {
          if (!params.splitEnabled) return;
          setDraggingSplit(true);
          handlePointerSplit(e.clientX, e.currentTarget);
        }}
        onPointerMove={(e) => {
          if (!draggingSplit || !params.splitEnabled) return;
          handlePointerSplit(e.clientX, e.currentTarget);
        }}
        onPointerUp={() => setDraggingSplit(false)}
        onPointerLeave={() => setDraggingSplit(false)}
      >
        <canvas
          ref={canvasRef}
          width={1280}
          height={720}
          style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
        />

        {/* Before / After Floating Badges & True Red Split Wipe Handle */}
        {params.splitEnabled && (
          <>
            <span
              style={{
                position: 'absolute',
                top: 14,
                left: 14,
                padding: '4px 11px',
                borderRadius: 999,
                background: 'rgba(255,255,255,0.2)',
                backdropFilter: 'blur(12px)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 600,
                border: '1px solid rgba(255,255,255,0.35)',
              }}
            >
              原片 Before
            </span>
            <span
              style={{
                position: 'absolute',
                top: 14,
                right: 14,
                padding: '4px 11px',
                borderRadius: 999,
                background: 'rgba(230,25,46,0.75)',
                backdropFilter: 'blur(12px)',
                color: '#ffffff',
                fontSize: 11,
                fontWeight: 600,
                border: '1px solid rgba(255,200,205,0.45)',
              }}
            >
              调色 After
            </span>

            <div
              style={{
                position: 'absolute',
                top: 0,
                bottom: 0,
                left: `${params.splitPosition * 100}%`,
                width: 2,
                background: 'var(--accent-red)',
                boxShadow: '0 0 14px rgba(230, 25, 46, 0.7)',
                pointerEvents: 'none',
              }}
            >
              <div
                style={{
                  position: 'absolute',
                  top: '50%',
                  left: '50%',
                  transform: 'translate(-50%, -50%)',
                  padding: '6px 10px',
                  borderRadius: 999,
                  background: 'var(--accent-red)',
                  color: '#fff',
                  fontSize: 11,
                  fontWeight: 700,
                  boxShadow: '0 6px 18px rgba(230, 25, 46, 0.5)',
                  border: '1px solid rgba(255,255,255,0.55)',
                }}
              >
                A/B
              </div>
            </div>
          </>
        )}

        {/* Minimal Floating Glass Transport Pill */}
        <div
          onPointerDown={(e) => e.stopPropagation()}
          style={{
            position: 'absolute',
            bottom: 16,
            left: '50%',
            transform: 'translateX(-50%)',
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            padding: '6px 14px',
            borderRadius: 9999,
            background: 'rgba(255, 255, 255, 0.62)',
            backdropFilter: 'blur(20px) saturate(160%)',
            border: '1px solid rgba(255, 255, 255, 0.85)',
            boxShadow: '0 12px 28px rgba(15, 23, 42, 0.18)',
          }}
        >
          <GlassButton
            style={{ padding: '6px 8px' }}
            onClick={() => {
              if (mediaElement instanceof HTMLVideoElement) mediaElement.currentTime = 0;
            }}
          >
            <SkipBack size={13} />
          </GlassButton>
          <GlassButton
            active={isPlaying}
            style={{ padding: '7px 12px' }}
            onClick={() => {
              const next = !isPlaying;
              setIsPlaying(next);
              if (mediaElement instanceof HTMLVideoElement) {
                next ? void mediaElement.play() : mediaElement.pause();
              }
            }}
          >
            {isPlaying ? <Pause size={13} /> : <Play size={13} />}
          </GlassButton>
          <GlassButton style={{ padding: '6px 8px' }}>
            <SkipForward size={13} />
          </GlassButton>
          <span
            style={{
              fontFamily: 'var(--font-mono)',
              fontSize: 12,
              fontWeight: 600,
              color: '#14181f',
              paddingLeft: 4,
            }}
          >
            {timecode}
          </span>
        </div>
      </div>
    </div>
  );
};
