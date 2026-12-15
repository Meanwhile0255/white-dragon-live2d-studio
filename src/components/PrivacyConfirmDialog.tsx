import React, { useEffect, useRef, useState } from 'react';
import { PromptDialog } from './PromptDialog';
import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../i18n/translations';

interface PrivacyConfirmDialogProps {
  open: boolean;
  onCancel: () => void;
  onConfirm: (dontShowAgain: boolean) => void;
}

export const PrivacyConfirmDialog: React.FC<PrivacyConfirmDialogProps> = ({ open, onCancel, onConfirm }) => {
  const { t } = useI18n();
  const [dontShowAgain, setDontShowAgain] = useState(false);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!open) return;
    setDontShowAgain(false);
    const raf = window.requestAnimationFrame(() => {
      cancelBtnRef.current?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [open]);

  if (!open) return null;

  return (
    <PromptDialog
      titleId="privacy-off-confirm-title"
      descriptionId="privacy-off-confirm-body"
      onClose={onCancel}
    >
      <div className="flex items-start gap-2.5">
        <ShieldAlert className="w-4 h-4 mt-0.5 shrink-0 text-[var(--md-sys-color-error)]" />
        <div className="min-w-0">
          <h2 id="privacy-off-confirm-title" className="text-[14px] font-semibold leading-tight">
            {t.privacyOffPromptTitle}
          </h2>
          <p
            id="privacy-off-confirm-body"
            className="mt-1 text-[12px] leading-snug text-[var(--md-sys-color-on-surface-variant)]"
          >
            {t.privacyOffPromptBody}
          </p>
        </div>
      </div>

      <label className="inline-flex items-center gap-2 pl-0.5 text-[11.5px] text-[var(--md-sys-color-on-surface-variant)] select-none cursor-pointer w-fit">
        <input
          type="checkbox"
          checked={dontShowAgain}
          onChange={(e) => setDontShowAgain(e.target.checked)}
          className="w-3.5 h-3.5 rounded cursor-pointer accent-[var(--md-sys-color-primary)]"
        />
        <span>{t.privacyOffPromptDontShow}</span>
      </label>

      <div className="flex items-center justify-end gap-2">
        <button
          ref={cancelBtnRef}
          type="button"
          onClick={onCancel}
          className="md3-interactive h-8 px-3 rounded-full text-[12px] font-medium cursor-pointer"
          style={{
            background: 'var(--md-sys-color-surface-container-high)',
            color: 'var(--md-sys-color-on-surface)',
          }}
        >
          {t.privacyOffPromptCancel}
        </button>
        <button
          type="button"
          onClick={() => onConfirm(dontShowAgain)}
          className="md3-interactive h-8 px-3 rounded-full text-[12px] font-medium cursor-pointer"
          style={{
            background: 'var(--md-sys-color-error-container)',
            color: 'var(--md-sys-color-on-error-container)',
          }}
        >
          {t.privacyOffPromptConfirm}
        </button>
      </div>
    </PromptDialog>
  );
};
