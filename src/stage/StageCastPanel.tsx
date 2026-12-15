import React, { useSyncExternalStore } from 'react';
import {
  AlignHorizontalSpaceAround,
  BringToFront,
  FlipHorizontal2,
  Link2,
  Link2Off,
  Plus,
  SendToBack,
  Target,
  Users,
  X,
} from 'lucide-react';
import {
  findCharacterPack,
  getAllCharacterPacks,
  resolvePackCopy,
  subscribeCharacterPacks,
} from '../characters/registry';
import type { CharacterId } from '../characters/types';
import { StudioSlider } from '../components/StudioSlider';
import { useI18n } from '../i18n/translations';
import {
  MAX_GUESTS,
  OFFSET_X_RANGE,
  OFFSET_Y_RANGE,
  SCALE_MAX,
  SCALE_MIN,
  addGuest,
  arrangeCast,
  isEveryoneLinked,
  linkAll,
  linkOnly,
  patchActor,
  removeGuest,
  type StageCast,
} from './cast';
import { STAGE_COPY } from './stageI18n';

interface StageCastPanelProps {
  open: boolean;
  onClose: () => void;
  cast: StageCast;
  mainCharacterId: CharacterId;
  onFit: () => void;
  failures: ReadonlySet<string>;
  onRetry: (key: string) => void;
  onChangeCast: (updater: (prev: StageCast) => StageCast) => void;
  isMobile: boolean;
}

interface IconToggleProps {
  label: string;
  active?: boolean;
  danger?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

const IconToggle: React.FC<IconToggleProps> = ({ label, active, danger = false, onClick, children }) => (
  <button
    type="button"
    onClick={onClick}
    aria-label={label}
    aria-pressed={active}
    data-tooltip={label}
    className="md3-interactive w-7.5 h-7.5 rounded-full flex items-center justify-center cursor-pointer shrink-0"
    style={{
      background: active ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container)',
      color: active
        ? 'var(--md-sys-color-on-primary)'
        : danger
          ? 'var(--md-sys-color-error)'
          : 'var(--md-sys-color-on-surface-variant)',
      border: '1px solid var(--md-sys-color-outline-variant)',
    }}
  >
    {children}
  </button>
);

