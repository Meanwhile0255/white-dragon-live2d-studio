import React from 'react';
import { useI18n } from '../i18n/translations';

interface StudioSliderProps {
  label: string;
  parameterId?: string;
  sublabel?: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  defaultValue?: number;
  unit?: string;
  readOnly?: boolean;
  onChange?: (val: number) => void;
}

export const StudioSlider: React.FC<StudioSliderProps> = React.memo(({
  label,
  parameterId,
  sublabel,
  value,
  min,
  max,
  step = 0.01,
  defaultValue,
  unit = '',
  readOnly = false,
  onChange,
}) => {
  const { t } = useI18n();
  const pct = Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100));
  const hasZeroCenter = min < 0 && max > 0;
  const zeroPct = hasZeroCenter ? ((0 - min) / (max - min)) * 100 : 0;

  const formatted =
    Math.abs(step) >= 0.5
      ? `${value >= 0 && hasZeroCenter ? '+' : ''}${value.toFixed(1)}${unit}`
      : `${value >= 0 && hasZeroCenter ? '+' : ''}${value.toFixed(2)}${unit}`;

  return (
    <div data-parameter={parameterId} tabIndex={parameterId && readOnly ? -1 : undefined} className="group py-1.5" data-tooltip={readOnly ? t.sliderPhysicsTip : undefined}>
      <div className="flex items-baseline justify-between gap-2 mb-1">
        <div className="flex items-baseline gap-1.5 min-w-0">
          <span className="text-[12px] font-medium truncate text-[var(--md-sys-color-on-surface)]">
            {label}
          </span>
          {sublabel && (
            <span className="text-[10px] truncate text-[var(--md-sys-color-on-surface-variant)] opacity-75">
              {sublabel}
            </span>
          )}
        </div>
        <span
          className="font-mono-num text-[11px] font-medium px-1.5 py-0.5 rounded-md shrink-0"
          style={{
            background: 'var(--md-sys-color-surface-container-high)',
            color: readOnly
              ? 'var(--md-sys-color-secondary)'
              : 'var(--md-sys-color-on-surface)',
          }}
        >
          {formatted}
        </span>
      </div>

      <div className="relative flex items-center h-5">
        {/* Visual MD3 active track behind transparent range track */}
        <div
          className="pointer-events-none absolute left-0 right-0 h-[6px] rounded-full overflow-hidden"
          style={{ background: 'var(--md-sys-color-surface-container-highest)' }}
        >
          {hasZeroCenter ? (
            <div
              className="absolute top-0 bottom-0 rounded-full"
              style={{
                left: `${Math.min(zeroPct, pct)}%`,
                width: `${Math.abs(pct - zeroPct)}%`,
                background: readOnly
                  ? 'var(--md-sys-color-secondary)'
                  : 'var(--md-sys-color-primary)',
                opacity: readOnly ? 0.8 : 1,
              }}
            />
          ) : (
            <div
              className="absolute top-0 bottom-0 left-0 rounded-full"
              style={{
                width: `${pct}%`,
                background: readOnly
                  ? 'var(--md-sys-color-secondary)'
                  : 'var(--md-sys-color-primary)',
                opacity: readOnly ? 0.8 : 1,
              }}
            />
          )}
        </div>

        {/* Apple HIG center zero-detent tick */}
        {hasZeroCenter && (
          <div
            className="pointer-events-none absolute w-[2px] h-2.5 rounded-full"
            style={{
              left: `calc(${zeroPct}% - 1px)`,
              background: 'var(--md-sys-color-outline)',
              opacity: 0.45,
            }}
          />
        )}

        <input
          type="range"
          aria-label={label}
          aria-valuetext={formatted}
          className="studio-slider studio-slider--overlay relative z-10"
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={readOnly}
          onChange={(e) => onChange?.(parseFloat(e.target.value))}
          style={{
            opacity: readOnly ? 0.55 : 1,
            cursor: readOnly ? 'default' : 'pointer',
          }}
        />
      </div>
    </div>
  );
});
