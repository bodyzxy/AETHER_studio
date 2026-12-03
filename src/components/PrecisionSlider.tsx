import React, { useRef } from 'react';

interface PrecisionSliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  suffix?: string;
  onChange: (val: number) => void;
}

export const PrecisionSlider: React.FC<PrecisionSliderProps> = ({
  label,
  value,
  min,
  max,
  step = 0.01,
  defaultValue = 0,
  suffix = '',
  onChange,
}) => {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const ratio = Math.max(0, Math.min(1, (value - min) / (max - min)));
  const zeroRatio = Math.max(0, Math.min(1, (defaultValue - min) / (max - min)));

  const updateFromClientX = (clientX: number) => {
    const el = trackRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
    const raw = min + t * (max - min);
    const snapped = Math.round(raw / step) * step;
    onChange(Number(snapped.toFixed(4)));
  };

  const fillLeft = Math.min(ratio, zeroRatio) * 100;
  const fillWidth = Math.abs(ratio - zeroRatio) * 100;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <span style={{ fontSize: 11.5, fontWeight: 560, color: 'var(--text-secondary)', letterSpacing: '0.01em' }}>
          {label}
        </span>
        <span
          className="tabular-nums"
          style={{
            fontSize: 11,
            fontFamily: 'var(--font-mono)',
            fontWeight: 600,
            color: Math.abs(value - defaultValue) > 0.005 ? 'var(--accent-red)' : 'var(--text-primary)',
          }}
        >
          {value > 0 && min < 0 ? `+${value.toFixed(2)}` : value.toFixed(2)}
          {suffix}
        </span>
      </div>

      {/* Machined Recessed Frosted Track */}
      <div
        ref={trackRef}
        onDoubleClick={() => onChange(defaultValue)}
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          updateFromClientX(e.clientX);
        }}
        onPointerMove={(e) => {
          if (e.buttons !== 1) return;
          updateFromClientX(e.clientX);
        }}
        title="拖动调节，双击复位"
        style={{
          position: 'relative',
          height: 18,
          display: 'flex',
          alignItems: 'center',
          cursor: 'ew-resize',
        }}
      >
        <div
          style={{
            position: 'relative',
            width: '100%',
            height: 5,
            borderRadius: 999,
            background: 'rgba(148, 163, 184, 0.28)',
            boxShadow: 'inset 0 1px 2px rgba(15, 23, 42, 0.14)',
          }}
        >
          {/* Default zero detent mark */}
          <div
            style={{
              position: 'absolute',
              left: `${zeroRatio * 100}%`,
              top: -2,
              width: 1.5,
              height: 9,
              background: 'rgba(100, 116, 139, 0.45)',
              transform: 'translateX(-50%)',
            }}
          />
          {/* Active Crimson Capillary Fill */}
          <div
            style={{
              position: 'absolute',
              left: `${fillLeft}%`,
              width: `${fillWidth}%`,
              top: 0,
              bottom: 0,
              borderRadius: 999,
              background: 'linear-gradient(90deg, var(--accent-red), var(--accent-red-bright))',
            }}
          />
        </div>

        {/* Machined Silver Thumb */}
        <div
          style={{
            position: 'absolute',
            left: `${ratio * 100}%`,
            transform: 'translateX(-50%)',
            width: 14,
            height: 14,
            borderRadius: '50%',
            background: 'radial-gradient(circle at 35% 30%, #ffffff 0%, #dde4ed 70%, #b7c2cf 100%)',
            border: '1.5px solid rgba(255, 255, 255, 0.95)',
            boxShadow: '0 2px 7px rgba(15, 23, 42, 0.24), 0 0 0 1px rgba(148, 163, 184, 0.35)',
            pointerEvents: 'none',
          }}
        />
      </div>
    </div>
  );
};
