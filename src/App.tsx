import React, { useCallback, useEffect, useRef, useState } from 'react';
import { TopGlassBar } from './components/TopGlassBar';
import { LeftClipLookRail } from './components/LeftClipLookRail';
import { CinemaViewport } from './components/CinemaViewport';
import { RightTelemetryStack } from './components/RightTelemetryStack';
import { BottomCommandDock } from './components/BottomCommandDock';
import {
  DEFAULT_GRADE_PARAMS,
  SAMPLE_CLIPS,
  type ClipItem,
  type GradeLayer,
  type GradeParams,
  type ToolDockTab,
} from './types/grading';
import type { ActiveBackend, ScopeTelemetry } from './engine/webgpuPipeline';
import { syncGradeToRust } from './engine/tauriBridge';

const INITIAL_LAYERS: GradeLayer[] = [
  { id: 'input', label: '原片色彩空间', subtitle: 'ACEScct Linear', enabled: true },
  { id: 'primary', label: '曝光与色彩平衡', subtitle: 'Lift / Gamma / Gain', enabled: true, dockTarget: 'balance' },
  { id: 'curve', label: '电影感曲线', subtitle: '5-Point Spline', enabled: true, dockTarget: 'curves' },
  { id: 'lut', label: '胶片 LUT 模拟', subtitle: '3D Film Emulation', enabled: true, dockTarget: 'lut' },
];

export const App: React.FC = () => {
  const [clips, setClips] = useState<ClipItem[]>(SAMPLE_CLIPS);
  const [activeClip, setActiveClip] = useState<ClipItem>(SAMPLE_CLIPS[0]);
  const [params, setParams] = useState<GradeParams>(DEFAULT_GRADE_PARAMS);
  const [activeTab, setActiveTab] = useState<ToolDockTab | null>('balance');
  const [backend, setBackend] = useState<ActiveBackend>('WebGPU');
  const [scopes, setScopes] = useState<ScopeTelemetry | null>(null);
  const [layers, setLayers] = useState<GradeLayer[]>(INITIAL_LAYERS);
  const [mediaEl, setMediaEl] = useState<HTMLVideoElement | HTMLImageElement | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const viewportCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const updateParams = useCallback((patch: Partial<GradeParams>) => {
    setParams((prev) => ({ ...prev, ...patch }));
  }, []);

  useEffect(() => {
    void syncGradeToRust(params);
  }, [params]);

  const handleSelectClip = (clip: ClipItem) => {
    setActiveClip(clip);
    setMediaEl(null);
    setParams({
      ...DEFAULT_GRADE_PARAMS,
      ...(clip.presetOverrides ?? {}),
    });
  };

  const handleFileImport = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const url = URL.createObjectURL(file);

    const imported: ClipItem = {
      id: `local-${Date.now()}`,
      name: file.name,
      codec: file.type.startsWith('video/') ? 'LOCAL VIDEO' : 'STILL RAW',
      fps: '60 fps',
      duration: '00:00:30:00',
      palette: ['#1d2126', '#6e7782', '#e4e8ee'],
    };

    if (file.type.startsWith('video/')) {
      const video = document.createElement('video');
      video.src = url;
      video.loop = true;
      video.muted = true;
      video.playsInline = true;
      video.onloadeddata = () => {
        void video.play();
        setMediaEl(video);
      };
    } else {
      const img = new Image();
      img.src = url;
      img.onload = () => setMediaEl(img);
    }

    setClips((prev) => [imported, ...prev]);
    setActiveClip(imported);
  };

  const handleExportFrame = () => {
    const canvas = viewportCanvasRef.current;
    if (!canvas) return;
    const link = document.createElement('a');
    link.download = `${activeClip.name.replace(/\.[^.]+$/, '')}_graded.png`;
    link.href = canvas.toDataURL('image/png');
    link.click();
  };

  const handleToggleLayer = (id: string) => {
    setLayers((prev) =>
      prev.map((l) => (l.id === id ? { ...l, enabled: !l.enabled } : l)),
    );
  };

  return (
    <div
      style={{
        width: '100%',
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept="video/*,image/*"
        style={{ display: 'none' }}
        onChange={handleFileImport}
      />

      <TopGlassBar
        activeClip={activeClip}
        backend={backend}
        splitEnabled={params.splitEnabled}
        onToggleSplit={() => updateParams({ splitEnabled: !params.splitEnabled })}
        onResetGrade={() => setParams(DEFAULT_GRADE_PARAMS)}
        onImportMedia={() => fileInputRef.current?.click()}
        onExportFrame={handleExportFrame}
      />

      {/* Main Spatial Floating Workspace */}
      <main
        style={{
          flex: 1,
          minHeight: 0,
          display: 'flex',
          alignItems: 'stretch',
          gap: 14,
          padding: '8px 22px 12px',
        }}
      >
        <LeftClipLookRail
          clips={clips}
          activeClipId={activeClip.id}
          onSelectClip={handleSelectClip}
        />

        <CinemaViewport
          params={params}
          activeClip={activeClip}
          mediaElement={mediaEl}
          onSplitChange={(pos) => updateParams({ splitPosition: pos })}
          onBackendReady={setBackend}
          onScopesUpdate={setScopes}
          canvasRefExternal={viewportCanvasRef}
        />

        <RightTelemetryStack
          scopes={scopes}
          layers={layers}
          onToggleLayer={handleToggleLayer}
          onJumpToTool={(tab) => setActiveTab(tab)}
        />
      </main>

      <BottomCommandDock
        activeTab={activeTab}
        onSelectTab={setActiveTab}
        params={params}
        onChange={updateParams}
      />
    </div>
  );
};

export default App;
