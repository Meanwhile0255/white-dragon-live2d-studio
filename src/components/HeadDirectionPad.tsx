import React from 'react';
import {
  ArrowUpLeft, ArrowUp, ArrowUpRight, ArrowLeft, CircleDot,
  ArrowRight, ArrowDownLeft, ArrowDown, ArrowDownRight,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { headDirections, stepHead, type HeadAngles } from './headDirections';

const icons = [
  ArrowUpLeft, ArrowUp, ArrowUpRight,
  ArrowLeft, CircleDot, ArrowRight,
  ArrowDownLeft, ArrowDown, ArrowDownRight,
];

export const HeadDirectionPad = React.memo(function HeadDirectionPad({
  x, y, onChange,
}: {
  x: number;
  y: number;
  onChange: (angles: HeadAngles) => void;
}) {
  const { t } = useI18n();
  const label = (yaw: number, pitch: number) =>
    `${t.paramLabels.ParamAngleX} ${yaw}°, ${t.paramLabels.ParamAngleY} ${pitch}°`;

  function onKeyDown(event: React.KeyboardEvent) {
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const next = stepHead(event.key, x, y);
    if (!next) return;
    event.preventDefault();
    event.stopPropagation();
    if (next.ParamAngleX !== x || next.ParamAngleY !== y) onChange(next);
  }

  return (
    <div
      role="group"
      aria-label={t.paramGroups.head}
      aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Home"
      onKeyDown={onKeyDown}
      className="grid grid-cols-3 gap-1 self-center py-1"
    >
      {headDirections.map((angles, index) => {
        const Icon = icons[index];
        const active = x === angles.ParamAngleX && y === angles.ParamAngleY;
        const name = label(angles.ParamAngleX, angles.ParamAngleY);
        return (
          <button
            key={index}
            type="button"
            aria-label={name}
            aria-pressed={active}
            data-tooltip={name}
            onClick={() => onChange(angles)}
            className="md3-interactive flex h-11 w-11 items-center justify-center rounded-lg cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-1"
            style={{
              background: active ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container-high)',
              color: active ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface)',
            }}
          >
            <Icon className="w-4 h-4" aria-hidden="true" />
          </button>
        );
      })}
      <span className="sr-only" aria-live="polite">{label(x, y)}</span>
    </div>
  );
});
