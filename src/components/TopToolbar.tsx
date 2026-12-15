import React from 'react';
import {
  Camera,
  Ellipsis,
  Compass,
  ArrowLeft,
  Gem,
  Link2,
  Layers,
  Music2,
  MousePointer2,
  PictureInPicture2,
  SlidersHorizontal,
  Sparkles,
  Users,
  Ribbon,
  Video,
  WandSparkles,
} from 'lucide-react';
import type { CharacterId, RenderOptions, TrackingMode } from '../types/live2d';
import { useI18n } from '../i18n/translations';
import { LanguageSwitcher } from './LanguageSwitcher';
import { BrandLink, RoutekSponsor } from './BrandLinkWithGuide';
import { CharacterSwitcher } from './CharacterSwitcher';
import { Md3BackdropSelect } from './Md3BackdropSelect';
import type { Md3Backdrop } from '../stage/md3Backdrops';
import { STAGE_COPY } from '../stage/stageI18n';
import { ACCESSORY_COPY } from '../accessories/accessoryI18n';
import { OptionMenu, type MusicChoice } from './OptionMenu';
import { SAR_CARD_COPY } from '../sarCard/sarCardI18n';

interface TopToolbarProps {
  activeCharacterId: CharacterId;
  onSelectCharacter: (id: CharacterId) => void;
  characterLoading?: boolean;
  quickActions: React.ReactNode;
  weChatButton: React.ReactNode;
  onOpenTools: () => void;
  backgroundStyle: RenderOptions['backgroundStyle'];
  stageThemeLabel?: string;
  hasCustomBackground?: boolean;
  /** The MD3 baseline backdrop on stage right now, or null when another background is showing. */
  md3Backdrop?: Md3Backdrop | null;
  onSelectMd3Background?: (id: string) => void;
  onRestoreBackground?: () => void;
  castOpen?: boolean;
  castCount?: number;
  onToggleCast?: () => void;
  accessoryOpen?: boolean;
  accessoryCount?: number;
  onToggleAccessories?: () => void;
  onUploadBackground: () => void;
  onChangeRenderOptions: (patch: Partial<RenderOptions>) => void;
  musicChoice: MusicChoice;
  hasCustomMusic?: boolean;
  onChangeMusic: (choice: MusicChoice) => void;
  onUploadMusic: () => void;
  onSnapshot: () => void;
  onCopyShareUrl: () => void;
  holoCardOpen?: boolean;
  onToggleHoloCard?: () => void;
  /** LangCore SAR 3D card overlay (src/sarCard). */
  sarCardOpen?: boolean;
  onToggleSarCard?: () => void;
  petBridgeAvailable?: boolean;
  petOpen?: boolean;
  petBusy?: boolean;
  onTogglePet?: () => void;
  miniStageAvailable?: boolean;
  miniStageOpen?: boolean;
  miniStageBusy?: boolean;
  onToggleMiniStage?: () => void;
}

const MODE_ITEMS: Array<{ id: TrackingMode; icon: React.ReactNode }> = [
  { id: 'cursor', icon: <MousePointer2 className="w-3.5 h-3.5" /> },
  { id: 'gyro', icon: <Compass className="w-3.5 h-3.5" /> },
  { id: 'demo', icon: <Sparkles className="w-3.5 h-3.5" /> },
  { id: 'webcam', icon: <Video className="w-3.5 h-3.5" /> },
  { id: 'manual', icon: <SlidersHorizontal className="w-3.5 h-3.5" /> },
];

interface DesktopModeCapsuleProps {
  trackingMode: TrackingMode;
  onChangeMode: (mode: TrackingMode) => void;
  faceDetected: boolean;
  gyroActive?: boolean;
}

