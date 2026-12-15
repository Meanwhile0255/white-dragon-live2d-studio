import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useI18n } from '../i18n/translations';

export const TOUR_DONE_KEY = 'live2d-studio-tour-done';

// An invitation never blocks the first interaction or opens over a task in progress.
export function TourInvite({ onStart }: { onStart: () => void }) {
  const { t } = useI18n();
  const root = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(() => {
    try { return localStorage.getItem(TOUR_DONE_KEY) !== '1'; } catch { return true; }
  });
  const dismiss = () => {
    setVisible(false);
    try { localStorage.setItem(TOUR_DONE_KEY, '1'); } catch { /* private browsing */ }
  };
  useEffect(() => {
    if (!visible) return;
    const outside = (event: Event) => {
      if (!root.current?.contains(event.target as Node)) dismiss();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('keydown', outside, true);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('keydown', outside, true);
    };
  }, [visible]);
  if (!visible) return null;
  return (
    <div ref={root} className="tour-invite hig-material-elevated">
      <button type="button" onClick={() => { dismiss(); onStart(); }}
        aria-haspopup="dialog" aria-label={t.tourReplay} className="md3-interactive">
        <CircleHelp size={18} /><span>{t.tourReplay}</span>
      </button>
      <button type="button" onClick={dismiss} aria-label={t.guideDismiss} className="md3-interactive">
        <X size={15} />
      </button>
    </div>
  );
}

interface StudioTourProps {
  open: boolean;
  isMobile: boolean;
  onClose: (markDone: boolean) => void;
}

export const StudioTour: React.FC<StudioTourProps> = ({ open, isMobile, onClose }) => {
  const { t } = useI18n();
  const steps = useMemo(() => [
    { id: 'header', title: t.tourHeaderTitle, body: t.tourHeaderBody },
    { id: 'quick-actions', title: t.tourQuickTitle, body: t.tourQuickBody },
    ...(!isMobile ? [{ id: 'dock', title: t.tourDockTitle, body: t.tourDockBody }] : []),
    { id: 'stage', title: t.tourStageTitle, body: isMobile ? t.tourTouchBody : t.tourStageBody },
    ...(!isMobile ? [{ id: 'inspector', title: t.tourInspectorTitle, body: t.tourInspectorBody }] : []),
    { id: 'hud', title: t.tourHudTitle, body: isMobile ? t.tourMobileHudBody : t.tourHudBody },
    ...(isMobile ? [{ id: 'tabs', title: t.tourTabsTitle, body: t.tourTabsBody }] : []),
    { id: 'workshop', title: t.tourWorkshopTitle, body: t.tourWorkshopBody },
  ], [isMobile, t]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [index, setIndex] = useState(0);
  const [hole, setHole] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  useLayoutEffect(() => {
    const el = dialog.current;
    if (!open || !el) return;
    setIndex(0);
    el.showModal();
    return () => el.close();
  }, [open]);

  const current = Math.min(index, steps.length - 1);
  const step = steps[current];

  useLayoutEffect(() => {
    if (!open || !step) return;
    const measure = () => {
      if (step.id === 'stage') {
        const padL = isMobile ? 16 : 288;
        const padR = isMobile ? 16 : 328;
        const padT = 88;
        const padB = isMobile ? 148 : 88;
        setHole({
          x: padL,
          y: padT,
          w: Math.max(120, window.innerWidth - padL - padR),
          h: Math.max(120, window.innerHeight - padT - padB),
        });
        return;
      }
      const el = document.querySelector(`[data-tour="${step.id}"]`);
      if (!el) {
        setHole(null);
        return;
      }
      const r = el.getBoundingClientRect();
      setHole({
        x: Math.max(8, r.left - 8),
        y: Math.max(8, r.top - 8),
        w: Math.min(window.innerWidth - 16, r.width + 16),
        h: Math.min(window.innerHeight - 16, r.height + 16),
      });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, [open, step, isMobile]);

  if (!open || !step) return null;

  const last = current >= steps.length - 1;
  const cardTop =
    step.id === 'stage' && hole
      ? Math.max(12, hole.y + hole.h / 2 - 72)
      : hole && hole.y + hole.h + 168 < window.innerHeight
        ? hole.y + hole.h + 12
        : hole && hole.y > 180
          ? Math.max(12, hole.y - 156)
          : Math.max(12, window.innerHeight / 2 - 70);
  const cardLeft = Math.min(
    Math.max(12, (hole ? hole.x : 12)),
    Math.max(12, window.innerWidth - 332),
  );

  return (
    <dialog ref={dialog} className="studio-tour" aria-labelledby="studio-tour-title" aria-describedby="studio-tour-body"
      onCancel={() => onClose(true)} onKeyDown={(e) => e.stopPropagation()}>
      <div
        className="absolute inset-0"
        style={{
          background: hole
            ? undefined
            : 'rgba(10, 15, 28, 0.48)',
        }}
        onClick={() => onClose(true)}
      />
      {hole && (
        <div
          className="absolute rounded-[18px] pointer-events-none"
          style={{
            left: hole.x,
            top: hole.y,
            width: hole.w,
            height: hole.h,
            boxShadow: '0 0 0 9999px rgba(10, 15, 28, 0.48)',
            border: '1.5px solid var(--md-sys-color-primary)',
          }}
        />
      )}
      <div
        className="absolute w-[min(320px,calc(100vw-24px))] rounded-[18px] hig-material-elevated p-3.5 flex flex-col gap-3 palette-enter"
        style={{
          background: 'var(--md-sys-color-surface-container-lowest)',
          left: cardLeft,
          top: Math.max(12, Math.min(cardTop, window.innerHeight - 222)),
          maxHeight: 'calc(100dvh - 24px)',
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div aria-live="polite" aria-atomic="true">
          <p className="text-[10.5px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
            {current + 1} / {steps.length}
          </p>
          <h2 id="studio-tour-title" className="text-[14px] font-semibold mt-0.5">
            {step.title}
          </h2>
          <p id="studio-tour-body" className="mt-1 text-[13px] leading-snug text-[var(--md-sys-color-on-surface-variant)]">
            {step.body}
          </p>
        </div>
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={() => onClose(true)}
            className="md3-interactive min-h-11 px-3 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container-high)',
              color: 'var(--md-sys-color-on-surface)',
            }}
          >
            {t.tourSkip}
          </button>
          {index > 0 && (
            <button type="button" onClick={() => setIndex(current - 1)}
              className="md3-interactive ml-auto min-h-11 px-2 rounded-full text-xs font-medium cursor-pointer">
              {t.tourPrevious}
            </button>
          )}
          <button
            type="button"
            onClick={() => {
              if (last) onClose(true);
              else setIndex((i) => i + 1);
            }}
            className="md3-interactive min-h-11 px-3 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-primary)',
              color: 'var(--md-sys-color-on-primary)',
            }}
          >
            {last ? t.tourDone : t.tourNext}
          </button>
        </div>
      </div>
    </dialog>
  );
};
