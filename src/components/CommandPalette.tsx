import { SAR_CARD_COPY } from '../sarCard/sarCardI18n';
import { MD3_BACKDROPS, md3BackdropLabel } from '../stage/md3Backdrops';
import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { COMMAND_TABS, findCommands, nextCommandTab, type CommandTab, type SearchableCommand } from './commandMenu';
import { QQLogoIcon } from './BrandLinkWithGuide';
import {
  Camera,
  WandSparkles,
  Upload,
  Link2,
  Compass,
  Copy,
  CornerDownLeft,
  Download,
  Gem,
  Grid3X3,
  EyeOff,
  HelpCircle,
  ImagePlus,
  Music2,
  Layers,
  Maximize2,
  Mic,
  MessagesSquare,
  Moon,
  MousePointer2,
  Palette,
  PanelRight,
  Redo2,
  RotateCcw,
  Search,
  Shield,
  Shirt,
  SlidersHorizontal,
  Smile,
  Sparkles,
  Sun,
  Undo2,
  SquareDashedMousePointer,
  Users,
  Video,
  Wind,
  X,
  Ribbon,
} from 'lucide-react';
import {
  EXPRESSION_PRESETS,
  type RigCapabilities,
  type ParamDefinition,
  type RenderOptions,
  type TrackingMode,
} from '../types/live2d';
import { useModalDialog } from '../hooks/useModalDialog';
import { filterParamDefinitionsForCapabilities } from './studioPanelModel';
import type { InspectorTab } from './InspectorPanel';
import { useSpeechDict } from './SpeechPanel';
import { resolvePropLabel } from '../characters/registry';
import type { CharacterPropSpec } from '../characters/types';
import { countWornOutfitAccessories } from '../characters/outfitAccessories';
import { useI18n } from '../i18n/translations';
import { CUBISM_EXPORT_COPY } from '../export/cubismPrompt';
import { useStudioExtras } from './studioI18nExtras';
import type { MusicChoice } from './OptionMenu';
import { STAGE_COPY } from '../stage/stageI18n';
import { ACCESSORY_COPY } from '../accessories/accessoryI18n';

export interface CommandItem extends SearchableCommand {
  id: string;
  shortcut?: string;
  active?: boolean;
  icon: React.ReactNode;
  run: () => void;
}

interface CommandPaletteProps {
  onClose: () => void;
  capabilities: RigCapabilities;
  onOpenEditor: (tab: InspectorTab, parameter?: ParamDefinition) => void;
  onOpenGroup: () => void;
  onOpenWeChat: () => void;
  feedbackLabel: string;
  onFeedback?: () => void;
  activeExpressionId: string;
  onSelectExpression: (id: string) => void;
  characterProps: readonly CharacterPropSpec[];
  partStates: Record<string, { visible: boolean; opacity: number }>;
  onToggleProp: (propId: string) => void;
  onToggleAllProps: (visible: boolean) => void;
  outfitAccessoryIds: readonly string[];
  onToggleOutfitAccessories: () => void;
  trackingMode: TrackingMode;
  onChangeMode: (mode: TrackingMode) => void;
  onStartPrivacyTracking: () => void;
  onToggleAudioLipSync: () => void;
  audioActive: boolean;
  showMeshWireframe: boolean;
  backgroundStyle: RenderOptions['backgroundStyle'];
  onChangeRenderOptions: (patch: Partial<RenderOptions>) => void;
  onUploadBackground: () => void;
  md3BackgroundId?: string;
  onSelectMd3Background?: (id: string) => void;
  onRestoreBackground?: () => void;
  onToggleCast?: () => void;
  onToggleAccessories?: () => void;
  musicChoice: MusicChoice;
  hasCustomMusic?: boolean;
  onChangeMusic: (choice: MusicChoice) => void;
  onUploadMusic: () => void;
  theme: 'light' | 'dark';
  onToggleTheme: () => void;
  onSnapshot: () => void;
  onExportLook: () => void;
  onImportLook: () => void;
  onCopyShareUrl: () => void;
  onToggleSarCard: () => void;
  sarCardOpen: boolean;
  onCopyObsUrl?: () => void;
  obsSyncCount?: number;
  holoCardOpen?: boolean;
  onToggleHoloCard?: () => void;
  onResetParams: () => void;
  onResetView: () => void;
  onResetParts: () => void;
  onResetPhysics: () => void;
  onToggleInspector: () => void;
  inspectorOpen: boolean;
  onExportRigJson: () => void;
  onExportCubism: () => void;
  onUndo: () => void;
  onRedo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  onOpenShortcuts: () => void;
  onReplayTour?: () => void;
  onToggleChrome?: () => void;
}

