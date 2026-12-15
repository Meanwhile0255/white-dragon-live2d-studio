import React, { useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { copyTextToClipboard } from '../utils/clipboard';
import { Check, ChevronDown, ExternalLink, LoaderCircle, X } from 'lucide-react';
import {
  getAllCharacterPacks,
  resolvePackCopy,
  subscribeCharacterPacks,
} from '../characters/registry';
import { collectionCreators } from '../characters/creator';
import type { CharacterId, CharacterPack } from '../characters/types';
import { useI18n } from '../i18n/translations';
import { SLOT_COPY, getPrompt } from '../workshop/antigravityPrompt';
import { AntigravityCopiedDialog } from './AntigravityCopiedDialog';

const banana = import.meta.glob<string>('../../docs/nano-banana.svg', {
  eager: true, import: 'default',
})['../../docs/nano-banana.svg'];

interface CharacterSwitcherProps {
  activeCharacterId: CharacterId;
  onSelectCharacter: (id: CharacterId) => void;
  compact?: boolean;
  loading?: boolean;
}

function navigateCards(event: React.KeyboardEvent<HTMLDivElement>) {
  if (!event.key.startsWith('Arrow')) return;
  const grid = event.currentTarget;
  const buttons = Array.from(grid.querySelectorAll('button'));
  const current = buttons.indexOf(event.target as HTMLButtonElement);
  if (current < 0) return;
  const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length;
  const step = { ArrowUp: -columns, ArrowDown: columns, ArrowLeft: -1, ArrowRight: 1 };
  event.preventDefault();
  buttons[current + step[event.key as keyof typeof step]]?.focus();
}

/** Packs without a collection are the top-bar capsules and always come first. */
function groupByCollection(packs: readonly CharacterPack[]): [string, CharacterPack[]][] {
  const groups = new Map<string, CharacterPack[]>([['', []]]);
  for (const pack of packs) {
    const key = pack.collection ?? '';
    const list = groups.get(key);
    if (list) list.push(pack);
    else groups.set(key, [pack]);
  }
  return Array.from(groups).filter(([key, list]) => key === '' || list.length > 0);
}

function Portrait({ pack, name }: { pack: CharacterPack; name: string }) {
  const [index, setIndex] = useState(0);
  const src = pack.avatar.candidates[index];
  return src ? (
    <img src={src} alt="" draggable={false} className="size-full object-contain"
      onError={() => setIndex((i) => i + 1)} />
  ) : (
    <span aria-hidden="true" className="font-semibold">{Array.from(name)[0]}</span>
  );
}

export const CharacterSwitcher: React.FC<CharacterSwitcherProps> = React.memo(
  ({ activeCharacterId, onSelectCharacter, compact = false, loading = false }) => {
    const { locale, t } = useI18n();
    const slot = SLOT_COPY[locale];
    const [promptOpen, setPromptOpen] = useState(false);
    const [manualPrompt, setManualPrompt] = useState(false);
    const [open, setOpen] = useState(false);
    const trigger = useRef<HTMLButtonElement>(null);
    const dialog = useRef<HTMLDialogElement>(null);
    const titleId = useId();
    const gridId = useId();
    const allPacks = useSyncExternalStore(subscribeCharacterPacks, getAllCharacterPacks, getAllCharacterPacks);
    const selected = allPacks.find((pack) => pack.id === activeCharacterId) ?? allPacks[0];
    const copy = resolvePackCopy(selected, locale);
    const groups = useMemo(() => groupByCollection(allPacks), [allPacks]);
    const [tab, setTab] = useState('');
    const activeIndex = Math.max(0, groups.findIndex(([key]) => key === tab));
    const [activeTab, visiblePacks] = groups[activeIndex];
    const creators = activeTab === 'ai-girls' ? collectionCreators(visiblePacks.map(pack => pack.creator)) : [];
    const collectionLabel = (key: string) =>
      key === '' ? t.collectionCapsules : key === 'ai-girls' ? t.collectionAiGirls : key;

    const handleTabKeys = (event: React.KeyboardEvent<HTMLDivElement>) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const next = event.key === 'Home' ? 0 : event.key === 'End' ? groups.length - 1
        : (activeIndex + (event.key === 'ArrowRight' ? 1 : groups.length - 1)) % groups.length;
      setTab(groups[next][0]);
      event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus();
    };

    useLayoutEffect(() => {
      const panel = dialog.current;
      const anchor = trigger.current;
      if (!open || !panel || !anchor) return;
      const position = () => {
        const rect = anchor.getBoundingClientRect();
        const top = rect.bottom + 10;
        panel.style.top = top + 'px';
        panel.style.maxHeight = `calc(100dvh - ${top + 12}px - env(safe-area-inset-bottom))`;
        panel.style.left = Math.max(10, Math.min(rect.left, window.innerWidth - panel.offsetWidth - 10)) + 'px';
      };
      panel.showModal();
      position();
      const active = panel.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
      // Always open capsules at the invitation, even when the selected pack is far down.
      const initial = panel.querySelector<HTMLButtonElement>('.character-apply') ?? active;
      initial?.focus({ preventScroll: true });
      initial?.scrollIntoView({ block: 'nearest' });
      window.addEventListener('resize', position);
      return () => {
        window.removeEventListener('resize', position);
        panel.close();
      };
    }, [open]);

    const handleCopySlot = async () => {
      setOpen(false);
      setManualPrompt(!(await copyTextToClipboard(getPrompt(locale, 'capsule'))));
      setPromptOpen(true);
    };

    return (
      <>
        <button
          ref={trigger}
          type="button"
          className={`character-trigger md3-interactive ${compact ? 'h-9' : 'h-10'}`}
          aria-label={`${t.switchCharacter} · ${copy.name}`}
          data-tooltip={t.switchCharacter}
          aria-haspopup="dialog"
          aria-expanded={open}
          onClick={() => {
            setTab(selected.collection ?? '');
            setOpen(true);
          }}
        >
          <span className="size-7 rounded-full overflow-hidden grid place-items-center shrink-0"
            style={{ backgroundColor: `color-mix(in srgb, ${selected.accent} 18%, transparent)` }}>
            <Portrait key={selected.id} pack={selected} name={copy.name} />
          </span>
          <span className="truncate">{copy.name}</span>
          {loading ? <LoaderCircle size={16} className="animate-spin shrink-0" /> : <ChevronDown size={16} className="shrink-0" />}
        </button>
        {open && createPortal(
          <dialog ref={dialog} aria-labelledby={titleId} className="character-picker hig-material-elevated"
            onCancel={() => setOpen(false)}
            onKeyDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              if (event.target === event.currentTarget) setOpen(false);
            }}
          >
            <div className="character-heading items-center gap-x-2 px-4 pt-3 pb-2">
              <h2 id={titleId} className="text-base font-semibold">{t.switchCharacter}</h2>
              {creators.length > 0 && (
                <div className="collection-credits">
                  {creators.map(({ name, url }) => (
                    <a key={url} href={url} target="_blank" rel="noopener noreferrer"
                      className="character-tab-credit md3-interactive" aria-label={`${t.creator} · ${name}`}>
                      {name}<ExternalLink size={12} aria-hidden="true" />
                    </a>
                  ))}
                </div>
              )}
              {groups.length === 1 && (
                <span className="text-sm opacity-60 tabular-nums">{visiblePacks.length}</span>
              )}
              <button type="button" className="md3-interactive ml-auto grid size-10 shrink-0 place-items-center rounded-full cursor-pointer"
                aria-label={t.closePanel} onClick={() => setOpen(false)}><X size={19} /></button>
            </div>
            {groups.length > 1 && (
              <div className="character-tab-row">
                <div role="tablist" aria-label={t.switchCharacter} className="character-tabs" onKeyDown={handleTabKeys}>
                  {groups.map(([key, list], index) => (
                    <button key={key} id={`${gridId}-tab-${index}`} type="button" role="tab" data-collection={key}
                      aria-label={`${collectionLabel(key)} · ${list.length}`}
                      aria-selected={activeTab === key} aria-controls={gridId} tabIndex={activeTab === key ? 0 : -1}
                      className="character-tab md3-interactive" onClick={() => setTab(key)}>
                      {collectionLabel(key)}
                      <span className="tabular-nums opacity-60">{list.length}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div key={activeTab} id={gridId} role={groups.length > 1 ? 'tabpanel' : undefined}
              aria-labelledby={groups.length > 1 ? `${gridId}-tab-${activeIndex}` : undefined}
              className="character-grid" onKeyDown={navigateCards}>
              {activeTab === '' && (
                <button type="button" className="character-card character-apply" aria-label={slot.label} aria-description={slot.title}
                  onClick={() => void handleCopySlot()}>
                  <span className="character-portrait">
                    {banana ? <img className="character-banana" src={banana} alt="" /> : <span className="text-4xl">＋</span>}
                  </span>
                  <span className="block truncate py-2 px-1">{slot.label}</span>
                </button>
              )}
              {visiblePacks.map((pack) => {
                const active = selected.id === pack.id;
                const { name } = resolvePackCopy(pack, locale);
                const credit = pack.creator
                  ? (creators.length ? undefined : pack.creator)
                  : pack.remoteSource && { name: pack.remoteSource.author, url: pack.remoteSource.repoUrl };
                const creditLabel = credit && `${name} · ${pack.creator ? t.creator : t.packSource} · ${credit.name}`;
                return (
                  <div key={pack.id} className="character-card" data-active={active}>
                    <button type="button" aria-pressed={active} className="flex w-full flex-1 flex-col cursor-pointer"
                      onClick={() => {
                        setOpen(false);
                        onSelectCharacter(pack.id);
                      }}>
                      <span className="character-portrait" style={{ backgroundColor: `color-mix(in srgb, ${pack.accent} 16%, transparent)` }}>
                        <Portrait pack={pack} name={name} />
                      </span>
                      <span className="my-auto w-full text-balance wrap-anywhere py-2 px-1">
                        {name.split(/(?= · )/).map((segment, i) => (
                          <span key={i} className="inline-block whitespace-pre-wrap">{segment}</span>
                        ))}
                      </span>
                      {active && <span className="character-check"><Check size={15} strokeWidth={3} /></span>}
                    </button>
                    {credit && (
                      <a href={credit.url} target="_blank" rel="noopener noreferrer"
                        className="character-credit" title={creditLabel} aria-label={creditLabel}>
                        <span>{credit.name}</span>
                        <ExternalLink size={12} className="shrink-0" aria-hidden="true" />
                      </a>
                    )}
                  </div>
                );
              })}
            </div>
          </dialog>,
          document.body
        )}
        <AntigravityCopiedDialog manual={manualPrompt} open={promptOpen} onClose={() => setPromptOpen(false)} />
      </>
    );
  }
);
