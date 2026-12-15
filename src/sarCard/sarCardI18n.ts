import type { PackLocale } from '../characters/types';

export interface SarCardCopy {
  button: string;
  tooltip: string;
  title: string;
  close: string;
  solo: string;
  unsolo: string;
  controls: string;
  reset: string;
  craft: string;
  crafts: [string, string, string, string, string];
  backdrop: string;
  backdrops: [string, string, string];
  sliders: { holo: string; glass: string; sand: string; depth: string; angle: string; motion: string; speed: string };
  hint: string;
  play: string;
  pause: string;
  progress: string;
  loop: (s: string) => string;
  loading: string;
  exportVideo: string;
  preparing: string;
  rendering: (pct: number) => string;
  muxing: string;
  preview: string;
  download: (ext: string) => string;
  noEncoder: string;
  failed: (msg: string) => string;
  initFailed: (msg: string) => string;
  canvasLabel: string;
}

export const SAR_CARD_COPY: Record<PackLocale, SarCardCopy> = {
  'zh-CN': {
    button: 'SAR 闪卡',
    tooltip: '语核酱 SAR 立体闪卡：3D 镭射卡面，可拖出人物，可导出 MP4',
    title: '语核酱 · SAR 立体闪卡',
    close: '关闭',
    solo: '纯净预览',
    unsolo: '返回调节',
    controls: '动效调节',
    reset: '重置',
    craft: '闪卡工艺',
    crafts: ['棱镜流沙', '星芒', '碎冰', '金箔', '水晶'],
    backdrop: '衬底',
    backdrops: ['影棚', '黑曜', '画廊'],
    sliders: { holo: '镭射强度', glass: '扫光亮度', sand: '流沙星点', depth: '立体深度', angle: '倾斜幅度', motion: '人物动作', speed: '播放速度' },
    hint: '移动指针倾斜 · 按住拖出人物 · 轻点眨眼',
    play: '播放',
    pause: '暂停',
    progress: '播放进度',
    loop: (s) => `一轮 ${s} 秒`,
    loading: '正在载入模型',
    exportVideo: '生成预览视频',
    preparing: '准备渲染…',
    rendering: (p) => `生成中 ${p}%`,
    muxing: '正在封装视频…',
    preview: '视频预览',
    download: (e) => `下载 ${e}`,
    noEncoder: '浏览器不支持本地视频编码，请使用桌面版 Chrome 或 Edge。',
    failed: (m) => `生成失败：${m}`,
    initFailed: (m) => `初始化失败：${m}`,
    canvasLabel: '语核酱立体闪卡，移动指针倾斜，按住拖动把人物拉出卡面，轻点眨眼',
  },
  'zh-TW': {
    button: 'SAR 閃卡',
    tooltip: '語核醬 SAR 立體閃卡：3D 鐳射卡面，可拖出人物，可匯出 MP4',
    title: '語核醬 · SAR 立體閃卡',
    close: '關閉',
    solo: '純淨預覽',
    unsolo: '返回調節',
    controls: '動效調節',
    reset: '重置',
    craft: '閃卡工藝',
    crafts: ['稜鏡流沙', '星芒', '碎冰', '金箔', '水晶'],
    backdrop: '襯底',
    backdrops: ['影棚', '黑曜', '畫廊'],
    sliders: { holo: '鐳射強度', glass: '掃光亮度', sand: '流沙星點', depth: '立體深度', angle: '傾斜幅度', motion: '人物動作', speed: '播放速度' },
    hint: '移動指標傾斜 · 按住拖出人物 · 輕點眨眼',
    play: '播放',
    pause: '暫停',
    progress: '播放進度',
    loop: (s) => `一輪 ${s} 秒`,
    loading: '正在載入模型',
    exportVideo: '生成預覽影片',
    preparing: '準備算繪…',
    rendering: (p) => `生成中 ${p}%`,
    muxing: '正在封裝影片…',
    preview: '影片預覽',
    download: (e) => `下載 ${e}`,
    noEncoder: '瀏覽器不支援本機影片編碼，請使用桌面版 Chrome 或 Edge。',
    failed: (m) => `生成失敗：${m}`,
    initFailed: (m) => `初始化失敗：${m}`,
    canvasLabel: '語核醬立體閃卡，移動指標傾斜，按住拖曳把人物拉出卡面，輕點眨眼',
  },
  en: {
    button: 'SAR Card',
    tooltip: 'LangCore SAR 3D card: holographic card, drag her out, export MP4',
    title: 'LangCore · SAR 3D Card',
    close: 'Close',
    solo: 'Clean view',
    unsolo: 'Show controls',
    controls: 'Effects',
    reset: 'Reset',
    craft: 'Finish',
    crafts: ['Prism sand', 'Starburst', 'Cracked ice', 'Gold foil', 'Crystal'],
    backdrop: 'Backdrop',
    backdrops: ['Studio', 'Obsidian', 'Gallery'],
    sliders: { holo: 'Holo', glass: 'Sheen', sand: 'Glitter', depth: 'Depth', angle: 'Tilt', motion: 'Motion', speed: 'Speed' },
    hint: 'Move to tilt · Hold and drag to pull her out · Tap to wink',
    play: 'Play',
    pause: 'Pause',
    progress: 'Progress',
    loop: (s) => `Loop ${s} s`,
    loading: 'Loading model',
    exportVideo: 'Export preview video',
    preparing: 'Preparing…',
    rendering: (p) => `Rendering ${p}%`,
    muxing: 'Packaging video…',
    preview: 'Video preview',
    download: (e) => `Download ${e}`,
    noEncoder: 'This browser cannot encode video locally. Use desktop Chrome or Edge.',
    failed: (m) => `Export failed: ${m}`,
    initFailed: (m) => `Could not start: ${m}`,
    canvasLabel: 'LangCore 3D card. Move to tilt, hold and drag to pull her out, tap to wink',
  },
  ja: {
    button: 'SAR カード',
    tooltip: '語核ちゃん SAR 立体カード：3D ホロ仕様、キャラを引き出せる、MP4 書き出し',
    title: '語核ちゃん · SAR 立体カード',
    close: '閉じる',
    solo: 'クリーン表示',
    unsolo: '調整に戻る',
    controls: 'エフェクト',
    reset: 'リセット',
    craft: '加工',
    crafts: ['プリズム砂', 'スター', 'クラックアイス', '金箔', 'クリスタル'],
    backdrop: '背景',
    backdrops: ['スタジオ', 'オブシディアン', 'ギャラリー'],
    sliders: { holo: 'ホロ強度', glass: '光沢', sand: 'ラメ', depth: '立体感', angle: '傾き', motion: 'モーション', speed: '速度' },
    hint: 'ポインターで傾ける · 押したままドラッグで引き出す · タップでウインク',
    play: '再生',
    pause: '一時停止',
    progress: '再生位置',
    loop: (s) => `1 ループ ${s} 秒`,
    loading: 'モデルを読み込み中',
    exportVideo: 'プレビュー動画を書き出す',
    preparing: '準備中…',
    rendering: (p) => `書き出し中 ${p}%`,
    muxing: '動画をまとめています…',
    preview: '動画プレビュー',
    download: (e) => `${e} をダウンロード`,
    noEncoder: 'このブラウザーは動画エンコードに対応していません。デスクトップ版 Chrome か Edge を使ってください。',
    failed: (m) => `書き出し失敗：${m}`,
    initFailed: (m) => `起動できません：${m}`,
    canvasLabel: '語核ちゃん立体カード。ポインターで傾け、押したままドラッグで引き出し、タップでウインク',
  },
  ko: {
    button: 'SAR 카드',
    tooltip: '랑코어 SAR 입체 카드: 3D 홀로 카드, 캐릭터 끌어내기, MP4 내보내기',
    title: '랑코어 · SAR 입체 카드',
    close: '닫기',
    solo: '깔끔하게 보기',
    unsolo: '조절로 돌아가기',
    controls: '효과 조절',
    reset: '초기화',
    craft: '가공',
    crafts: ['프리즘 샌드', '스타버스트', '크랙 아이스', '금박', '크리스털'],
    backdrop: '배경',
    backdrops: ['스튜디오', '흑요석', '갤러리'],
    sliders: { holo: '홀로 강도', glass: '광택', sand: '글리터', depth: '입체감', angle: '기울기', motion: '캐릭터 동작', speed: '속도' },
    hint: '포인터로 기울이기 · 누른 채 드래그해 끌어내기 · 탭하면 윙크',
    play: '재생',
    pause: '일시정지',
    progress: '재생 위치',
    loop: (s) => `한 바퀴 ${s}초`,
    loading: '모델 불러오는 중',
    exportVideo: '미리보기 영상 만들기',
    preparing: '준비 중…',
    rendering: (p) => `렌더링 ${p}%`,
    muxing: '영상 묶는 중…',
    preview: '영상 미리보기',
    download: (e) => `${e} 다운로드`,
    noEncoder: '이 브라우저는 영상 인코딩을 지원하지 않습니다. 데스크톱 Chrome 또는 Edge를 사용하세요.',
    failed: (m) => `내보내기 실패: ${m}`,
    initFailed: (m) => `시작할 수 없음: ${m}`,
    canvasLabel: '랑코어 입체 카드. 포인터로 기울이고, 누른 채 드래그해 끌어내고, 탭하면 윙크',
  },
};
