import type { Locale } from '../i18n/translations.tsx';
import type { AccessoryAnchor } from './accessoryProtocol.ts';

export interface AccessoryCopy {
  button: string;
  title: string;
  paletteKeywords: string;
  tabLocal: string;
  repoLoadFailed: string;
  limitReached: string;
  expired: string;
  wearingEmpty: string;
  anchors: Record<AccessoryAnchor, string>;
  posX: string;
  posY: string;
  size: string;
  localPick: string;
  localInvalid: string;
}

export const ACCESSORY_COPY: Record<Locale, AccessoryCopy> = {
  'zh-CN': {
    button: '配饰库',
    title: '自定义配饰（GitHub 仓库 / 本地）',
    paletteKeywords: 'accessories配饰挂件github仓库repo试戴',
    tabLocal: '本地试戴',
    repoLoadFailed: '加载失败：{msg}',
    limitReached: '最多同时佩戴 {max} 个配饰',
    expired: '部分失效的外部配饰已自动移除',
    wearingEmpty: '当前未佩戴自定义配饰。可从 GitHub 仓库或本地 PNG 添加。',
    anchors: { head: '头部', body: '身体', float: '悬浮' },
    posX: '水平位置',
    posY: '垂直位置',
    size: '大小',
    localPick: '选择透明 PNG',
    localInvalid: '请选择有效的透明 PNG 图片（建议 ≤ 512px）',
  },
  'zh-TW': {
    button: '配飾庫',
    title: '自訂配飾（GitHub 倉庫 / 本地）',
    paletteKeywords: 'accessories配飾掛件github倉庫repo試戴',
    tabLocal: '本地試戴',
    repoLoadFailed: '載入失敗：{msg}',
    limitReached: '最多同時佩戴 {max} 個配飾',
    expired: '部分失效的外部配飾已自動移除',
    wearingEmpty: '目前未佩戴自訂配飾。可從 GitHub 倉庫或本地 PNG 新增。',
    anchors: { head: '頭部', body: '身體', float: '懸浮' },
    posX: '水平位置',
    posY: '垂直位置',
    size: '大小',
    localPick: '選擇透明 PNG',
    localInvalid: '請選擇有效的透明 PNG 圖片（建議 ≤ 512px）',
  },
  en: {
    button: 'Accessories',
    title: 'Custom Accessories (GitHub Repo / Local)',
    paletteKeywords: 'accessories github repo custom hat badge prop try-on',
    tabLocal: 'Local PNG',
    repoLoadFailed: 'Load failed: {msg}',
    limitReached: 'You can wear up to {max} accessories at once',
    expired: 'Removed unreachable third-party accessories',
    wearingEmpty: 'No custom accessories worn yet. Load from a GitHub repo or try a local PNG.',
    anchors: { head: 'Head', body: 'Body', float: 'Float' },
    posX: 'Horizontal',
    posY: 'Vertical',
    size: 'Size',
    localPick: 'Choose PNG',
    localInvalid: 'Please select a valid transparent PNG image (recommended ≤ 512px)',
  },
  ja: {
    button: 'アクセサリ',
    title: 'カスタムアクセサリ（GitHub / ローカル）',
    paletteKeywords: 'accessoriesアクセサリgithubリポジトリ試着',
    tabLocal: 'ローカル',
    repoLoadFailed: '読込失敗：{msg}',
    limitReached: '同時に装着できるのは最大 {max} 個です',
    expired: '読み込めない外部アクセサリを外しました',
    wearingEmpty: 'カスタムアクセサリは未装着です。GitHub またはローカル PNG から追加できます。',
    anchors: { head: '頭', body: '体', float: '浮遊' },
    posX: '左右',
    posY: '上下',
    size: 'サイズ',
    localPick: 'PNG を選択',
    localInvalid: '有効な透過 PNG 画像を選択してください（推奨 ≤ 512px）',
  },
  ko: {
    button: '액세서리',
    title: '커스텀 액세서리 (GitHub / 로컬)',
    paletteKeywords: 'accessories액세서리github저장소소품',
    tabLocal: '로컬 PNG',
    repoLoadFailed: '불러오기 실패: {msg}',
    limitReached: '최대 {max}개까지 동시에 착용할 수 있습니다',
    expired: '접근할 수 없는 외부 액세서리를 제거했습니다',
    wearingEmpty: '착용 중인 커스텀 액세서리가 없습니다. GitHub 저장소나 로컬 PNG에서 추가하세요.',
    anchors: { head: '머리', body: '몸', float: '부유' },
    posX: '가로',
    posY: '세로',
    size: '크기',
    localPick: 'PNG 선택',
    localInvalid: '유효한 투명 PNG 이미지를 선택해 주세요(권장 ≤ 512px)',
  },
};
