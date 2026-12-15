import { useRef } from 'react';
import { CircleHelp, X } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import './cardStudio.css';

const guides = {
  'zh-CN': [
    '制卡指南',
    '拖动卡面查看景深。切换平面卡或立体砖，在「样式」选择背景、卡框或导入图层。',
    '从闪卡库选择卡面和特效。在「使用中」编辑或保存整卡，在「上传」导入图片或卡片文件。',
    '调节滑杆并预览，满意后导出。',
    '关闭',
  ],
  'zh-TW': [
    '製卡指南',
    '拖曳卡面查看景深。切換平面卡或立體磚，在「樣式」選擇背景、卡框或匯入圖層。',
    '從閃卡庫選擇卡面和特效。在「使用中」編輯或儲存整卡，在「上傳」匯入圖片或卡片檔。',
    '調整滑桿並預覽，滿意後匯出。',
    '關閉',
  ],
  en: [
    'Card guide',
    'Drag to preview depth. Choose a flat card or slab, then open Style to change the frame, background or layers.',
    'Pick art and effects from the library. Edit or save the current card under In use. Import art or card files under Upload.',
    'Adjust the sliders and preview before exporting.',
    'Close',
  ],
  ja: [
    'カードガイド',
    'ドラッグして奥行きを確認。平面カードか立体ブロックを選び、スタイルで背景と枠を変更したり、レイヤーを読み込めます。',
    'ライブラリで絵柄と効果を選び、使用中のカードを編集して保存します。アップロードから画像やカードを読み込めます。',
    'スライダーで調整し、プレビューしてから書き出します。',
    '閉じる',
  ],
  ko: [
    '카드 가이드',
    '드래그해 깊이를 확인하세요. 평면 카드나 입체 블록을 고른 뒤 스타일에서 배경과 테두리를 바꾸거나 레이어를 가져오세요.',
    '보관함에서 그림과 효과를 고르세요. 사용 중인 카드를 편집하고 저장하거나 업로드에서 이미지와 카드 파일을 가져올 수 있습니다.',
    '슬라이더로 조정하고 미리 본 뒤 내보내세요.',
    '닫기',
  ],
};

export function CardGuide({ sar = false }: { sar?: boolean }) {
  const { locale } = useI18n();
  const [title, holoText, sarText, adjust, close] = guides[locale];
  const ref = useRef<HTMLDialogElement>(null);
  return (
    <>
      <button
        type="button"
        className="card-guide-button"
        aria-label={title}
        title={title}
        aria-haspopup="dialog"
        onClick={() => ref.current?.showModal()}
      >
        <CircleHelp size={20} />
      </button>
      <dialog
        className="card-guide"
        ref={ref}
        aria-label={title}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            ref.current?.close();
          }
        }}
        onClick={(e) => {
          if (e.target === e.currentTarget) ref.current?.close();
        }}
      >
        <header>
          <strong>{title}</strong>
          <button type="button" aria-label={close} onClick={() => ref.current?.close()}>
            <X size={20} />
          </button>
        </header>
        <p>{sar ? sarText : holoText}</p>
        <p>
          {adjust} <b>{sar ? 'MP4 / WebM' : 'HTML'}</b>
        </p>
      </dialog>
    </>
  );
}