export const DesktopModeCapsule: React.FC<DesktopModeCapsuleProps> = React.memo(
  ({ trackingMode, onChangeMode, faceDetected, gyroActive = false }) => {
    const { getModeLabel, t } = useI18n();
    return (
      <nav
        aria-label={t.trackingMode}
        className="h-10 px-1 rounded-full hig-material flex items-center gap-0.5 shrink-0"
      >
        {MODE_ITEMS.map((item) => {
          const active = trackingMode === item.id;
          const label = getModeLabel(item.id);
          const showLiveDot =
            (item.id === 'webcam' && faceDetected) || (item.id === 'gyro' && gyroActive);
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onChangeMode(item.id)}
              aria-pressed={active}
              aria-label={label}
              data-tooltip={label}
              className="md3-interactive relative flex items-center justify-center w-8 h-8 rounded-full cursor-pointer"
              style={{
                background: active ? 'var(--md-sys-color-primary)' : 'transparent',
                color: active
                  ? 'var(--md-sys-color-on-primary)'
                  : 'var(--md-sys-color-on-surface-variant)',
                boxShadow: active ? 'var(--hig-shadow-sm)' : 'none',
              }}
            >
              {item.icon}
              {showLiveDot && (
                <span
                  className="absolute top-1.5 right-1.5 w-1.5 h-1.5 rounded-full"
                  style={{ background: active ? '#6EF24C' : '#238626' }}
                />
              )}
            </button>
          );
        })}
      </nav>
    );
  },
);

const BG_CYCLE: Array<RenderOptions['backgroundStyle']> = ['studio', 'dark', 'transparent', 'chroma'];

