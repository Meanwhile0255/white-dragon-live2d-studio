import type { Locale } from '../i18n/translations';
import type { PluginPermission } from './packageProtocol';

export interface ExtensionHubCopy {
  title: string;
  close: string;
  tabRepo: string;
  tabWearing: string;
  tabInstalled: string;
  disclaimerTitle: string;
  disclaimerBody: string;
  repoPlaceholder: string;
  repoLoad: string;
  repoLoading: string;
  repoLoadTemplate: string;
  repoUseTemplate: string;
  sectionCharacters: string;
  sectionAccessories: string;
  sectionPlugins: string;
  useCharacter: string;
  activeCharacter: string;
  addToStage: string;
  wear: string;
  wearing: string;
  takeOff: string;
  pluginDeclarativeBadge: string;
  pluginSandboxBadge: string;
  pluginActiveBadge: string;
  pluginPendingBadge: string;
  enablePlugin: string;
  disablePlugin: string;
  trustAndRun: string;
  stopPlugin: string;
  viewSource: string;
  triggerExpression: string;
  playMotion: string;
  stopMotion: string;
  applyTheme: string;
  clearTheme: string;
  shareHint: (specs: string) => string;
  installedEmpty: string;
  removeRepo: string;
  consentTitle: string;
  consentWarning: string;
  consentPermissions: string;
  consentNoPermissions: string;
  consentCancel: string;
  consentConfirm: string;
  widgetBadge: string;
  widgetMinimize: string;
  widgetExpand: string;
  widgetStop: string;
  permissions: Record<PluginPermission, string>;
}

const ZH_CN: ExtensionHubCopy = {
  title: '扩展中心（角色 / 配饰 / 插件）',
  close: '关闭',
  tabRepo: 'GitHub 仓库',
  tabWearing: '配饰 & 本地',
  tabInstalled: '已加载',
  disclaimerTitle: '第三方内容免责声明',
  disclaimerBody:
    '第三方 GitHub 仓库的角色、配饰与插件均由各自作者托管与维护，本项目不对第三方仓库内容负责。沙箱脚本插件默认暂停，仅在你明确授权后在隔离沙箱内运行。',
  repoPlaceholder: 'owner/repo 或 GitHub 仓库链接',
  repoLoad: '加载',
  repoLoading: '加载中…',
  repoLoadTemplate: '加载官方全能模板',
  repoUseTemplate: '使用模板创建仓库',
  sectionCharacters: '全量 Live2D 角色',
  sectionAccessories: '配饰挂件',
  sectionPlugins: '扩展小插件',
  useCharacter: '切换为主角',
  activeCharacter: '当前主角',
  addToStage: '加入舞台',
  wear: '戴上',
  wearing: '已佩戴',
  takeOff: '摘下',
  pluginDeclarativeBadge: '声明式 · 安全',
  pluginSandboxBadge: '沙箱脚本',
  pluginActiveBadge: '运行中',
  pluginPendingBadge: '待授权',
  enablePlugin: '启用',
  disablePlugin: '停用',
  trustAndRun: '信任并运行',
  stopPlugin: '停止',
  viewSource: '查看源码',
  triggerExpression: '触发表情',
  playMotion: '播放动作',
  stopMotion: '停止动作',
  applyTheme: '应用背景',
  clearTheme: '恢复默认',
  shareHint: (specs) => `分享链接将自动附带 ?pkg=${specs}`,
  installedEmpty: '尚未加载第三方 GitHub 仓库。输入 owner/repo 或点击上方「加载官方全能模板」即可体验。',
  removeRepo: '卸载仓库',
  consentTitle: '授权运行第三方沙箱插件',
  consentWarning:
    '该插件包含第三方脚本代码，将在无同源权限、禁止外联网络的严格沙箱 iframe 中运行。请确认你信任此仓库作者后再继续。',
  consentPermissions: '该插件申请以下 Studio 能力权限：',
  consentNoPermissions: '该插件未申请任何 Studio 控制权限。',
  consentCancel: '取消',
  consentConfirm: '我了解风险，信任并运行',
  widgetBadge: '第三方沙箱插件',
  widgetMinimize: '收起',
  widgetExpand: '展开',
  widgetStop: '停止插件',
  permissions: {
    'params:read': '读取 Live2D 参数快照（不含摄像头画面）',
    'params:write': '写入受限范围内的 Live2D 姿态/表情参数',
    'expressions:trigger': '触发角色内置或扩展表情预设',
    'timeline:play': '播放关键帧动作时间轴',
    'ui:widget': '在画面角落显示可折叠的小挂件卡片',
    'storage:scoped': '在插件专属隔离空间保存少量配置（上限 64 KB）',
  },
};

