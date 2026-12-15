import { selectCopyField } from '../utils/clipboard';
import React from 'react';
import { PromptDialog } from './PromptDialog';
import { useI18n, type Locale } from '../i18n/translations';
import {
  APPLICATION_URL,
  CAPSULE_TERMS,
  getPrompt,
  SLOT_COPY,
  WORKSHOP_DIALOG,
  WORKSHOP_URL,
} from '../workshop/antigravityPrompt';
import { RoutekSponsor, DISCORD_URL, DiscordLogoIcon, QQ_GROUP_URL, QQLogoIcon } from './BrandLinkWithGuide';

const HELP_CTA: Record<Locale, string> = {
  'zh-CN': '进 QQ 群交流 / 求助',
  'zh-TW': '進 QQ 群交流 / 求助',
  en: 'Join Discord for help',
  ja: 'Discord で相談する',
  ko: 'Discord에서 질문하기',
};

interface AntigravityCopiedDialogProps {
  open: boolean;
  manual: boolean;
  onClose: () => void;
  variant?: 'capsule' | 'workshop';
}

export const AntigravityCopiedDialog: React.FC<AntigravityCopiedDialogProps> = ({
  open,
  manual,
  onClose,
  variant = 'capsule',
}) => {
  const { locale, t } = useI18n();
  const copy = variant === 'workshop' ? WORKSHOP_DIALOG[locale] : SLOT_COPY[locale];
  const isChinese = locale === 'zh-CN' || locale === 'zh-TW';
  if (!open) return null;

  return (
    <PromptDialog titleId="antigravity-copied-title" onClose={onClose} celebrate={!manual}>
      <div className="min-w-0">
        <h2
          id="antigravity-copied-title"
          className={manual
            ? 'text-[14px] font-semibold leading-tight'
            : 'mb-2 flex items-center gap-2 text-[22px] font-extrabold leading-tight text-balance'}
        >
          {!manual && (
            <svg
              aria-hidden="true"
              viewBox="0 0 24 24"
              className="prompt-success-mark size-7 shrink-0 rounded-full bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]"
            >
              <path d="M6 12.5 10 16.5 18 8" pathLength="1" fill="none" stroke="currentColor"
                strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          )}
          {manual ? t.manualPrompt : copy.dialogTitle}
        </h2>
        {manual && (
          <label className="mt-2 block text-sm">
            {t.manualCopyText}
            <textarea
              readOnly
              aria-label={t.manualPrompt}
              value={getPrompt(locale, variant)}
              onClick={selectCopyField}
              onFocus={selectCopyField}
              className="mt-2 w-full h-32 rounded-xl p-3 text-base lg:text-sm bg-[var(--md-sys-color-surface-container-high)]"
            />
          </label>
        )}
        <p className="mt-1 text-[12px] leading-snug text-[var(--md-sys-color-on-surface-variant)]">
          {copy.dialogBody}
        </p>
        <a
          href="https://github.com/Misakago/langcore-live2d-studio/tree/main/scripts/nb3-batch-split"
          className="flex min-h-11 items-center font-semibold text-[13px] text-[var(--md-sys-color-primary)] underline underline-offset-4"
          target="_blank"
          rel="noopener noreferrer"
        >
          Nano Banana 3 ·{' '}
          {
            {
              'zh-CN': '拆件教程',
              'zh-TW': '拆件教學',
              en: 'Layer guide',
              ja: 'パーツ分割ガイド',
              ko: '레이어 분리 가이드',
            }[locale]
          }{' '}
          ↗
        </a>
        <a
          className="flex min-h-11 items-center font-semibold text-[13px] text-[var(--md-sys-color-primary)] underline underline-offset-4"
          href={variant === 'capsule' ? APPLICATION_URL : WORKSHOP_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          {variant === 'capsule' ? t.openCapsuleForm : t.openWorkshopPost} ↗
        </a>
        {variant === 'capsule' && (
          <p className="mt-2 text-[12px] font-medium leading-normal">{CAPSULE_TERMS[locale]}</p>
        )}
      </div>
      {!manual && <RoutekSponsor placement="prompt" />}
      <div className="flex items-center justify-between gap-2">
        <a
          href={isChinese ? QQ_GROUP_URL : DISCORD_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="md3-interactive inline-flex items-center gap-1.5 min-h-11 px-3 rounded-full text-[11.5px] font-medium"
          style={{
            background: 'var(--md-sys-color-surface-container-high)',
            color: 'var(--md-sys-color-on-surface)',
          }}
        >
          {isChinese ? (
            <QQLogoIcon className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <DiscordLogoIcon className="w-3.5 h-3.5 shrink-0" />
          )}
          <span>{HELP_CTA[locale]}</span>
        </a>
        <button
          type="button"
          onClick={onClose}
          className="md3-interactive min-h-11 px-3.5 rounded-full text-[12px] font-medium cursor-pointer shrink-0"
          style={{
            background: 'var(--md-sys-color-primary)',
            color: 'var(--md-sys-color-on-primary)',
          }}
        >
          {copy.dialogOk}
        </button>
      </div>
    </PromptDialog>
  );
};
