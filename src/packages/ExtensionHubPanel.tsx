import React, { useCallback, useRef, useState } from 'react';
import {
  AlertTriangle,
  ExternalLink,
  FolderGit2,
  Loader2,
  Palette,
  Play,
  Plus,
  Puzzle,
  Ribbon,
  ShieldCheck,
  Sparkles,
  Square,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { StudioSlider } from '../components/StudioSlider';
import type { CharacterId, CharacterPack } from '../characters/types';
import { resolvePackCopy } from '../characters/registry';
import {
  ACCESSORY_ANCHORS,
  ACCESSORY_LIMITS,
  PLACEMENT_RANGE,
  type AccessoryAnchor,
} from '../accessories/accessoryProtocol';
import { ACCESSORY_COPY } from '../accessories/accessoryI18n';
import {
  probeAccessoryImageWithFallback,
  probeImageDimensions,
  resolveRepoAccessoryName,
  type RepoAccessoryItem,
} from '../accessories/githubAccessoryRepo';
import {
  DEFAULT_PLACEMENT,
  MAX_WORN_ACCESSORIES,
  wearAccessory,
  type WornAccessory,
} from '../accessories/userAccessories';
import {
  PACKAGE_TEMPLATE_REPO_SPEC,
  PACKAGE_TEMPLATE_REPO_URL,
  resolveLocalizedText,
  type DeclarativeExpressionPreset,
  type DeclarativeMotionPreset,
  type DeclarativeStageTheme,
  type LoadedGitHubPackage,
  type LoadedSandboxPlugin,
} from './packageProtocol';
import { EXTENSION_HUB_COPY } from './packageI18n';

export interface ExtensionHubPanelProps {
  open: boolean;
  isMobile: boolean;
  onClose: () => void;
  packages: readonly LoadedGitHubPackage[];
  loadingRepo: boolean;
  repoError: { spec: string; detail?: string } | null;
  onLoadRepo: (spec: string) => Promise<void>;
  onUnloadRepo: (repoSpec: string) => void;
  activeCharacterId: CharacterId;
  onSelectCharacter: (id: CharacterId) => void;
  onAddCharacterToStage: (id: CharacterId) => void;
  worn: readonly WornAccessory[];
  onChangeWorn: (updater: (prev: WornAccessory[]) => WornAccessory[]) => void;
  activeMotionKey: string | null;
  onPlayMotion: (motion: DeclarativeMotionPreset) => void;
  onStopMotion: () => void;
  onTriggerDeclarativeExpression: (expr: DeclarativeExpressionPreset) => void;
  activeThemeKey: string | null;
  onApplyStageTheme: (theme: DeclarativeStageTheme | null) => void;
  runningSandboxKeys: ReadonlySet<string>;
  onRequestRunSandbox: (plugin: LoadedSandboxPlugin) => void;
  onStopSandbox: (pluginKey: string) => void;
  onNotify?: (msg: string) => void;
}

type HubTab = 'repo' | 'wearing' | 'installed';

export const ExtensionHubPanel: React.FC<ExtensionHubPanelProps> = React.memo(
  ({
    open,
    isMobile,
    onClose,
    packages,
    loadingRepo,
    repoError,
    onLoadRepo,
    onUnloadRepo,
    activeCharacterId,
    onSelectCharacter,
    onAddCharacterToStage,
    worn,
    onChangeWorn,
    activeMotionKey,
    onPlayMotion,
    onStopMotion,
    onTriggerDeclarativeExpression,
    activeThemeKey,
    onApplyStageTheme,
    runningSandboxKeys,
    onRequestRunSandbox,
    onStopSandbox,
    onNotify,
  }) => {
    const { locale, t } = useI18n();
    const copy = EXTENSION_HUB_COPY[locale];
    const accCopy = ACCESSORY_COPY[locale];

    const [tab, setTab] = useState<HubTab>('repo');
    const [repoInput, setRepoInput] = useState(
      packages[0]?.repo.spec || PACKAGE_TEMPLATE_REPO_SPEC
    );
    const [selectedPkgSpec, setSelectedPkgSpec] = useState<string | null>(null);
    const [localAnchor, setLocalAnchor] = useState<AccessoryAnchor>('head');
    const [wearingKey, setWearingKey] = useState<string | null>(null);
    const localInputRef = useRef<HTMLInputElement | null>(null);

    const activePkg =
      packages.find((p) => p.repo.spec === selectedPkgSpec) ?? packages[packages.length - 1] ?? null;

    const handleSubmitRepo = useCallback(
      async (spec: string) => {
        const trimmed = spec.trim();
        if (!trimmed) return;
        setRepoInput(trimmed);
        await onLoadRepo(trimmed);
        setSelectedPkgSpec(null);
      },
      [onLoadRepo]
    );

    const isWearing = useCallback((key: string) => worn.some((w) => w.key === key), [worn]);

    const handleToggleWear = useCallback(
      async (item: RepoAccessoryItem) => {
        if (worn.some((w) => w.key === item.key)) {
          onChangeWorn((prev) => prev.filter((w) => w.key !== item.key));
          return;
        }
        setWearingKey(item.key);
        try {
          const { src: resolvedSrc, width, height } = await probeAccessoryImageWithFallback(item.src);
          const next = wearAccessory(worn, {
            key: item.key,
            libraryId: null,
            name: resolveRepoAccessoryName(item, locale),
            src: resolvedSrc,
            width: Math.min(width, ACCESSORY_LIMITS.maxDimension),
            height: Math.min(height, ACCESSORY_LIMITS.maxDimension),
            anchor: item.anchor,
            placement: { ...item.placement },
          });
          if (!next) {
            onNotify?.(accCopy.limitReached.replace('{max}', String(MAX_WORN_ACCESSORIES)));
          } else {
            onChangeWorn(() => next);
          }
        } catch {
          onNotify?.(accCopy.repoLoadFailed.replace('{msg}', item.src));
        } finally {
          setWearingKey(null);
        }
      },
      [worn, onChangeWorn, locale, onNotify, accCopy.limitReached, accCopy.repoLoadFailed]
    );

    const updateWornItem = useCallback(
      (key: string, patch: Partial<WornAccessory>) => {
        onChangeWorn((prev) => prev.map((w) => (w.key === key ? { ...w, ...patch } : w)));
      },
      [onChangeWorn]
    );

    const handlePickLocalPng = useCallback(
      async (e: React.ChangeEvent<HTMLInputElement>) => {
        const file = e.target.files?.[0];
        e.target.value = '';
        if (!file) return;
        if (file.type !== 'image/png' && !file.name.toLowerCase().endsWith('.png')) {
          onNotify?.(accCopy.localInvalid);
          return;
        }
        const url = URL.createObjectURL(file);
        try {
          const dims = await probeImageDimensions(url);
          if (
            dims.width < ACCESSORY_LIMITS.minDimension ||
            dims.height < ACCESSORY_LIMITS.minDimension
          ) {
            URL.revokeObjectURL(url);
            onNotify?.(accCopy.localInvalid);
            return;
          }
          const key = `local-${Date.now().toString(36)}`;
          const next = wearAccessory(worn, {
            key,
            libraryId: null,
            name: file.name.replace(/\.png$/i, '').slice(0, 24) || 'PNG',
            src: url,
            width: Math.min(dims.width, ACCESSORY_LIMITS.maxDimension),
            height: Math.min(dims.height, ACCESSORY_LIMITS.maxDimension),
            anchor: localAnchor,
            placement: { ...DEFAULT_PLACEMENT[localAnchor] },
          });
          if (!next) {
            URL.revokeObjectURL(url);
            onNotify?.(accCopy.limitReached.replace('{max}', String(MAX_WORN_ACCESSORIES)));
          } else {
            onChangeWorn(() => next);
            setTab('wearing');
          }
        } catch {
          URL.revokeObjectURL(url);
          onNotify?.(accCopy.localInvalid);
        }
      },
      [worn, localAnchor, onChangeWorn, onNotify, accCopy.localInvalid, accCopy.limitReached]
    );

    if (!open) return null;

    const shareSpecs = packages.map((p) => p.repo.spec).join(',');

    return (
      <section
        data-extension-hub=""
        aria-label={copy.title}
        className={`pointer-events-auto fixed z-50 rounded-[20px] p-3.5 flex flex-col gap-3 ${
          isMobile
            ? 'left-2.5 right-2.5 bottom-[calc(max(10px,env(safe-area-inset-bottom))+68px)] max-h-[min(calc(100dvh-150px-env(safe-area-inset-bottom)-env(safe-area-inset-top)),580px)]'
            : 'top-[68px] right-4 w-[392px] max-h-[calc(100vh-96px)]'
        }`}
        style={{
          background: 'var(--md-sys-color-surface-container-lowest)',
          border: '1px solid var(--md-sys-color-outline-variant)',
          boxShadow: 'var(--hig-shadow-lg)',
        }}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <Puzzle className="w-4 h-4 shrink-0" style={{ color: 'var(--md-sys-color-primary)' }} />
            <h2 className="text-[13.5px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
              {copy.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={copy.close}
            className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer shrink-0 hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Tabs */}
        <div
          className="grid grid-cols-3 gap-1 p-1 rounded-full shrink-0"
          style={{ background: 'var(--md-sys-color-surface-container)' }}
        >
          {(
            [
              ['repo', copy.tabRepo],
              ['wearing', `${copy.tabWearing} (${worn.length})`],
              ['installed', `${copy.tabInstalled} (${packages.length})`],
            ] as const
          ).map(([id, label]) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                aria-pressed={active}
                onClick={() => setTab(id)}
                className="h-7 rounded-full text-[11.5px] font-medium transition-colors cursor-pointer truncate px-2"
                style={
                  active
                    ? {
                        background: 'var(--md-sys-color-primary)',
                        color: 'var(--md-sys-color-on-primary)',
                      }
                    : { color: 'var(--md-sys-color-on-surface-variant)' }
                }
              >
                {label}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div key={tab} className="overflow-y-auto overscroll-contain min-h-0 flex-1 flex flex-col gap-3 pr-0.5">
          {tab === 'repo' && (
            <>
              <details className="rounded-[12px] px-2.5 py-2 text-xs leading-relaxed shrink-0 bg-[var(--md-sys-color-surface-container-high)] text-[var(--md-sys-color-on-surface-variant)]">
                <summary className="cursor-pointer font-semibold">
                  <AlertTriangle className="inline-block w-3.5 h-3.5 mr-1 text-[var(--md-sys-color-primary)]" />
                  {copy.disclaimerTitle}
                </summary>
                <p className="mt-1">{copy.disclaimerBody}</p>
              </details>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void handleSubmitRepo(repoInput);
                }}
                className="flex items-center gap-1.5"
              >
                <input
                  type="text"
                  aria-label={copy.repoPlaceholder}
                  autoCapitalize="none"
                  spellCheck={false}
                  value={repoInput}
                  onChange={(e) => setRepoInput(e.target.value)}
                  placeholder={copy.repoPlaceholder}
                  className="flex-1 min-w-0 h-11 px-3 rounded-full text-base lg:text-[13px] focus-visible:outline-2"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-on-surface)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                />
                <button
                  type="submit"
                  disabled={loadingRepo || !repoInput.trim()}
                  className="md3-interactive h-11 px-3.5 rounded-full text-[12px] font-medium cursor-pointer shrink-0 disabled:opacity-50"
                  style={{
                    background: 'var(--md-sys-color-primary)',
                    color: 'var(--md-sys-color-on-primary)',
                  }}
                >
                  {loadingRepo ? copy.repoLoading : copy.repoLoad}
                </button>
              </form>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <button
                  type="button"
                  onClick={() => void handleSubmitRepo(PACKAGE_TEMPLATE_REPO_SPEC)}
                  className="inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline cursor-pointer"
                  style={{ color: 'var(--md-sys-color-primary)' }}
                >
                  <FolderGit2 className="w-3.5 h-3.5" />
                  <span>{copy.repoLoadTemplate}</span>
                </button>
                <a
                  href={PACKAGE_TEMPLATE_REPO_URL}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 hover:underline"
                  style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
                >
                  <span>{copy.repoUseTemplate}</span>
                  <ExternalLink className="w-3 h-3" />
                </a>
              </div>

              {repoError && repoError.spec === repoInput.trim() && (
                <div role="alert"
                  className="rounded-[12px] px-3 py-2 text-[11.5px]"
                  style={{
                    background: 'var(--md-sys-color-error-container)',
                    color: 'var(--md-sys-color-on-error-container)',
                  }}
                >
                  {repoError.detail ? t.repoFailed : t.repoInvalid}
                  {repoError.detail && (
                    <details className="mt-1 [overflow-wrap:anywhere]">
                      <summary className="cursor-pointer py-1">{t.errorDetails}</summary>
                      {repoError.detail}
                    </details>
                  )}
                </div>
              )}

              {loadingRepo && (
                <div className="flex items-center justify-center gap-2 py-6 text-[12px]" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>{copy.repoLoading}</span>
                </div>
              )}

              {!loadingRepo && activePkg && (
                <div className="flex flex-col gap-3">
                  {/* Repo header bar */}
                  <div className="flex items-center justify-between gap-2 text-[11px] px-0.5">
                    <a
                      href={activePkg.repo.repoUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold hover:underline truncate"
                      style={{ color: 'var(--md-sys-color-on-surface)' }}
                    >
                      {activePkg.repo.spec}
                    </a>
                    {activePkg.license && (
                      <span className="shrink-0" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                        {activePkg.license}
                      </span>
                    )}
                  </div>

                  {/* 1. Remote Full Live2D Characters */}
                  {activePkg.characters.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                        <UserRound className="w-3.5 h-3.5" style={{ color: 'var(--md-sys-color-primary)' }} />
                        <span>{copy.sectionCharacters}</span>
                      </div>
                      {activePkg.characters.map((charPack: CharacterPack) => {
                        const cCopy = resolvePackCopy(charPack, locale);
                        const isActive = activeCharacterId === charPack.id;
                        return (
                          <div
                            key={charPack.id}
                            className="rounded-[14px] p-2.5 flex items-center justify-between gap-2.5"
                            style={{
                              background: 'var(--md-sys-color-surface-container)',
                              border: isActive
                                ? '1.5px solid var(--md-sys-color-primary)'
                                : '1px solid var(--md-sys-color-outline-variant)',
                            }}
                          >
                            <div className="flex items-center gap-2.5 min-w-0">
                              {charPack.avatar.candidates[0] && (
                                <img
                                  src={charPack.avatar.candidates[0]}
                                  alt={cCopy.name}
                                  className="w-10 h-10 rounded-[10px] object-contain shrink-0 bg-white/80 dark:bg-black/20 p-0.5"
                                />
                              )}
                              <div className="min-w-0">
                                <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                                  {cCopy.name}
                                </div>
                                <div className="text-[10.5px] truncate" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                                  {cCopy.tagline}
                                </div>
                              </div>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => onSelectCharacter(charPack.id)}
                                className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium cursor-pointer"
                                style={
                                  isActive
                                    ? {
                                        background: 'var(--md-sys-color-primary-container)',
                                        color: 'var(--md-sys-color-on-primary-container)',
                                      }
                                    : {
                                        background: 'var(--md-sys-color-primary)',
                                        color: 'var(--md-sys-color-on-primary)',
                                      }
                                }
                              >
                                {isActive ? copy.activeCharacter : copy.useCharacter}
                              </button>
                              <button
                                type="button"
                                onClick={() => onAddCharacterToStage(charPack.id)}
                                aria-label={copy.addToStage}
                                data-tooltip={copy.addToStage}
                                className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer"
                                style={{
                                  background: 'var(--md-sys-color-surface-container-high)',
                                  color: 'var(--md-sys-color-on-surface)',
                                }}
                              >
                                <Plus className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* 2. Accessories */}
                  {activePkg.accessories.length > 0 && (
                    <div className="flex flex-col gap-1.5">
                      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                        <Ribbon className="w-3.5 h-3.5" style={{ color: 'var(--md-sys-color-primary)' }} />
                        <span>{copy.sectionAccessories}</span>
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        {activePkg.accessories.map((item) => {
                          const active = isWearing(item.key);
                          const busy = wearingKey === item.key;
                          const displayName = resolveRepoAccessoryName(item, locale);
                          return (
                            <div
                              key={item.key}
                              className="rounded-[14px] p-2 flex flex-col gap-1.5"
                              style={{
                                background: 'var(--md-sys-color-surface-container)',
                                border: active
                                  ? '1.5px solid var(--md-sys-color-primary)'
                                  : '1px solid var(--md-sys-color-outline-variant)',
                              }}
                            >
                              <div
                                className="aspect-square rounded-[10px] flex items-center justify-center overflow-hidden p-2"
                                style={{ background: 'var(--md-sys-color-surface-container-lowest)' }}
                              >
                                <img src={item.src} alt={displayName} className="max-w-full max-h-full object-contain" loading="lazy" />
                              </div>
                              <div className="text-[11.5px] font-medium truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                                {displayName}
                              </div>
                              <button
                                type="button"
                                disabled={busy}
                                onClick={() => void handleToggleWear(item)}
                                className="md3-interactive h-7 rounded-full text-[11px] font-medium cursor-pointer disabled:opacity-50"
                                style={
                                  active
                                    ? {
                                        background: 'var(--md-sys-color-surface-container-high)',
                                        color: 'var(--md-sys-color-on-surface)',
                                      }
                                    : {
                                        background: 'var(--md-sys-color-primary)',
                                        color: 'var(--md-sys-color-on-primary)',
                                      }
                                }
                              >
                                {busy ? '…' : active ? copy.takeOff : copy.wear}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* 3. Plugins (Tier 1 Declarative + Tier 2 Sandbox) */}
                  {activePkg.plugins.length > 0 && (
                    <div className="flex flex-col gap-2">
                      <div className="flex items-center gap-1.5 text-[11.5px] font-semibold" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                        <Puzzle className="w-3.5 h-3.5" style={{ color: 'var(--md-sys-color-primary)' }} />
                        <span>{copy.sectionPlugins}</span>
                      </div>

                      {activePkg.plugins.map((plugin) => {
                        const displayName = resolveLocalizedText(plugin.name, plugin.names, locale);
                        if (plugin.kind === 'declarative') {
                          return (
                            <div
                              key={plugin.key}
                              className="rounded-[14px] p-2.5 flex flex-col gap-2"
                              style={{
                                background: 'var(--md-sys-color-surface-container)',
                                border: '1px solid var(--md-sys-color-outline-variant)',
                              }}
                            >
                              <div className="flex items-center justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                                    {displayName}
                                  </div>
                                  {plugin.description && (
                                    <div className="text-[10.5px] line-clamp-2" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                                      {plugin.description}
                                    </div>
                                  )}
                                </div>
                                <span
                                  className="inline-flex items-center gap-1 text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0"
                                  style={{
                                    background: 'var(--md-sys-color-primary-container)',
                                    color: 'var(--md-sys-color-on-primary-container)',
                                  }}
                                >
                                  <ShieldCheck className="w-3 h-3" />
                                  {copy.pluginDeclarativeBadge}
                                </span>
                              </div>

                              {/* Declarative Expressions */}
                              {plugin.expressions.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {plugin.expressions.map((expr) => (
                                    <button
                                      key={expr.key}
                                      type="button"
                                      onClick={() => onTriggerDeclarativeExpression(expr)}
                                      className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                      style={{
                                        background: 'var(--md-sys-color-surface-container-lowest)',
                                        color: 'var(--md-sys-color-on-surface)',
                                        border: '1px solid var(--md-sys-color-outline-variant)',
                                      }}
                                    >
                                      <Sparkles className="w-3 h-3" style={{ color: 'var(--md-sys-color-primary)' }} />
                                      <span>{expr.icon} {resolveLocalizedText(expr.label, expr.labels, locale)}</span>
                                    </button>
                                  ))}
                                </div>
                              )}

                              {/* Declarative Motions */}
                              {plugin.motions.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {plugin.motions.map((motion) => {
                                    const playing = activeMotionKey === motion.key;
                                    return (
                                      <button
                                        key={motion.key}
                                        type="button"
                                        aria-pressed={playing}
                                        onClick={() => (playing ? onStopMotion() : onPlayMotion(motion))}
                                        className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                        style={
                                          playing
                                            ? {
                                                background: 'var(--md-sys-color-primary)',
                                                color: 'var(--md-sys-color-on-primary)',
                                              }
                                            : {
                                                background: 'var(--md-sys-color-surface-container-lowest)',
                                                color: 'var(--md-sys-color-on-surface)',
                                                border: '1px solid var(--md-sys-color-outline-variant)',
                                              }
                                        }
                                      >
                                        {playing ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                                        <span>{motion.icon} {resolveLocalizedText(motion.label, motion.labels, locale)}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}

                              {/* Declarative Stage Themes */}
                              {plugin.themes.length > 0 && (
                                <div className="flex flex-wrap gap-1.5">
                                  {plugin.themes.map((theme) => {
                                    const active = activeThemeKey === theme.key;
                                    return (
                                      <button
                                        key={theme.key}
                                        type="button"
                                        aria-pressed={active}
                                        onClick={() => onApplyStageTheme(active ? null : theme)}
                                        className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium inline-flex items-center gap-1 cursor-pointer"
                                        style={
                                          active
                                            ? {
                                                background: 'var(--md-sys-color-primary)',
                                                color: 'var(--md-sys-color-on-primary)',
                                              }
                                            : {
                                                background: 'var(--md-sys-color-surface-container-lowest)',
                                                color: 'var(--md-sys-color-on-surface)',
                                                border: '1px solid var(--md-sys-color-outline-variant)',
                                              }
                                        }
                                      >
                                        <Palette className="w-3 h-3" />
                                        <span>{resolveLocalizedText(theme.label, theme.labels, locale)}</span>
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>
                          );
                        }

                        // Tier 2 Sandbox Plugin
                        const running = runningSandboxKeys.has(plugin.key);
                        return (
                          <div
                            key={plugin.key}
                            className="rounded-[14px] p-2.5 flex flex-col gap-2"
                            style={{
                              background: 'var(--md-sys-color-surface-container)',
                              border: running
                                ? '1.5px solid var(--md-sys-color-primary)'
                                : '1px solid var(--md-sys-color-outline-variant)',
                            }}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                                  {displayName}
                                </div>
                                {plugin.description && (
                                  <div className="text-[10.5px] line-clamp-2" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                                    {plugin.description}
                                  </div>
                                )}
                              </div>
                              <span
                                className="text-[10px] font-medium px-2 py-0.5 rounded-full shrink-0"
                                style={{
                                  background: running
                                    ? 'var(--md-sys-color-primary)'
                                    : 'var(--md-sys-color-surface-container-high)',
                                  color: running
                                    ? 'var(--md-sys-color-on-primary)'
                                    : 'var(--md-sys-color-on-surface-variant)',
                                }}
                              >
                                {running ? copy.pluginActiveBadge : copy.pluginPendingBadge}
                              </span>
                            </div>

                            <div className="flex items-center justify-between gap-2">
                              <a
                                href={plugin.sourceUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] hover:underline"
                                style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
                              >
                                <span>{copy.viewSource}</span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                              <button
                                type="button"
                                onClick={() =>
                                  running ? onStopSandbox(plugin.key) : onRequestRunSandbox(plugin)
                                }
                                className="md3-interactive h-7 px-3 rounded-full text-[11px] font-medium cursor-pointer"
                                style={
                                  running
                                    ? {
                                        background: 'var(--md-sys-color-surface-container-high)',
                                        color: 'var(--md-sys-color-on-surface)',
                                      }
                                    : {
                                        background: 'var(--md-sys-color-primary)',
                                        color: 'var(--md-sys-color-on-primary)',
                                      }
                                }
                              >
                                {running ? copy.stopPlugin : copy.trustAndRun}
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {shareSpecs && (
                    <div className="text-[10.5px] px-0.5" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                      {copy.shareHint(shareSpecs)}
                    </div>
                  )}
                </div>
              )}
            </>
          )}

          {tab === 'wearing' && (
            <div className="flex flex-col gap-3">
              {/* Local PNG try-on */}
              <div
                className="rounded-[14px] p-2.5 flex flex-col gap-2"
                style={{
                  background: 'var(--md-sys-color-surface-container)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] font-semibold" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                    {accCopy.tabLocal}
                  </span>
                  <div className="flex items-center gap-1">
                    {ACCESSORY_ANCHORS.map((anchor) => (
                      <button
                        key={anchor}
                        type="button"
                        onClick={() => setLocalAnchor(anchor)}
                        className="h-6 px-2 rounded-full text-[10.5px] font-medium cursor-pointer"
                        style={
                          localAnchor === anchor
                            ? {
                                background: 'var(--md-sys-color-primary)',
                                color: 'var(--md-sys-color-on-primary)',
                              }
                            : {
                                background: 'var(--md-sys-color-surface-container-lowest)',
                                color: 'var(--md-sys-color-on-surface-variant)',
                              }
                        }
                      >
                        {accCopy.anchors[anchor]}
                      </button>
                    ))}
                  </div>
                </div>
                <input
                  ref={localInputRef}
                  type="file"
                  accept="image/png"
                  className="hidden"
                  onChange={(e) => void handlePickLocalPng(e)}
                />
                <button
                  type="button"
                  onClick={() => localInputRef.current?.click()}
                  className="md3-interactive h-8 px-3 rounded-full text-[11.5px] font-medium cursor-pointer inline-flex items-center justify-center gap-1.5"
                  style={{
                    background: 'var(--md-sys-color-primary)',
                    color: 'var(--md-sys-color-on-primary)',
                  }}
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{accCopy.localPick}</span>
                </button>
              </div>

              {/* Worn accessories sliders */}
              {worn.length === 0 ? (
                <div className="text-center py-6 text-[12px]" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {accCopy.wearingEmpty}
                </div>
              ) : (
                worn.map((item) => (
                  <div
                    key={item.key}
                    className="rounded-[14px] p-2.5 flex flex-col gap-2"
                    style={{
                      background: 'var(--md-sys-color-surface-container)',
                      border: '1px solid var(--md-sys-color-outline-variant)',
                    }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <img
                          src={item.src}
                          alt={item.name}
                          className="w-7 h-7 rounded-md object-contain shrink-0"
                          style={{ background: 'var(--md-sys-color-surface-container-lowest)' }}
                        />
                        <span className="text-[12px] font-medium truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                          {item.name}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => onChangeWorn((prev) => prev.filter((w) => w.key !== item.key))}
                        aria-label={copy.takeOff}
                        className="w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
                        style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      {ACCESSORY_ANCHORS.map((anchor) => (
                        <button
                          key={anchor}
                          type="button"
                          onClick={() => updateWornItem(item.key, { anchor })}
                          className="h-6 px-2.5 rounded-full text-[11px] font-medium cursor-pointer"
                          style={
                            item.anchor === anchor
                              ? {
                                  background: 'var(--md-sys-color-primary)',
                                  color: 'var(--md-sys-color-on-primary)',
                                }
                              : {
                                  background: 'var(--md-sys-color-surface-container-lowest)',
                                  color: 'var(--md-sys-color-on-surface-variant)',
                                }
                          }
                        >
                          {accCopy.anchors[anchor]}
                        </button>
                      ))}
                    </div>
                    <StudioSlider
                      label={accCopy.posX}
                      value={item.placement.x}
                      min={-PLACEMENT_RANGE.offset}
                      max={PLACEMENT_RANGE.offset}
                      step={0.05}
                      defaultValue={0}
                      onChange={(x) => updateWornItem(item.key, { placement: { ...item.placement, x } })}
                    />
                    <StudioSlider
                      label={accCopy.posY}
                      value={item.placement.y}
                      min={-PLACEMENT_RANGE.offset}
                      max={PLACEMENT_RANGE.offset}
                      step={0.05}
                      defaultValue={0}
                      onChange={(y) => updateWornItem(item.key, { placement: { ...item.placement, y } })}
                    />
                    <StudioSlider
                      label={accCopy.size}
                      value={item.placement.size}
                      min={PLACEMENT_RANGE.minSize}
                      max={PLACEMENT_RANGE.maxSize}
                      step={0.05}
                      defaultValue={DEFAULT_PLACEMENT[item.anchor].size}
                      onChange={(size) => updateWornItem(item.key, { placement: { ...item.placement, size } })}
                    />
                  </div>
                ))
              )}
              {worn.length >= MAX_WORN_ACCESSORIES && (
                <div className="text-[11px] text-center" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {accCopy.limitReached.replace('{max}', String(MAX_WORN_ACCESSORIES))}
                </div>
              )}
            </div>
          )}

          {tab === 'installed' && (
            <div className="flex flex-col gap-2">
              {packages.length === 0 ? (
                <div className="text-center py-6 text-[12px] leading-relaxed" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                  {copy.installedEmpty}
                </div>
              ) : (
                packages.map((pkg) => (
                  <div
                    key={pkg.repo.spec}
                    className="rounded-[14px] p-2.5 flex items-center justify-between gap-2"
                    style={{
                      background: 'var(--md-sys-color-surface-container)',
                      border: '1px solid var(--md-sys-color-outline-variant)',
                    }}
                  >
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedPkgSpec(pkg.repo.spec);
                        setTab('repo');
                      }}
                      className="min-w-0 text-left cursor-pointer"
                    >
                      <div className="text-[12px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
                        {resolveLocalizedText(pkg.name, pkg.names, locale)}
                      </div>
                      <div className="text-[10.5px] truncate" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
                        {pkg.repo.spec} · {pkg.characters.length}C / {pkg.accessories.length}A / {pkg.plugins.length}P
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => onUnloadRepo(pkg.repo.spec)}
                      aria-label={copy.removeRepo}
                      className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium cursor-pointer shrink-0"
                      style={{
                        background: 'var(--md-sys-color-surface-container-high)',
                        color: 'var(--md-sys-color-on-surface)',
                      }}
                    >
                      {copy.removeRepo}
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </section>
    );
  }
);