const ZH_TW: ExtensionHubCopy = {
  ...ZH_CN,
  title: '擴充中心（角色 / 飾品 / 外掛）',
  close: '關閉',
  tabRepo: 'GitHub 倉庫',
  tabWearing: '飾品 & 本地',
  tabInstalled: '已載入',
  disclaimerTitle: '第三方內容免責聲明',
  disclaimerBody:
    '第三方 GitHub 倉庫的角色、飾品與外掛均由各自作者託管維護，本專案不對第三方內容負責。沙箱腳本外掛預設暫停，僅在您明確授權後於隔離沙箱內執行。',
  repoPlaceholder: 'owner/repo 或 GitHub 倉庫連結',
  repoLoad: '載入',
  repoLoading: '載入中…',
  repoLoadTemplate: '載入官方全能範本',
  repoUseTemplate: '使用範本建立倉庫',
  sectionCharacters: '全量 Live2D 角色',
  sectionAccessories: '飾品掛件',
  sectionPlugins: '擴充小外掛',
  useCharacter: '切換為主角',
  activeCharacter: '目前主角',
  addToStage: '加入舞台',
  pluginDeclarativeBadge: '宣告式 · 安全',
  pluginSandboxBadge: '沙箱腳本',
  pluginActiveBadge: '執行中',
  pluginPendingBadge: '待授權',
  enablePlugin: '啟用',
  disablePlugin: '停用',
  trustAndRun: '信任並執行',
  stopPlugin: '停止',
  viewSource: '檢視原始碼',
  consentTitle: '授權執行第三方沙箱外掛',
  consentConfirm: '我了解風險，信任並執行',
  widgetBadge: '第三方沙箱外掛',
};

const EN: ExtensionHubCopy = {
  title: 'Extensions (Characters / Accessories / Plugins)',
  close: 'Close',
  tabRepo: 'GitHub Repo',
  tabWearing: 'Accessories',
  tabInstalled: 'Installed',
  disclaimerTitle: 'Third-Party Content Notice',
  disclaimerBody:
    'Third-party GitHub characters, accessories, and plugins are hosted and maintained by their authors. LangCore Live2D Studio is not responsible for third-party content. Sandboxed script plugins stay paused until you explicitly approve them.',
  repoPlaceholder: 'owner/repo or GitHub repository URL',
  repoLoad: 'Load',
  repoLoading: 'Loading…',
  repoLoadTemplate: 'Load official 3-in-1 template',
  repoUseTemplate: 'Create repo from template',
  sectionCharacters: 'Full Live2D Characters',
  sectionAccessories: 'Accessories',
  sectionPlugins: 'Plugins & Add-ons',
  useCharacter: 'Set as Main',
  activeCharacter: 'Active Main',
  addToStage: 'Add to Stage',
  wear: 'Wear',
  wearing: 'Wearing',
  takeOff: 'Take off',
  pluginDeclarativeBadge: 'Declarative · Safe',
  pluginSandboxBadge: 'Sandboxed JS',
  pluginActiveBadge: 'Running',
  pluginPendingBadge: 'Approval needed',
  enablePlugin: 'Enable',
  disablePlugin: 'Disable',
  trustAndRun: 'Trust & Run',
  stopPlugin: 'Stop',
  viewSource: 'View source',
  triggerExpression: 'Expression',
  playMotion: 'Play Motion',
  stopMotion: 'Stop Motion',
  applyTheme: 'Apply Theme',
  clearTheme: 'Reset Theme',
  shareHint: (specs) => `Share links automatically include ?pkg=${specs}`,
  installedEmpty: 'No third-party GitHub repositories loaded yet. Enter owner/repo or click "Load official 3-in-1 template".',
  removeRepo: 'Unload Repo',
  consentTitle: 'Approve Third-Party Sandboxed Plugin',
  consentWarning:
    'This plugin runs third-party code inside an isolated sandboxed iframe (no same-origin access, outbound network blocked by CSP). Only approve repositories you trust.',
  consentPermissions: 'Requested Studio capabilities:',
  consentNoPermissions: 'This plugin requests no Studio control permissions.',
  consentCancel: 'Cancel',
  consentConfirm: 'I understand — Trust & Run',
  widgetBadge: '3rd-party sandbox plugin',
  widgetMinimize: 'Minimize',
  widgetExpand: 'Expand',
  widgetStop: 'Stop plugin',
  permissions: {
    'params:read': 'Read Live2D parameter snapshots (never webcam video)',
    'params:write': 'Write bounded Live2D pose/expression parameters',
    'expressions:trigger': 'Trigger built-in or plugin expression presets',
    'timeline:play': 'Play keyframe motion timelines',
    'ui:widget': 'Display a collapsible corner widget card',
    'storage:scoped': 'Store small plugin-scoped settings (up to 64 KB)',
  },
};

