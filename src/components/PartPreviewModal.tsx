import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Contrast,
  Download,
  Maximize2,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { Live2DPartMeta } from '../types/live2d';
import { useI18n } from '../i18n/translations';

interface PartPreviewModalProps {
  parts: Live2DPartMeta[];
  activePartId: string | null;
  onSelectPart: (id: string) => void;
  onClose: () => void;
}

export const PartPreviewModal: React.FC<PartPreviewModalProps> = React.memo(({
  parts,
  activePartId,
  onSelectPart,
  onClose,
}) => {
  const { t, getPartLabel } = useI18n();
  const [zoom, setZoom] = useState(1.15);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [darkBackdrop, setDarkBackdrop] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ active: boolean; sx: number; sy: number; ox: number; oy: number }>({
    active: false,
    sx: 0,
    sy: 0,
    ox: 0,
    oy: 0,
  });

  const currentIdx = activePartId ? parts.findIndex((p) => p.id === activePartId) : -1;
  const part = currentIdx >= 0 ? parts[currentIdx] : null;

  const open = part !== null;
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!open || !dialog) return;
    dialog.showModal();
    return () => dialog.close();
  }, [open]);

  useEffect(() => {
    setZoom(1.15);
    setPan({ x: 0, y: 0 });
  }, [activePartId]);

  useEffect(() => {
    if (!part) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'ArrowLeft' && parts.length > 1) {
        const prev = (currentIdx - 1 + parts.length) % parts.length;
        onSelectPart(parts[prev].id);
      } else if (e.key === 'ArrowRight' && parts.length > 1) {
        const next = (currentIdx + 1) % parts.length;
        onSelectPart(parts[next].id);
      } else if (e.key === '+' || e.key === '=') {
        setZoom((z) => Math.min(5, +(z + 0.3).toFixed(2)));
      } else if (e.key === '-') {
        setZoom((z) => Math.max(0.5, +(z - 0.3).toFixed(2)));
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [part, currentIdx, parts, onClose, onSelectPart]);

  useEffect(() => {
    const stage = stageRef.current;
    if (!part || !stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const delta = e.deltaY < 0 ? 0.22 : -0.22;
      setZoom((z) => Math.max(0.5, Math.min(5, +(z + delta).toFixed(2))));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [part]);

  if (!part) return null;

  const goPrev = () => {
    if (parts.length <= 1) return;
    onSelectPart(parts[(currentIdx - 1 + parts.length) % parts.length].id);
  };

  const goNext = () => {
    if (parts.length <= 1) return;
    onSelectPart(parts[(currentIdx + 1) % parts.length].id);
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    dragRef.current = {
      active: true,
      sx: e.clientX,
      sy: e.clientY,
      ox: pan.x,
      oy: pan.y,
    };
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!dragRef.current.active) return;
    setPan({
      x: dragRef.current.ox + (e.clientX - dragRef.current.sx),
      y: dragRef.current.oy + (e.clientY - dragRef.current.sy),
    });
  };

  const handlePointerUp = () => {
    dragRef.current.active = false;
  };

  return (
    <dialog
      ref={dialogRef}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      aria-modal="true"
      aria-label={getPartLabel(part)}
      className="part-preview fixed inset-0 z-50 m-0 w-full max-w-none h-dvh max-h-none border-0 text-inherit items-center justify-center p-3 sm:p-6"
      style={{ background: 'rgba(10, 15, 28, 0.56)', backdropFilter: 'blur(8px)' }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="w-full max-w-[560px] rounded-[22px] overflow-hidden flex flex-col"
        style={{
          background: 'var(--md-sys-color-surface-container-lowest)',
          border: '1px solid var(--hig-glass-border)',
          boxShadow: 'var(--hig-shadow-lg)',
          maxHeight: '86dvh',
        }}
      >
        {/* Header */}
        <div
          className="px-4 py-3 border-b flex items-center justify-between gap-2"
          style={{ borderColor: 'var(--hig-separator)' }}
        >
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="text-[14px] font-semibold truncate">{getPartLabel(part)}</h3>
              <span
                className="font-mono-num text-[10.5px] font-medium px-2 py-0.5 rounded-full shrink-0"
                style={{
                  background: 'var(--md-sys-color-primary-container)',
                  color: 'var(--md-sys-color-on-primary-container)',
                }}
              >
                Z{part.zIndex}
              </span>
              {part.clipBy && (
                <span
                  className="text-[10.5px] font-medium px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    background: 'var(--md-sys-color-secondary-container)',
                    color: 'var(--md-sys-color-on-secondary-container)',
                  }}
                >
                  {t.maskBadge}
                </span>
              )}
            </div>
            <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono-num text-[var(--md-sys-color-on-surface-variant)]">
              <span className="truncate" title={part.id}>{part.id}</span>
              <span>·</span>
              <span>
                {part.bounds.w}×{part.bounds.h}px
              </span>
              <span>·</span>
              <span>
                {part.meshCols}×{part.meshRows}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label={t.guideDismiss}
            className="md3-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
            style={{
              background: 'var(--md-sys-color-surface-container-high)',
              color: 'var(--md-sys-color-on-surface-variant)',
            }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Interactive Zoom & Pan Stage */}
        <div
          ref={stageRef}
          className={`relative h-[320px] sm:h-[380px] overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing ${
            darkBackdrop ? '' : 'checker-backdrop'
          }`}
          style={
            darkBackdrop
              ? {
                  backgroundColor: '#111827',
                  backgroundImage:
                    'linear-gradient(45deg, #1b2436 25%, transparent 25%), linear-gradient(-45deg, #1b2436 25%, transparent 25%), linear-gradient(45deg, transparent 75%, #1b2436 75%), linear-gradient(-45deg, transparent 75%, #1b2436 75%)',
                  backgroundSize: '16px 16px',
                  backgroundPosition: '0 0, 0 8px, 8px -8px, -8px 0px',
                }
              : undefined
          }
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => {
            setZoom(1.15);
            setPan({ x: 0, y: 0 });
          }}
        >
          <img
            src={part.src}
            alt={getPartLabel(part)}
            draggable={false}
            className="max-w-[72%] max-h-[72%] object-contain select-none pointer-events-none"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
              transformOrigin: 'center center',
              transition: dragRef.current.active ? 'none' : 'transform 120ms ease-out',
            }}
          />

          {/* Prev / Next Floating Arrows */}
          {parts.length > 1 && (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goPrev();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={t.prevLayer}
                className="absolute left-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full hig-material flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                style={{ color: 'var(--md-sys-color-on-surface)' }}
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  goNext();
                }}
                onPointerDown={(e) => e.stopPropagation()}
                aria-label={t.nextLayer}
                className="absolute right-3 top-1/2 -translate-y-1/2 w-9 h-9 rounded-full hig-material flex items-center justify-center cursor-pointer transition-transform active:scale-95"
                style={{ color: 'var(--md-sys-color-on-surface)' }}
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </>
          )}

          {/* Layer Index Pill */}
          <div
            className="absolute bottom-2.5 left-3 px-2 py-0.5 rounded-full font-mono-num text-[10.5px] font-medium pointer-events-none"
            style={{
              background: 'rgba(15, 23, 42, 0.72)',
              color: '#e2e8f0',
            }}
          >
            {currentIdx + 1} / {parts.length}
          </div>
        </div>

        {/* Footer Controls: Zoom, Backdrop Toggle & PNG Download */}
        <div
          className="px-3.5 py-2.5 border-t flex items-center justify-between gap-2 flex-wrap"
          style={{ borderColor: 'var(--hig-separator)' }}
        >
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setZoom((z) => Math.max(0.5, +(z - 0.35).toFixed(2)))}
              aria-label={t.zoomOut}
              className="md3-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              style={{
                background: 'var(--md-sys-color-surface-container)',
                color: 'var(--md-sys-color-on-surface)',
              }}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>
            <span className="font-mono-num text-[11.5px] font-semibold w-12 text-center">
              {Math.round(zoom * 100)}%
            </span>
            <button
              type="button"
              onClick={() => setZoom((z) => Math.min(5, +(z + 0.35).toFixed(2)))}
              aria-label={t.zoomIn}
              className="md3-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer"
              style={{
                background: 'var(--md-sys-color-surface-container)',
                color: 'var(--md-sys-color-on-surface)',
              }}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setZoom(1.15);
                setPan({ x: 0, y: 0 });
              }}
              className="md3-interactive h-8 px-2.5 rounded-full text-[11.5px] font-medium flex items-center gap-1 cursor-pointer ml-0.5"
              style={{
                background: 'var(--md-sys-color-surface-container)',
                color: 'var(--md-sys-color-on-surface)',
              }}
            >
              <Maximize2 className="w-3 h-3" />
              <span>{t.fitView}</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              aria-pressed={darkBackdrop}
              onClick={() => setDarkBackdrop((d) => !d)}
              className="md3-interactive h-8 px-2.5 rounded-full text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
              style={{
                background: darkBackdrop
                  ? 'var(--md-sys-color-secondary-container)'
                  : 'var(--md-sys-color-surface-container)',
                color: darkBackdrop
                  ? 'var(--md-sys-color-on-secondary-container)'
                  : 'var(--md-sys-color-on-surface)',
              }}
              data-tooltip={t.previewBackdrop}
            >
              <Contrast className="w-3.5 h-3.5" />
              <span>{t.previewBackdrop}</span>
            </button>

            <a
              href={part.src}
              download={`${part.id}.png`}
              className="md3-interactive h-8 px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1"
              style={{
                background: 'var(--md-sys-color-primary-container)',
                color: 'var(--md-sys-color-on-primary-container)',
              }}
            >
              <Download className="w-3.5 h-3.5" />
              <span>{t.downloadPng}</span>
            </a>
          </div>
        </div>
      </div>
    </dialog>
  );
});