const EXPR_INTENT_KEYWORDS: Record<string, string> = {
  default: 'neutral default 默认 中性 归位 normal',
  happy: 'happy smile 开心 微笑 笑元气 joy',
  focused: 'focused serious 专注 冷静 思考 focus',
  amused: 'amused wink 眨眼 俏皮 坏笑 play',
  sleepy: 'sleepy tired 困倦 睡觉 闭眼 sleep',
  shy: 'shy pout blush 害羞 鼓腮 脸红 嘟嘴',
  surprised: 'surprised starry wow 惊喜 惊讶 星星眼 星芒',
  smug: 'smug grin 得意 坏笑 自信',
};

export const CommandPalette: React.FC<CommandPaletteProps> = React.memo(
  ({
    onClose,
    onOpenGroup,
    onOpenWeChat,
    feedbackLabel,
    onFeedback,
    capabilities,
    onOpenEditor,
    activeExpressionId,
    onSelectExpression,
    characterProps,
    partStates,
    onToggleProp,
    onToggleAllProps,
    outfitAccessoryIds,
    onToggleOutfitAccessories,
    trackingMode,
    onChangeMode,
    onStartPrivacyTracking,
    onToggleAudioLipSync,
    audioActive,
    showMeshWireframe,
    backgroundStyle,
    onChangeRenderOptions,
    onUploadBackground,
    md3BackgroundId,
    onSelectMd3Background,
    onRestoreBackground,
    onToggleCast,
    onToggleAccessories,
    musicChoice,
    hasCustomMusic = false,
    onChangeMusic,
    onUploadMusic,
    theme,
    onToggleTheme,
    onSnapshot,
    onExportLook, onImportLook, onCopyShareUrl, onToggleSarCard, sarCardOpen,
    onCopyObsUrl,
    obsSyncCount = 0,
    holoCardOpen = false,
    onToggleHoloCard,
    onResetParams,
    onResetView,
    onResetParts,
    onResetPhysics,
    onToggleInspector,
    inspectorOpen,
    onExportRigJson,
    onExportCubism,
    onUndo,
    onRedo,
    canUndo,
    canRedo,
    onOpenShortcuts,
    onReplayTour,
    onToggleChrome,
  }) => {
    const { locale, t, getBgLabel, getModeLabel } = useI18n();
    const extras = useStudioExtras(locale);
    const speech = useSpeechDict();
    const dialog = useModalDialog(true);
    const [tab, setTab] = useState<CommandTab>('all');
    const [query, setQuery] = useState('');
    const [selectedIndex, setSelectedIndex] = useState(0);
    const inputRef = useRef<HTMLInputElement | null>(null);
    const listRef = useRef<HTMLDivElement | null>(null);

    useLayoutEffect(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, []);

    const commands = useMemo<CommandItem[]>(() => {
      const items: CommandItem[] = [];

      // Tracking modes
      const modeSpecs: Array<{ id: TrackingMode; kw: string; icon: React.ReactNode }> = [
        { id: 'cursor', kw: 'cursor follow 光标 跟随 鼠标 视线', icon: <MousePointer2 className="w-4 h-4" /> },
        { id: 'gyro', kw: 'gyro gyroscope gravity tilt motion 陀螺仪 重力 感应 倾斜 摇晃', icon: <Compass className="w-4 h-4" /> },
        { id: 'demo', kw: 'demo showcase 演示 自动 播放', icon: <Sparkles className="w-4 h-4" /> },
        { id: 'webcam', kw: 'webcam camera track face 面捕 摄像头 追踪', icon: <Video className="w-4 h-4" /> },
        { id: 'manual', kw: 'manual sliders 手动 滑块 调参', icon: <SlidersHorizontal className="w-4 h-4" /> },
      ];
      for (const m of modeSpecs) {
        items.push({
          id: `mode-${m.id}`,
          group: 'modes',
          title: getModeLabel(m.id),
          keywords: `${getModeLabel(m.id)} ${m.kw}`,
          active: trackingMode === m.id,
          icon: m.icon,
          run: () => onChangeMode(m.id),
        });
      }

      items.push({
        id: 'action-privacy-tracking',
        group: 'modes',
        title: `${t.privacy} · ${t.privacyLandmarksOnly}`,
        subtitle: t.liveTracking,
        keywords: 'privacy landmarks 开隐私面捕 隐私 面捕 点云 仅捕捉点 anonymous',
        icon: <Shield className="w-4 h-4" />,
        run: onStartPrivacyTracking,
      });

      items.push({
        id: 'action-audio-lipsync',
        group: 'modes',
        title: `${t.audioLipSync}${audioActive ? ' (ON)' : ''}`,
        keywords: 'audio mic lipsync 音捕 麦克风 嘴型 语音',
        active: audioActive,
        icon: <Mic className="w-4 h-4" />,
        run: onToggleAudioLipSync,
      });

      // Expressions
      EXPRESSION_PRESETS.forEach((expr, idx) => {
        const label = t.exprNames[expr.id] ?? expr.nameZh;
        items.push({
          id: `expr-${expr.id}`,
          group: 'expressions',
          title: `${t.expressions}: ${label}`,
          subtitle: expr.name,
          keywords: `${label} ${expr.name} ${expr.nameZh} ${EXPR_INTENT_KEYWORDS[expr.id] ?? ''}`,
          shortcut: idx < 9 ? String(idx + 1) : undefined,
          active: activeExpressionId === expr.id,
          icon: <Smile className="w-4 h-4" style={{ color: expr.accent }} />,
          run: () => onSelectExpression(expr.id),
        });
      });

      // Character Props / Meme Gadgets
      if (characterProps.length > 0) {
        const allOn = characterProps.every((p) => partStates[p.id]?.visible);
        items.push({
          id: 'prop-all-toggle',
          group: 'expressions',
          title: `${extras.propsTitle}: ${allOn ? extras.propsAllOff : extras.propsAllOn}`,
          keywords: `props memes 道具 梗件 全开 全关 铁盆 白米饭 ${extras.propsAllOn}`,
          icon: <Sparkles className="w-4 h-4" />,
          run: () => onToggleAllProps(!allOn),
        });
        for (const prop of characterProps) {
          const active = !!partStates[prop.id]?.visible;
          const label = resolvePropLabel(prop, locale);
          items.push({
            id: `prop-${prop.id}`,
            group: 'expressions',
            title: `${extras.propsTitle}: ${label}`,
            keywords: `${label} ${prop.keywords} prop 道具 梗`,
            active,
            icon: <span className="text-[14px] leading-none">{prop.icon}</span>,
            run: () => onToggleProp(prop.id),
          });
        }
      }

      // Outfit accessories (one command takes them all off / puts them back)
      if (outfitAccessoryIds.length > 0) {
        const anyWorn = countWornOutfitAccessories(outfitAccessoryIds, partStates) > 0;
        items.push({
          id: 'action-outfit-accessories',
          group: 'expressions',
          title: `${extras.outfitAccessoriesTitle}: ${anyWorn ? extras.outfitAccessoriesOff : extras.outfitAccessoriesOn}`,
          keywords:
            'outfit accessories take off remove detach strap ribbon pouch 配饰 饰品 拆下 拆掉 脱下 摘掉 戴回 飘带 腰包 衣服',
          shortcut: 'A',
          active: !anyWorn,
          icon: <Shirt className="w-4 h-4" />,
          run: onToggleOutfitAccessories,
        });
      }

      // Actions (Theme, Wireframe, Background, Snapshot, Reset, Inspector, Undo/Redo, Export)
      items.push(
        ...(onToggleHoloCard
          ? [{
              id: 'action-holo-card',
              group: 'share' as const,
              title: `${t.holoCardMode}${holoCardOpen ? ' (ON)' : ''}`,
              subtitle: t.holoCardModeTooltip,
              keywords: 'holo card 2.5d 3d lenticular foil card 全息卡 立体卡 光栅卡 闪卡 破框 镭射',
              active: holoCardOpen,
              icon: <Gem className="w-4 h-4" />,
              run: onToggleHoloCard,
            }]
          : []),
        {
          id: 'action-sar-card', group: 'share', title: SAR_CARD_COPY[locale].button,
          keywords: 'sar card 3d mp4 闪卡 卡牌 导出 镭射', subtitle: SAR_CARD_COPY[locale].hint, active: sarCardOpen,
          icon: <WandSparkles size={16} />, run: onToggleSarCard,
        },
        {
          id: 'action-share', group: 'share', title: t.shareLink, keywords: 'share link url 分享 链接',
          icon: <Link2 size={16} />, run: onCopyShareUrl,
        },
        {
          id: 'action-export-look', group: 'share', title: t.exportLook, keywords: 'export look json 保存 造型',
          icon: <Download size={16} />, run: onExportLook,
        },
        {
          id: 'action-import-look', group: 'share', title: t.importLook, keywords: 'import look json 恢复 造型',
          icon: <Upload size={16} />, run: onImportLook,
        },
        {
          id: 'action-snapshot',
          group: 'share',
          title: t.snapshot,
          keywords: 'snapshot photo picture capture 拍照 快照 截图 保存 图片 png',
          icon: <Camera className="w-4 h-4" />,
          run: onSnapshot,
        },
        ...(onCopyObsUrl
          ? [{
              id: 'action-copy-obs-url',
              group: 'share' as const,
              title: t.copyObsUrl,
              subtitle: obsSyncCount > 0 ? `${t.obsSyncing} (${obsSyncCount})` : t.obsMirrorLabel,
              keywords: 'obs stream transparent alpha browser source mirror 透明源 直播 镜像 复制链接',
              active: obsSyncCount > 0,
              icon: <Copy className="w-4 h-4" />,
              run: onCopyObsUrl,
            }]
          : []),
        {
          id: 'action-wireframe',
          group: 'edit',
          title: `${t.wireframe}${showMeshWireframe ? ' (ON)' : ''}`,
          keywords: 'wireframe mesh grid 线框 网格 透视 多边形',
          shortcut: 'W',
          active: showMeshWireframe,
          icon: <Grid3X3 className="w-4 h-4" />,
          run: () => onChangeRenderOptions({ showMeshWireframe: !showMeshWireframe }),
        },
        {
          id: 'action-theme',
          group: 'stage',
          title: t.toggleTheme,
          subtitle: theme === 'dark' ? 'Dark → Light' : 'Light → Dark',
          keywords: 'theme dark light night 暗黑 深色 夜间 浅色 明亮 主题 切换',
          shortcut: 'D',
          icon: theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />,
          run: onToggleTheme,
        },
        {
          id: 'action-bg-transparent',
          group: 'stage',
          title: `${t.switchBg}: ${getBgLabel('transparent')}`,
          keywords: 'transparent alpha hide background 隐藏背景 透明 背景 去背景 棋盘格',
          active: backgroundStyle === 'transparent',
          icon: <Layers className="w-4 h-4" />,
          run: () => onChangeRenderOptions({ backgroundStyle: 'transparent' }),
        },
        {
          id: 'action-bg-studio',
          group: 'stage',
          title: `${t.switchBg}: ${getBgLabel('studio')}`,
          keywords: 'studio grid background 网格 背景 默认背景',
          active: backgroundStyle === 'studio',
          icon: <Layers className="w-4 h-4" />,
          run: () => onChangeRenderOptions({ backgroundStyle: 'studio' }),
        },
        {
          id: 'action-bg-dark',
          group: 'stage',
          title: `${t.switchBg}: ${getBgLabel('dark')}`,
          keywords: 'dark background 暗夜 背景 深蓝',
          active: backgroundStyle === 'dark',
          icon: <Layers className="w-4 h-4" />,
          run: () => onChangeRenderOptions({ backgroundStyle: 'dark' }),
        },
        {
          id: 'action-bg-chroma',
          group: 'stage',
          title: `${t.switchBg}: ${getBgLabel('chroma')}`,
          keywords: 'chroma green screen background 绿幕 抠像 obs',
          active: backgroundStyle === 'chroma',
          icon: <Layers className="w-4 h-4" />,
          run: () => onChangeRenderOptions({ backgroundStyle: 'chroma' }),
        },
        ...(onSelectMd3Background
          ? MD3_BACKDROPS.map((item) => ({
              id: `action-bg-md3-${item.id}`,
              group: 'stage' as const,
              title: `${t.bgMd3Select} · ${t.bgColors[item.id]}`,
              keywords: `md3 material design background ${md3BackdropLabel(item)} ${item.color}`,
              active: md3BackgroundId === item.id,
              icon: <Palette className="w-4 h-4" style={{ fill: item.color }} />,
              run: () => onSelectMd3Background(item.id),
            }))
          : []),
        ...(md3BackgroundId && onRestoreBackground
          ? [
              {
                id: 'action-bg-restore',
                group: 'stage' as const,
                title: t.bgRestore,
                keywords: 'restore reset previous original background 恢复 还原 原本 原来 背景',
                icon: <RotateCcw className="w-4 h-4" />,
                run: onRestoreBackground,
              },
            ]
          : []),
        ...(onToggleCast
          ? [
              {
                id: 'action-stage-cast',
                group: 'stage' as const,
                title: STAGE_COPY[locale].castTitle,
                keywords: 'cast multi character stage together duo 同台 多人 多角色 双人 合演 舞台 一起',
                icon: <Users className="w-4 h-4" />,
                run: onToggleCast,
              },
            ]
          : []),
        ...(onToggleAccessories
          ? [
              {
                id: 'action-accessory-library',
                group: 'expressions' as const,
                title: ACCESSORY_COPY[locale].title,
                keywords: ACCESSORY_COPY[locale].paletteKeywords,
                icon: <Ribbon className="w-4 h-4" />,
                run: onToggleAccessories,
              },
            ]
          : []),
        {
          id: 'action-bg-upload',
          group: 'stage',
          title: t.uploadBg,
          keywords: 'upload custom background image 上传 背景 图片 自定义 photo',
          active: backgroundStyle === 'image',
          icon: <ImagePlus className="w-4 h-4" />,
          run: onUploadBackground,
        },
        ...(import.meta.env.HAS_DEFAULT_MUSIC ? [{
          id: 'action-music-default',
          group: 'stage' as const,
          title: t.musicDefault,
          keywords: 'music bgm audio default 音乐 背景音乐 默认',
          active: musicChoice === 'default',
          icon: <Music2 className="w-4 h-4" />,
          run: () => onChangeMusic('default'),
        }] : []),
        ...(hasCustomMusic
          ? [{
              id: 'action-music-custom',
              group: 'stage' as const,
              title: t.musicCustom,
              keywords: 'music custom 自定义 音乐',
              active: musicChoice === 'custom',
              icon: <Music2 className="w-4 h-4" />,
              run: () => onChangeMusic('custom'),
            }]
          : []),
        {
          id: 'action-music-upload',
          group: 'stage',
          title: t.musicUpload,
          keywords: 'upload music audio mp3 上传 音乐 音频',
          icon: <Music2 className="w-4 h-4" />,
          run: onUploadMusic,
        },
        {
          id: 'action-music-off',
          group: 'stage',
          title: `${t.music}: ${t.musicOff}`,
          keywords: 'mute music off 关闭 静音 音乐',
          active: musicChoice === 'off',
          icon: <Music2 className="w-4 h-4" />,
          run: () => onChangeMusic('off'),
        },
        {
          id: 'action-reset-params',
          group: 'edit',
          title: `${t.reset} (${t.tabParams})`,
          keywords: 'reset pose params 归位 重置 姿态 参数 恢复默认',
          shortcut: 'R',
          icon: <RotateCcw className="w-4 h-4" />,
          run: onResetParams,
        },
        {
          id: 'action-reset-view',
          group: 'stage',
          title: t.recenter,
          shortcut: '0',
          keywords: 'recenter fit view zoom pan 居中 视角 缩放 复位',
          icon: <Maximize2 className="w-4 h-4" />,
          run: onResetView,
        },
        {
          id: 'action-reset-layers',
          group: 'edit',
          title: extras.resetLayers,
          keywords: 'reset layers parts 恢复默认图层 重置图层 显示全部',
          icon: <Layers className="w-4 h-4" />,
          run: onResetParts,
        },
        {
          id: 'action-reset-physics',
          group: 'edit',
          title: extras.resetPhysics,
          keywords: 'reset physics 重置物理 物理 默认',
          icon: <Wind className="w-4 h-4" />,
          run: onResetPhysics,
        },
        {
          id: 'action-toggle-inspector',
          group: 'edit',
          title: inspectorOpen ? extras.collapseInspector : extras.expandInspector,
          keywords: 'inspector panel toggle 开关检查器 收起 展开 右侧面板',
          shortcut: 'I',
          icon: <PanelRight className="w-4 h-4" />,
          run: onToggleInspector,
        },
        {
          id: 'action-undo',
          group: 'edit',
          title: t.undo,
          keywords: 'undo revert 撤销 回退',
          shortcut: '⌘Z',
          icon: <Undo2 className="w-4 h-4" />,
          run: () => {
            if (canUndo) onUndo();
          },
        },
        {
          id: 'action-redo',
          group: 'edit',
          title: t.redo,
          keywords: 'redo 重做 恢复',
          shortcut: '⌘⇧Z',
          icon: <Redo2 className="w-4 h-4" />,
          run: () => {
            if (canRedo) onRedo();
          },
        },
        {
          id: 'action-export',
          group: 'share',
          title: t.exportRigJson,
          keywords: 'export rig json 导出 配置 下载',
          icon: <Download className="w-4 h-4" />,
          run: onExportRigJson,
        },
        {
          id: 'action-export-cubism',
          group: 'share',
          title: CUBISM_EXPORT_COPY[locale].buttonTitle,
          keywords: CUBISM_EXPORT_COPY[locale].paletteKeywords,
          icon: <Layers className="w-4 h-4" />,
          run: onExportCubism,
        },
        {
          id: 'action-shortcuts',
          group: 'help',
          title: extras.shortcutsTitle,
          keywords: 'shortcuts keyboard help 快捷键 帮助 键位',
          shortcut: '?',
          icon: <HelpCircle className="w-4 h-4" />,
          run: onOpenShortcuts,
        },
        {
          id: 'action-qq',
          group: 'help',
          title: t.qqSupportTitle,
          subtitle: t.qqTooltip,
          keywords: 'QQ 群 交流群 加群 社区 帮助 支持 chat community help support',
          icon: <QQLogoIcon className="size-4" />,
          run: onOpenGroup,
        },
        {
          id: 'action-wechat',
          group: 'help',
          title: t.weChatTitle,
          keywords: 'wechat weixin contact commissions paid custom Live2D SAR 闪卡 微信 好友码 二维码 付费 有偿 定制',
          icon: <MessagesSquare size={16} />,
          run: onOpenWeChat,
        },
        ...(onFeedback ? [{
          id: 'action-feedback',
          group: 'help' as const,
          title: feedbackLabel,
          keywords: 'feedback annotate region AI 建议 意见 反馈 圈选 标注 问题',
          icon: <SquareDashedMousePointer size={16} />,
          run: onFeedback,
        }] : []),
        ...(onReplayTour
          ? [{
              id: 'action-tour',
              group: 'help' as const,
              title: t.tourReplay,
              keywords: 'tour onboarding tutorial 导览 教程 新手',
              icon: <HelpCircle className="w-4 h-4" />,
              run: onReplayTour,
            }]
          : []),
        ...(onToggleChrome
          ? [{
              id: 'action-chrome',
              group: 'stage' as const,
              title: t.hideChrome,
              keywords: 'hide chrome ui controls 隐藏 控件 关闭界面 全屏',
              shortcut: 'H',
              icon: <EyeOff className="w-4 h-4" />,
              run: onToggleChrome,
            }]
          : []),
      );

      const editors: Array<[InspectorTab, string, string, React.ReactNode]> = [
        ['params', t.tabParams, 'parameters 调参 参数', <SlidersHorizontal size={16} />],
        ['parts', t.tabParts, 'layers parts 图层 部件', <Layers size={16} />],
        ['physics', t.tabPhysics, 'physics 物理', <Wind size={16} />],
        ['speech', speech.tab, 'speech TTS 说话 朗读 云端 API', <Mic size={16} />],
      ];
      items.unshift(...editors.map(([tab, title, keywords, icon]): CommandItem => ({
        id: `editor-${tab}`, group: 'edit', title, keywords, icon, run: () => onOpenEditor(tab),
      })));
      return items.filter((item) =>
        (canUndo || item.id !== 'action-undo') && (canRedo || item.id !== 'action-redo')
      );
    }, [
      onOpenGroup,
      onOpenWeChat,
      feedbackLabel,
      onFeedback,
      speech.tab,
      onOpenEditor,
      activeExpressionId,
      audioActive,
      canRedo,
      canUndo,
      characterProps,
      extras,
      getBgLabel,
      getModeLabel,
      inspectorOpen,
      locale,
      onChangeMode,
      onChangeRenderOptions,
      onUploadBackground,
      md3BackgroundId,
      onSelectMd3Background,
      onRestoreBackground,
      musicChoice,
      hasCustomMusic,
      onChangeMusic,
      onUploadMusic,
      onExportRigJson,
      onExportCubism,
      onOpenShortcuts,
      onReplayTour,
      onToggleChrome,
      onRedo,
      onResetParams,
      onResetParts,
      onResetPhysics,
      onResetView,
      onSelectExpression,
      onSnapshot,
      onExportLook, onImportLook, onCopyShareUrl, onToggleSarCard, sarCardOpen,
      onCopyObsUrl,
      obsSyncCount,
      holoCardOpen,
      onToggleHoloCard,
      onStartPrivacyTracking,
      onToggleAllProps,
      onToggleOutfitAccessories,
      outfitAccessoryIds,
      onToggleAudioLipSync,
      onToggleInspector,
      onToggleProp,
      onToggleTheme,
      onUndo,
      partStates,
      backgroundStyle,
      onToggleCast,
      onToggleAccessories,
      showMeshWireframe,
      t,
      theme,
      trackingMode,
    ]);

    const parameterCommands = useMemo(() => filterParamDefinitionsForCapabilities(null, capabilities)
      .map((def): CommandItem => ({
        id: `param-${def.id}`,
        group: 'edit',
        title: t.paramLabels[def.id] ?? def.label,
        subtitle: `${t.paramGroups[def.group]} · ${def.id}`,
        keywords: `${def.labelZh} ${def.label} ${t.tabParams}`,
        icon: <SlidersHorizontal size={16} />,
        run: () => onOpenEditor('params', def),
      })), [capabilities, onOpenEditor, t]);

    const filtered = useMemo(
      () => findCommands(commands, parameterCommands, tab, query),
      [commands, parameterCommands, tab, query],
    );

    const changeTab = (next: CommandTab) => {
      setTab(next);
      setSelectedIndex(0);
    };
    const changeQuery = (value: string) => {
      setQuery(value);
      setSelectedIndex(0);
    };

    useLayoutEffect(() => {
      const list = listRef.current;
      if (list) list.scrollTop = 0;
      dialog.current?.querySelector('[role="tab"][aria-selected="true"]')
        ?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    }, [tab, query, dialog]);

    useLayoutEffect(() => {
      listRef.current?.querySelector(`[data-cmd-idx="${selectedIndex}"]`)
        ?.scrollIntoView({ block: 'nearest' });
    }, [selectedIndex]);

    const executeItem = (item: CommandItem | undefined) => {
      if (!item) return;
      onClose();
      item.run();
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
      if (e.nativeEvent.isComposing || e.keyCode === 229 || e.target !== inputRef.current) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        setSelectedIndex((i) => (filtered.length ? (i + 1) % filtered.length : 0));
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        setSelectedIndex((i) =>
          filtered.length ? (i - 1 + filtered.length) % filtered.length : 0
        );
      } else if (e.key === 'Enter') {
        e.preventDefault();
        executeItem(filtered[selectedIndex]);
      }
    };

    return (
      <dialog
        ref={dialog}
        aria-label={t.commandPalette}
        onCancel={onClose}
        className="studio-keyboard-dialog items-start pt-[min(10dvh,96px)] px-3"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div
          className="w-full max-w-[540px] rounded-[22px] hig-material-elevated overflow-hidden flex flex-col palette-enter"
          style={{ maxHeight: 'min(78dvh, 740px)' }}
          onKeyDown={handleKeyDown}
        >
          {/* Search Header */}
          <div
            className="pl-4 pr-1.5 sm:pr-3 h-13 border-b flex items-center gap-1.5 sm:gap-2.5 shrink-0"
            style={{ borderColor: 'var(--hig-separator)' }}
          >
            <Search className="w-4 h-4 text-[var(--md-sys-color-primary)] shrink-0" />
            <input
              ref={inputRef}
              role="combobox"
              aria-controls="studio-command-results"
              aria-autocomplete="list"
              aria-expanded
              aria-activedescendant={filtered[selectedIndex] ? `studio-command-${selectedIndex}` : undefined}
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              type="text"
              value={query}
              onChange={(e) => changeQuery(e.target.value)}
              placeholder={t.commandSearchPlaceholder}
              aria-label={t.commandSearchPlaceholder}
              className="min-w-0 flex-1 bg-transparent text-base sm:text-[13.5px] font-medium outline-none placeholder:text-[var(--md-sys-color-on-surface-variant)]"
              style={{ color: 'var(--md-sys-color-on-surface)' }}
            />
            {query && (
              <button
                type="button"
                onClick={() => { changeQuery(''); inputRef.current?.focus(); }}
                aria-label={extras.clearSearch}
                className="size-11 shrink-0 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              >
                <X className="w-3.5 h-3.5 text-[var(--md-sys-color-on-surface-variant)]" />
              </button>
            )}
            <button type="button" aria-label={t.closePanel} onClick={onClose}
              className="grid size-11 shrink-0 place-items-center rounded-full cursor-pointer">
              <span className="hidden lg:block"><kbd className="studio-kbd">ESC</kbd></span>
              <X size={18} className="lg:hidden" />
            </button>
          </div>

          <div role="tablist" aria-label={t.commandPalette} className="command-tabs">
            {COMMAND_TABS.map((id) => (
              <button
                key={id}
                type="button"
                id={`command-tab-${id}`}
                role="tab"
                aria-selected={id === tab}
                aria-controls="command-panel"
                tabIndex={id === tab ? 0 : -1}
                onClick={() => changeTab(id)}
                onKeyDown={(event) => {
                  if (event.key === 'ArrowDown') {
                    event.preventDefault();
                    inputRef.current?.focus();
                    return;
                  }
                  const next = nextCommandTab(id, event.key);
                  if (!next) return;
                  event.preventDefault();
                  changeTab(next);
                  dialog.current?.querySelector<HTMLButtonElement>(`#command-tab-${next}`)?.focus();
                }}
              >
                {t.commandGroup[id]}
              </button>
            ))}
          </div>

          <div ref={listRef} role="tabpanel" id="command-panel" aria-labelledby={`command-tab-${tab}`}
            className="min-h-0 overflow-y-auto overscroll-contain studio-scroll p-2">
            {filtered.length === 0 && (
              <div role="status" className="py-4 text-center text-[13px] text-[var(--md-sys-color-on-surface-variant)]">
                {t.commandEmpty}
                {tab !== 'all' && (
                  <button type="button" className="mx-auto mt-2 block h-11 rounded-full px-4 text-[var(--md-sys-color-primary)] cursor-pointer"
                    onClick={() => { changeTab('all'); inputRef.current?.focus(); }}>
                    {t.commandAllResults}
                  </button>
                )}
              </div>
            )}
            <div id="studio-command-results" role="listbox" aria-label={t.commandPalette} className="flex flex-col gap-0.5">
              {filtered.map((item, idx) => {
                const selected = idx === selectedIndex;
                const prevGroup = idx > 0 ? filtered[idx - 1].group : null;
                const showGroupLabel = tab === 'all' && !query.trim() && item.group !== prevGroup;

                return (
                  <React.Fragment key={item.id}>
                    {showGroupLabel && (
                      <div className="px-2.5 pt-2 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-[var(--md-sys-color-on-surface-variant)]">
                        {t.commandGroup[item.group]}
                      </div>
                    )}
                    <button
                      type="button"
                      data-cmd-idx={idx}
                      data-command={item.id}
                      id={`studio-command-${idx}`}
                      role="option"
                      tabIndex={-1}
                      aria-selected={selected}
                      onMouseMove={() => setSelectedIndex(idx)}
                      onClick={() => executeItem(item)}
                      className="w-full px-3 py-2 rounded-[12px] flex items-center justify-between gap-2.5 text-left cursor-pointer transition-colors"
                      style={{
                        background: selected
                          ? 'var(--md-sys-color-primary-container)'
                          : 'transparent',
                        color: selected
                          ? 'var(--md-sys-color-on-primary-container)'
                          : 'var(--md-sys-color-on-surface)',
                      }}
                    >
                      <div className="flex items-center gap-2.5 min-w-0">
                        <span className="w-6 h-6 flex items-center justify-center shrink-0 opacity-85">
                          {item.icon}
                        </span>
                        <div className="min-w-0">
                          <div className="text-[13px] font-medium flex items-center gap-1.5">
                            <span className="break-words">{item.title}</span>
                            {item.active && (
                              <span
                                className="text-[10px] shrink-0 px-1.5 py-0.2 rounded-full font-semibold"
                                style={{
                                  background: 'var(--md-sys-color-secondary-container)',
                                  color: 'var(--md-sys-color-on-secondary-container)',
                                }}
                              >
                                {t.characterActive}
                              </span>
                            )}
                          </div>
                          {item.subtitle && (
                            <div className="text-[11px] truncate opacity-75">{item.subtitle}</div>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {item.shortcut && <kbd className="studio-kbd">{item.shortcut}</kbd>}
                        {selected && <CornerDownLeft className="w-3.5 h-3.5 opacity-75" />}
                      </div>
                    </button>
                  </React.Fragment>
                );
              })}
            </div>
          </div>

          {/* Footer hint */}
          <div
            className="shrink-0 px-4 py-2 border-t hidden lg:flex items-center justify-between text-[11px] text-[var(--md-sys-color-on-surface-variant)]"
            style={{ borderColor: 'var(--hig-separator)' }}
          >
            <span>↑ ↓ &nbsp; Enter</span>
            <span>{t.commandNavigation}</span>
          </div>
        </div>
      </dialog>
    );
  }
);