export const TopToolbar: React.FC<TopToolbarProps> = React.memo(
  ({
    activeCharacterId,
    onSelectCharacter,
    characterLoading = false,
    quickActions,
    weChatButton,
    onOpenTools,
    backgroundStyle,
    stageThemeLabel,
    hasCustomBackground = false,
    md3Backdrop = null,
    onSelectMd3Background,
    onRestoreBackground,
    castOpen = false,
    castCount = 1,
    onToggleCast,
    accessoryOpen = false,
    accessoryCount = 0,
    onToggleAccessories,
    onUploadBackground,
    onChangeRenderOptions,
    musicChoice,
    hasCustomMusic = false,
    onChangeMusic,
    onUploadMusic,
    onSnapshot,
    onCopyShareUrl,
    holoCardOpen = false,
    onToggleHoloCard,
    sarCardOpen = false,
    onToggleSarCard,
    petBridgeAvailable = false,
    petOpen = false,
    petBusy = false,
    onTogglePet,
    miniStageAvailable = false,
    miniStageOpen = false,
    miniStageBusy = false,
    onToggleMiniStage,
  }) => {
    const { t, getBgLabel, locale } = useI18n();
    const stageCopy = STAGE_COPY[locale];
    const backgroundItems = [
      ...BG_CYCLE.map((id) => ({
        id,
        label: getBgLabel(id),
        active: !stageThemeLabel && backgroundStyle === id,
        onSelect: () => onChangeRenderOptions({ backgroundStyle: id }),
      })),
      ...(hasCustomBackground
        ? [{
            id: 'image',
            label: getBgLabel('image'),
            active: !stageThemeLabel && backgroundStyle === 'image',
            onSelect: () => onChangeRenderOptions({ backgroundStyle: 'image' }),
          }]
        : []),
      {
        id: 'upload',
        label: t.uploadBg,
        onSelect: onUploadBackground,
      },
    ];
    const musicItems = [
      ...(import.meta.env.HAS_DEFAULT_MUSIC ? [{
        id: 'default',
        label: t.musicDefault,
        active: musicChoice === 'default',
        onSelect: () => onChangeMusic('default'),
      }] : []),
      ...(hasCustomMusic
        ? [{
            id: 'custom',
            label: t.musicCustom,
            active: musicChoice === 'custom',
            onSelect: () => onChangeMusic('custom'),
          }]
        : []),
      {
        id: 'upload',
        label: t.musicUpload,
        onSelect: onUploadMusic,
      },
      {
        id: 'off',
        label: t.musicOff,
        active: musicChoice === 'off',
        onSelect: () => onChangeMusic('off'),
      },
    ];
    return (
      <header
        data-tour="header"
        className="studio-desktop-header fixed top-3 left-3 right-3 z-30 h-13 px-3 rounded-[18px] hig-material flex items-center justify-between gap-2"
      >
        {/* Left: Brand Link + Character Switcher Capsule */}
        <div className="flex items-center gap-2 shrink-0 pl-1">
          <BrandLink />
          <CharacterSwitcher
            activeCharacterId={activeCharacterId}
            onSelectCharacter={onSelectCharacter}
            loading={characterLoading}
          />
        </div>
        <RoutekSponsor placement="header" />

        {!holoCardOpen && quickActions}
        {weChatButton}

        {/* Right: Stage Actions + Utilities */}
        <div className="toolbar-actions flex items-center justify-end gap-1.5 flex-1 min-w-0">
          {!holoCardOpen && (
            <>
              <OptionMenu
                ariaLabel={t.switchBg}
                icon={<Layers className="w-3.5 h-3.5" />}
                label={stageThemeLabel ?? getBgLabel(backgroundStyle)}
                highlighted={backgroundStyle === 'image'}
                items={backgroundItems}
              />

              {onSelectMd3Background && (
                <Md3BackdropSelect current={md3Backdrop} onSelect={onSelectMd3Background} onRestore={onRestoreBackground} />
              )}
              {onToggleCast && (
                <button
                  type="button"
                  data-stage-cast-toggle=""
                  onClick={onToggleCast}
                  aria-pressed={castOpen}
                  className="md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[12px] font-medium cursor-pointer"
                  style={{
                    background: castOpen || castCount > 1
                      ? 'var(--md-sys-color-primary-container)'
                      : 'var(--md-sys-color-surface-container)',
                    color: castOpen || castCount > 1
                      ? 'var(--md-sys-color-on-primary-container)'
                      : 'var(--md-sys-color-on-surface-variant)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                  aria-label={stageCopy.castTitle}
                  data-tooltip={stageCopy.castTitle}
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="toolbar-detail">{stageCopy.castButton}</span>
                  {castCount > 1 && <span className="tabular-nums">{castCount}</span>}
                </button>
              )}

              {onToggleAccessories && (
                <button
                  type="button"
                  data-accessory-library-toggle=""
                  onClick={onToggleAccessories}
                  aria-pressed={accessoryOpen}
                  className="md3-interactive flex items-center gap-1.5 h-8.5 px-2.5 rounded-full text-[12px] font-medium cursor-pointer"
                  style={{
                    background: accessoryOpen || accessoryCount > 0
                      ? 'var(--md-sys-color-primary-container)'
                      : 'var(--md-sys-color-surface-container)',
                    color: accessoryOpen || accessoryCount > 0
                      ? 'var(--md-sys-color-on-primary-container)'
                      : 'var(--md-sys-color-on-surface-variant)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                  aria-label={ACCESSORY_COPY[locale].title}
                  data-tooltip={ACCESSORY_COPY[locale].title}
                >
                  <Ribbon className="w-3.5 h-3.5" />
                  <span className="toolbar-detail">{ACCESSORY_COPY[locale].button}</span>
                  {accessoryCount > 0 && <span className="tabular-nums">{accessoryCount}</span>}
                </button>
              )}
            </>
          )}

          <OptionMenu
            ariaLabel={t.music}
            icon={<Music2 className="w-3.5 h-3.5" />}
            label={t.music}
            highlighted={musicChoice !== 'off'}
            items={musicItems}
          />

          {onToggleHoloCard && (
            <button
              type="button"
              onClick={onToggleHoloCard}
              aria-pressed={holoCardOpen}
              className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                background: holoCardOpen
                  ? 'var(--md-sys-color-primary)'
                  : 'var(--md-sys-color-surface-container)',
                color: holoCardOpen
                  ? 'var(--md-sys-color-on-primary)'
                  : 'var(--md-sys-color-on-surface-variant)',
                border: holoCardOpen
                  ? '1px solid var(--md-sys-color-primary)'
                  : '1px solid var(--md-sys-color-outline-variant)',
                boxShadow: holoCardOpen ? 'var(--hig-shadow-sm)' : 'none',
              }}
              aria-label={holoCardOpen ? t.holoExit : t.holoCardModeTooltip}
              data-tooltip={holoCardOpen ? t.holoExit : t.holoCardModeTooltip}
            >
              {holoCardOpen ? <ArrowLeft size={16} /> : <Gem className="w-3.5 h-3.5" />}
              {holoCardOpen ? <span>{t.holoExit}</span> : <span className="toolbar-cards">{t.holoCardMode}</span>}
            </button>
          )}

          {onToggleSarCard && (
            <button
              type="button"
              onClick={onToggleSarCard}
              aria-pressed={sarCardOpen}
              className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer whitespace-nowrap"
              style={{
                background: sarCardOpen ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container)',
                color: sarCardOpen ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface-variant)',
                border: sarCardOpen
                  ? '1px solid var(--md-sys-color-primary)'
                  : '1px solid var(--md-sys-color-outline-variant)',
                boxShadow: sarCardOpen ? 'var(--hig-shadow-sm)' : 'none',
              }}
              aria-label={SAR_CARD_COPY[locale].tooltip}
              data-tooltip={SAR_CARD_COPY[locale].tooltip}
            >
              <WandSparkles className="w-3.5 h-3.5" />
              <span className="toolbar-cards">{SAR_CARD_COPY[locale].button}</span>
            </button>
          )}

          <button
            type="button"
            onClick={onCopyShareUrl}
            className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface-variant)',
              border: '1px solid var(--md-sys-color-outline-variant)',
            }}
            data-tooltip={t.shareLink}
            aria-label={t.shareLink}
          >
            <Link2 className="w-3.5 h-3.5" />
            <span className="toolbar-share">{t.shareLink}</span>
          </button>

          {!holoCardOpen && (
            <>
              <button
                type="button"
                onClick={onSnapshot}
                className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer"
                style={{
                  background: 'var(--md-sys-color-primary-container)',
                  color: 'var(--md-sys-color-on-primary-container)',
                }}
                aria-label={t.snapshot}
                data-tooltip={t.snapshot}
              >
                <Camera className="w-3.5 h-3.5" />
                <span className="toolbar-share">{t.snapshot}</span>
              </button>

              {petBridgeAvailable && onTogglePet ? (
                <button
                  type="button"
                  disabled={petBusy}
                  onClick={onTogglePet}
                  className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
                  style={{
                    background: petOpen
                      ? 'var(--md-sys-color-primary)'
                      : 'var(--md-sys-color-secondary-container)',
                    color: petOpen
                      ? 'var(--md-sys-color-on-primary)'
                      : 'var(--md-sys-color-on-secondary-container)',
                    boxShadow: petOpen ? 'var(--hig-shadow-sm)' : 'none',
                  }}
                  aria-label={petOpen ? t.petRecall : t.petMode}
                  data-tooltip={petOpen ? t.petRecall : t.petMode}
                >
                  <PictureInPicture2 className="w-3.5 h-3.5" />
                  <span className="toolbar-detail">{petOpen ? t.petRunning : t.petMode}</span>
                  {petOpen && (
                    <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#6EF24C' }} />
                  )}
                </button>
              ) : (
                miniStageAvailable &&
                onToggleMiniStage && (
                  <button
                    type="button"
                    disabled={miniStageBusy}
                    onClick={onToggleMiniStage}
                    className="md3-interactive flex items-center gap-1.5 h-8.5 px-3 rounded-full text-[12px] font-medium cursor-pointer disabled:opacity-60 whitespace-nowrap"
                    style={{
                      background: miniStageOpen
                        ? 'var(--md-sys-color-primary)'
                        : 'var(--md-sys-color-secondary-container)',
                      color: miniStageOpen
                        ? 'var(--md-sys-color-on-primary)'
                        : 'var(--md-sys-color-on-secondary-container)',
                      boxShadow: miniStageOpen ? 'var(--hig-shadow-sm)' : 'none',
                    }}
                    aria-label={miniStageOpen ? t.miniStageRecall : t.miniStageTooltip}
                    data-tooltip={miniStageOpen ? t.miniStageRecall : t.miniStageTooltip}
                  >
                    <PictureInPicture2 className="w-3.5 h-3.5" />
                    <span className="toolbar-detail">
                      {miniStageOpen ? t.miniStageRunning : t.miniStageMode}
                    </span>
                    {miniStageOpen && (
                      <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ background: '#6EF24C' }} />
                    )}
                  </button>
                )
              )}

              <LanguageSwitcher />
              <button type="button" aria-label={t.moreTools} aria-haspopup="dialog" onClick={onOpenTools}
                className="studio-more md3-interactive"><Ellipsis size={18} /><span>{t.moreTools}</span></button>
            </>
          )}

        </div>
      </header>
    );
  }
);
