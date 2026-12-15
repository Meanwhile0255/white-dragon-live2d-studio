import { RoutekSponsor } from './BrandLinkWithGuide';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { PromptDialog } from './PromptDialog';
import { copyTextToClipboard, selectCopyField } from '../utils/clipboard';
import { Check, Copy } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { CUBISM_EXPORT_COPY } from '../export/cubismPrompt';

export interface CubismExportSummary {
  prompt: string;
  layerCount: number;
  expressionCount: number;
}

interface CubismExportDialogProps {
  result: CubismExportSummary | null;
  onClose: () => void;
}

/** Shown after the package downloads: the message to paste into the user's own AI, which then follows the package's AGENTS.md. */
export const CubismExportDialog: React.FC<CubismExportDialogProps> = ({ result, onClose }) => {
  const { locale, t } = useI18n();
  const copy = CUBISM_EXPORT_COPY[locale];
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!result) return;
    setCopied(false);
    setManual(false);
  }, [result]);

  const handleCopy = useCallback(async () => {
    if (!result) return;
    const ok = await copyTextToClipboard(result.prompt, textRef.current);
    setCopied(ok);
    setManual(!ok);
  }, [result]);

  if (!result) return null;
  return (
    <PromptDialog titleId="cubism-export-title" wide onClose={onClose}>
      <div className="min-w-0">
        <h2 id="cubism-export-title" className="text-[14px] font-semibold leading-tight">
          {copy.dialogTitle}
        </h2>
        <p className="mt-1 text-[12px] leading-snug text-[var(--md-sys-color-on-surface-variant)]">
          {copy.dialogBody(result.layerCount, result.expressionCount)}
        </p>
      </div>
      {manual && (
        <p role="status" className="text-sm">
          {t.manualCopyText}
        </p>
      )}
      <textarea
        onClick={selectCopyField}
        ref={textRef}
        readOnly
        value={result.prompt}
        aria-label={copy.copy}
        className="w-full min-h-[96px] h-[132px] rounded-[14px] p-3 text-base lg:text-[13px] leading-relaxed resize-none"
        style={{
          background: 'var(--md-sys-color-surface-container-high)',
          color: 'var(--md-sys-color-on-surface)',
        }}
      />
      {copied && <RoutekSponsor placement="prompt" />}
      <div className="flex items-center justify-end gap-2">
        <button
          type="button"
          onClick={onClose}
          className="md3-interactive min-h-11 px-3 rounded-full text-[12px] font-medium cursor-pointer"
          style={{
            background: 'var(--md-sys-color-surface-container-high)',
            color: 'var(--md-sys-color-on-surface)',
          }}
        >
          {copy.close}
        </button>
        <button
          type="button"
          onClick={handleCopy}
          className="md3-interactive min-h-11 px-3 rounded-full text-[12px] font-medium cursor-pointer flex items-center gap-1.5"
          style={{
            background: 'var(--md-sys-color-primary)',
            color: 'var(--md-sys-color-on-primary)',
          }}
        >
          {copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
          <span>{copied ? copy.copied : copy.copy}</span>
        </button>
      </div>
    </PromptDialog>
  );
};