const JA: ExtensionHubCopy = {
  ...EN,
  title: '拡張センター（キャラ / アクセ / プラグイン）',
  close: '閉じる',
  tabRepo: 'GitHub リポジトリ',
  tabWearing: 'アクセ & ローカル',
  tabInstalled: '読込済み',
  disclaimerTitle: 'サードパーティ免責事項',
  disclaimerBody:
    'サードパーティ GitHub リポジトリのキャラクター・アクセサリー・プラグインは各作者が管理しています。本プロジェクトは第三者コンテンツについて責任を負いません。サンドボックススクリプトは明示的な承認後にのみ実行されます。',
  repoLoad: '読込',
  repoLoading: '読込中…',
  repoLoadTemplate: '公式テンプレートを読み込む',
  repoUseTemplate: 'テンプレートから作成',
  sectionCharacters: 'フル Live2D キャラクター',
  sectionAccessories: 'アクセサリー',
  sectionPlugins: 'プラグイン',
  trustAndRun: '信頼して実行',
  consentTitle: 'サードパーティプラグインの実行承認',
  consentCancel: 'キャンセル',
  consentConfirm: '理解しました・信頼して実行',
};

const KO: ExtensionHubCopy = {
  ...EN,
  title: '확장 센터 (캐릭터 / 액세서리 / 플러그인)',
  close: '닫기',
  tabRepo: 'GitHub 저장소',
  tabWearing: '액세서리 & 로컬',
  tabInstalled: '로드됨',
  disclaimerTitle: '서드파티 콘텐츠 면책 고지',
  disclaimerBody:
    '서드파티 GitHub 저장소의 캐릭터, 액세서리 및 플러그인은 각 작성자가 호스팅하고 관리합니다. 본 프로젝트는 서드파티 콘텐츠에 책임을 지지 않습니다. 샌드박스 스크립트는 명시적 승인 후에만 실행됩니다.',
  repoLoad: '불러오기',
  repoLoading: '불러오는 중…',
  repoLoadTemplate: '공식 3-in-1 템플릿 불러오기',
  repoUseTemplate: '템플릿으로 저장소 만들기',
  sectionCharacters: '풀 Live2D 캐릭터',
  sectionAccessories: '액세서리',
  sectionPlugins: '플러그인',
  trustAndRun: '신뢰 및 실행',
  consentTitle: '서드파티 샌드박스 플러그인 실행 승인',
  consentCancel: '취소',
  consentConfirm: '이해했습니다 · 신뢰 및 실행',
};

export const EXTENSION_HUB_COPY: Record<Locale, ExtensionHubCopy> = {
  'zh-CN': ZH_CN,
  'zh-TW': ZH_TW,
  en: EN,
  ja: JA,
  ko: KO,
};
