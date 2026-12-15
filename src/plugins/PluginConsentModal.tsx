import React, { useEffect, useRef, useState } from 'react';
import { PromptDialog } from '../components/PromptDialog';
import { ExternalLink, ShieldAlert, X } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { resolveLocalizedText, type LoadedSandboxPlugin } from '../packages/packageProtocol';
import { EXTENSION_HUB_COPY } from '../packages/packageI18n';

interface PluginConsentModalProps {
  plugin: LoadedSandboxPlugin | null;
  onApprove: (plugin: LoadedSandboxPlugin, signal: AbortSignal) => Promise<void>;
  onCancel: () => void;
}

export const PluginConsentModal: React.FC<PluginConsentModalProps> = ({ plugin, onApprove, onCancel }) => {
  const { locale, t } = useI18n();
  const request = useRef<AbortController | null>(null);
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    setFailed(false);
    setLoading(false);
    return () => {
      request.current?.abort();
      request.current = null;
    };
  }, [plugin]);
  const approve = async () => {
    if (!plugin || request.current) return;
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setFailed(false);
    const timeout = window.setTimeout(() => controller.abort(), 20000);
    try {
      await onApprove(plugin, controller.signal);
    } catch {
      if (request.current === controller) setFailed(true);
    } finally {
      window.clearTimeout(timeout);
      if (request.current === controller) {
        request.current = null;
        setLoading(false);
      }
    }
  };
  const cancel = () => {
    request.current?.abort();
    request.current = null;
    onCancel();
  };
  if (!plugin) return null;
  const copy = EXTENSION_HUB_COPY[locale];
  const displayName = resolveLocalizedText(plugin.name, plugin.names, locale);

  return (
    <PromptDialog titleId="plugin-approval-title" descriptionId="plugin-approval-warning" onClose={cancel}>
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <div
            className="w-9 h-9 rounded-full flex items-center justify-center shrink-0"
            style={{
              background: 'var(--md-sys-color-primary-container)',
              color: 'var(--md-sys-color-on-primary-container)',
            }}
          >
            <ShieldAlert className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h3 id="plugin-approval-title" className="text-[14.5px] font-semibold">
              {copy.consentTitle}
            </h3>
            <p
              className="text-[12px] [overflow-wrap:anywhere]"
              style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
            >
              {displayName} · {plugin.repoSpec}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={cancel}
          aria-label={copy.close}
          className="w-11 h-11 shrink-0 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
        >
          <X className="w-4 h-4" />
        </button>
      </div>

      <p
        id="plugin-approval-warning"
        className="text-[12px] leading-relaxed rounded-[12px] px-3 py-2.5"
        style={{
          background: 'var(--md-sys-color-surface-container-high)',
          color: 'var(--md-sys-color-on-surface-variant)',
        }}
      >
        {copy.consentWarning}
      </p>

      <div className="flex flex-col gap-1.5">
        <div className="text-[12px] font-semibold">
          {plugin.permissions.length > 0 ? copy.consentPermissions : copy.consentNoPermissions}
        </div>
        {plugin.permissions.length > 0 && (
          <ul className="flex flex-col gap-1 text-[11.5px] pl-1">
            {plugin.permissions.map((perm) => (
              <li
                key={perm}
                className="flex items-start gap-2"
                style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
              >
                <span
                  className="font-mono text-[10px] px-1.5 py-0.5 rounded-md shrink-0 mt-0.5"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-primary)',
                  }}
                >
                  {perm}
                </span>
                <span>{copy.permissions[perm]}</span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <a
        href={plugin.sourceUrl}
        target="_blank"
        rel="noopener noreferrer"
        className="inline-flex items-center gap-1.5 text-[11.5px] font-medium hover:underline w-fit max-w-full [overflow-wrap:anywhere]"
        style={{ color: 'var(--md-sys-color-primary)' }}
      >
        <span>
          {copy.viewSource}: {plugin.entryPath}
        </span>
        <ExternalLink className="w-3.5 h-3.5" />
      </a>

      {failed && (
        <p role="alert" className="text-[13px] text-[var(--md-sys-color-error)]">
          {t.repoFailed}
        </p>
      )}
      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <button
          type="button"
          onClick={cancel}
          className="md3-interactive min-h-11 px-4 py-1 rounded-full text-[12px] font-medium cursor-pointer"
          style={{
            background: 'var(--md-sys-color-surface-container)',
            color: 'var(--md-sys-color-on-surface)',
          }}
        >
          {copy.consentCancel}
        </button>
        <button
          type="button"
          onClick={approve}
          disabled={loading}
          className="md3-interactive min-h-11 px-4 py-1 rounded-full text-[12px] font-semibold cursor-pointer"
          style={{
            background: 'var(--md-sys-color-primary)',
            color: 'var(--md-sys-color-on-primary)',
          }}
        >
          {loading ? copy.repoLoading : copy.consentConfirm}
        </button>
      </div>
    </PromptDialog>
  );
};