export const StageCastPanel: React.FC<StageCastPanelProps> = React.memo(
  ({ open, onClose, cast, mainCharacterId, onChangeCast, onFit, failures, onRetry, isMobile }) => {
    const { locale, t } = useI18n();
    const copy = STAGE_COPY[locale];
    const allPacks = useSyncExternalStore(subscribeCharacterPacks, getAllCharacterPacks, getAllCharacterPacks);
    if (!open) return null;

    const rows = [
      { key: null as string | null, characterId: mainCharacterId, layout: cast.main, front: null as boolean | null },
      ...cast.guests.map((g) => ({
        key: g.key as string | null,
        characterId: g.characterId,
        layout: g,
        front: g.front as boolean | null,
      })),
    ].flatMap((row) => {
      const pack = findCharacterPack(row.characterId);
      return pack ? [{ ...row, pack }] : [];
    });

    const hasGuests = rows.some((row) => row.key !== null);
    const canAdd = cast.guests.length < MAX_GUESTS;
    const allLinked = isEveryoneLinked(cast);

    return (
      <section
        aria-label={copy.castTitle}
        data-stage-cast-panel=""
        className={`fixed z-30 rounded-[20px] hig-material-elevated flex flex-col overflow-hidden ${
          isMobile
            ? 'left-3 right-3 bottom-[calc(max(10px,env(safe-area-inset-bottom))+66px)] max-h-[46dvh]'
            : 'top-[76px] right-3 w-[332px] max-h-[calc(100vh-180px)]'
        }`}
      >
        <header className="flex items-center gap-2 px-3.5 pt-3 pb-2 shrink-0">
          <Users className="w-4 h-4" style={{ color: 'var(--md-sys-color-primary)' }} />
          <h2 className="text-[13px] font-semibold flex-1" style={{ color: 'var(--md-sys-color-on-surface)' }}>
            {copy.castTitle}
            <span className="ml-1.5 font-medium" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
              {rows.length}/{MAX_GUESTS + 1}
            </span>
          </h2>
          <IconToggle label={copy.close} onClick={onClose}>
            <X className="w-3.5 h-3.5" />
          </IconToggle>
        </header>

        <div className="px-3.5 pb-3 overflow-y-auto flex flex-col gap-2.5">
          {hasGuests && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => onChangeCast(linkAll)}
                aria-pressed={allLinked}
                className="md3-interactive flex-1 h-8 px-2.5 rounded-full text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: allLinked ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container)',
                  color: allLinked ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                }}
              >
                <Link2 className="w-3.5 h-3.5" />
                {copy.linkAll}
              </button>
              <button
                type="button"
                onClick={() => { onChangeCast(arrangeCast); onFit(); }}
                className="md3-interactive h-8 px-2.5 rounded-full text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer"
                style={{
                  background: 'var(--md-sys-color-surface-container)',
                  color: 'var(--md-sys-color-on-surface)',
                  border: '1px solid var(--md-sys-color-outline-variant)',
                }}
              >
                <AlignHorizontalSpaceAround className="w-3.5 h-3.5" />
                {copy.arrange}
              </button>
            </div>
          )}

          {rows.map((row) => {
            const { pack, layout } = row;
            const name = resolvePackCopy(pack, locale).name;
            return (
              <div
                key={row.key ?? 'main'}
                role="group"
                aria-label={name}
                data-stage-actor={row.key ?? 'main'}
                className="rounded-[14px] px-2.5 pt-2 pb-1"
                style={{
                  background: 'var(--md-sys-color-surface-container-low)',
                  border: `1px solid ${layout.linked ? pack.accent : 'var(--md-sys-color-outline-variant)'}`,
                }}
              >
                <div className="flex items-center gap-1.5">
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: layout.linked ? pack.accent : 'var(--md-sys-color-outline)' }}
                  />
                  <span
                    className="text-[12.5px] font-semibold truncate flex-1"
                    style={{ color: 'var(--md-sys-color-on-surface)' }}
                  >
                    {name}
                    {row.key === null && (
                      <span
                        className="ml-1.5 px-1.5 py-0.5 rounded-full text-[10px] font-medium align-middle"
                        style={{
                          background: 'var(--md-sys-color-secondary-container)',
                          color: 'var(--md-sys-color-on-secondary-container)',
                        }}
                      >
                        {copy.mainBadge}
                      </span>
                    )}
                  </span>
                  {hasGuests && (
                    <>
                      <IconToggle
                        label={layout.linked ? copy.follow : copy.hold}
                        active={layout.linked}
                        onClick={() => onChangeCast((prev) => patchActor(prev, row.key, { linked: !layout.linked }))}
                      >
                        {layout.linked ? <Link2 className="w-3.5 h-3.5" /> : <Link2Off className="w-3.5 h-3.5" />}
                      </IconToggle>
                      <IconToggle label={copy.solo} onClick={() => onChangeCast((prev) => linkOnly(prev, row.key))}>
                        <Target className="w-3.5 h-3.5" />
                      </IconToggle>
                      <IconToggle
                        label={copy.mirror}
                        active={layout.mirror}
                        onClick={() => onChangeCast((prev) => patchActor(prev, row.key, { mirror: !layout.mirror }))}
                      >
                        <FlipHorizontal2 className="w-3.5 h-3.5" />
                      </IconToggle>
                    </>
                  )}
                  {row.key !== null && (
                    <>
                      <IconToggle
                        label={row.front ? copy.toBack : copy.toFront}
                        active={Boolean(row.front)}
                        onClick={() => onChangeCast((prev) => patchActor(prev, row.key, { front: !row.front }))}
                      >
                        {row.front ? <SendToBack className="w-3.5 h-3.5" /> : <BringToFront className="w-3.5 h-3.5" />}
                      </IconToggle>
                      <IconToggle
                        label={copy.remove}
                        danger
                        onClick={() => onChangeCast((prev) => removeGuest(prev, row.key as string))}
                      >
                        <X className="w-3.5 h-3.5" />
                      </IconToggle>
                    </>
                  )}
                </div>
                {row.key && failures.has(row.key) && (
                  <div role="alert" className="flex items-center justify-between gap-1 text-xs text-[var(--md-sys-color-error)]">
                    {t.loadFailed}
                    <button type="button" className="md3-interactive cursor-pointer px-3 min-h-11 rounded-full underline"
                      onClick={() => row.key && onRetry(row.key)}>{t.retry}</button>
                  </div>
                )}
                {hasGuests && (
                  <div className="mt-0.5">
                    <StudioSlider
                      label={copy.posX}
                      value={layout.offsetX}
                      min={-OFFSET_X_RANGE}
                      max={OFFSET_X_RANGE}
                      step={0.01}
                      defaultValue={0}
                      onChange={(v) => onChangeCast((prev) => patchActor(prev, row.key, { offsetX: v }))}
                    />
                    <StudioSlider
                      label={copy.posY}
                      value={layout.offsetY}
                      min={-OFFSET_Y_RANGE}
                      max={OFFSET_Y_RANGE}
                      step={0.01}
                      defaultValue={0}
                      onChange={(v) => onChangeCast((prev) => patchActor(prev, row.key, { offsetY: v }))}
                    />
                    <StudioSlider
                      label={copy.size}
                      value={layout.scale}
                      min={SCALE_MIN}
                      max={SCALE_MAX}
                      step={0.01}
                      defaultValue={1}
                      onChange={(v) => onChangeCast((prev) => patchActor(prev, row.key, { scale: v }))}
                    />
                  </div>
                )}
              </div>
            );
          })}

          <div>
            <div
              className="text-[11px] font-medium mb-1.5"
              style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
            >
              {canAdd ? copy.add : copy.castFull.replace('{n}', String(MAX_GUESTS + 1))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {allPacks.map((pack) => (
                <button
                  key={pack.id}
                  type="button"
                  disabled={!canAdd}
                  data-stage-add={pack.id}
                  onClick={() => onChangeCast((prev) => addGuest(prev, pack.id))}
                  className="md3-interactive h-8 pl-2 pr-3 rounded-full text-[12px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-on-surface)',
                    border: `1px solid ${pack.accent}`,
                  }}
                >
                  <Plus className="w-3.5 h-3.5" style={{ color: pack.accent }} />
                  {resolvePackCopy(pack, locale).name}
                </button>
              ))}
            </div>
          </div>

          <p className="text-[11px] leading-relaxed" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
            {copy.castHint}
          </p>
        </div>
      </section>
    );
  }
);
