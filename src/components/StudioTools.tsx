import { copyTextToClipboard, selectCopyField } from '../utils/clipboard';
import { useRef, useState, type ReactNode } from 'react';
import { useModalDialog } from '../hooks/useModalDialog';
import {
  Camera, Check, ChevronDown, CircleHelp, Copy, Download, ExternalLink, EyeOff, Grid3X3, Layers, Link2,
  Moon, Music2, Ribbon, Sun, Upload, Users, X,
} from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { ACCESSORY_COPY } from '../accessories/accessoryI18n';
import { STAGE_COPY } from '../stage/stageI18n';
import type { Md3Backdrop } from '../stage/md3Backdrops';
import type { RenderOptions } from '../types/live2d';
import { Md3BackdropSelect } from './Md3BackdropSelect';
import type { MusicChoice } from './OptionMenu';
import {
  BilibiliLogoIcon, BILIBILI_URL, DiscordLogoIcon, DISCORD_URL, GitHubLogoIcon,
  GITHUB_REPO_URL, QQ_GROUP_URL, XLogoIcon, X_POST_URL,
} from './BrandLinkWithGuide';

const contacts = import.meta.glob<string>(['../../docs/qq-group.png', '../../docs/wechat-contact.jpg'], {
  eager: true, import: 'default',
});
const qqGroupImage = contacts['../../docs/qq-group.png'];
const weChatContact = contacts['../../docs/wechat-contact.jpg'];

interface Props {
  mobile: boolean;
  online: string | null;
  theme: 'light' | 'dark';
  render: RenderOptions;
  stageThemeLabel?: string;
  backdrop: Md3Backdrop | null;
  music: MusicChoice;
  customMusic: boolean;
  castCount: number;
  accessoryCount: number;
  onRender: (patch: Partial<RenderOptions>) => void;
  onColor: (id: string) => void;
  onRestore: () => void;
  onUploadBackground: () => void;
  onMusic: (choice: MusicChoice) => void;
  onUploadMusic: () => void;
  onCast: () => void;
  onAccessories: () => void;
  onShare: () => void;
  onSnapshot: () => void;
  onExport: () => void;
  onImport: () => void;
  onTheme: () => void;
  onHide: () => void;
  onTour: () => void;
  onClose: () => void;
}

function Panel({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useModalDialog(true);
  const { t } = useI18n();
  return (
    <dialog ref={ref} className="studio-tools hig-material-elevated" aria-label={title}
      onCancel={onClose} onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="flex items-center justify-between pl-5 pr-2 py-2">
        <h2 className="text-lg font-semibold">{title}</h2>
        <button type="button" className="md3-interactive size-11 grid place-items-center rounded-full"
          aria-label={t.closePanel} onClick={onClose}><X size={19} /></button>
      </div>
      <div className="overflow-y-auto overscroll-contain px-4 pb-5">{children}</div>
    </dialog>
  );
}

export function ShareFallback({ url, title, note, onClose }: { url: string; title: string; note?: string; onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Panel title={title} onClose={onClose}>
      <label className="text-sm">
        {t.copyManually}
        {note && <span className="mt-2 block">{note}</span>}
        <textarea readOnly autoFocus value={url} rows={4} onFocus={selectCopyField}
          onClick={selectCopyField}
          className="mt-3 w-full rounded-xl bg-[var(--md-sys-color-surface-container)] p-3 text-base" />
      </label>
    </Panel>
  );
}

export function WeChatContactDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  return (
    <Panel title={t.weChatTitle} onClose={onClose}>
      {weChatContact ? <div className="wechat-invite">
        <a className="wechat-image" href={weChatContact} target="_blank" rel="noopener noreferrer"
          aria-label={t.weChatAlt}>
          <img src={weChatContact} alt={t.weChatAlt} width="1092" height="1490" />
        </a>
        <div className="flex flex-col gap-3">
          <p className="text-sm leading-relaxed">{t.weChatGuide}</p>
          <p className="text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">{t.weChatPhone}</p>
          <div className="wechat-actions">
            <a className="md3-interactive" href={weChatContact} download="langcore-wechat.jpg">
              <Download size={16} />{t.weChatSave}
            </a>
            <a className="md3-interactive" href={weChatContact} target="_blank" rel="noopener noreferrer">
              {t.weChatOriginal}<ExternalLink size={15} />
            </a>
          </div>
        </div>
      </div> : (
        <a className="flex items-center gap-2 py-3 underline" href={GITHUB_REPO_URL + '/blob/main/docs/wechat-contact.jpg'}
          target="_blank" rel="noopener noreferrer">{t.weChatOriginal}<ExternalLink size={15} /></a>
      )}
    </Panel>
  );
}

const QQ_GROUP_NUMBER = '1137322972';

export function QQGroupDialog({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const [result, setResult] = useState<'copied' | 'manual' | null>(null);
  const number = useRef<HTMLTextAreaElement>(null);
  const copy = async () => {
    if (await copyTextToClipboard(QQ_GROUP_NUMBER)) {
      setResult('copied');
    } else if (number.current) {
      number.current.focus();
      selectCopyField({ currentTarget: number.current });
      setResult('manual');
    }
  };
  return (
    <Panel title={t.qqSupportTitle} onClose={onClose}>
      <div className={qqGroupImage ? 'qq-invite' : 'text-center'}>
        {qqGroupImage && <img src={qqGroupImage} alt={t.qqTooltip} width="1068" height="1472" />}
        <div className="flex flex-col gap-2.5">
          {qqGroupImage && <p className="text-[13px] leading-relaxed">{t.qqGuide}</p>}
          <textarea ref={number} rows={1} readOnly value={QQ_GROUP_NUMBER} aria-label={t.qqLabel}
            onFocus={selectCopyField} onClick={selectCopyField}
            className="w-full resize-none select-text text-center text-xl font-mono-num font-semibold tracking-wide" />
          <a className="md3-interactive" href={QQ_GROUP_URL} target="_blank" rel="noopener noreferrer">
            {t.qqJoin}<ExternalLink size={15} />
          </a>
          <button type="button" className="md3-interactive" onClick={() => void copy()}>
            {result === 'copied' ? <Check size={16} /> : <Copy size={16} />}{t.qqCopy}
          </button>
          <p role="status" className="text-xs text-[var(--md-sys-color-primary)]">
            {result === 'copied' ? t.qqCopied : result === 'manual' ? t.qqManual : ''}
          </p>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
        {t.feedbackGuide}
      </p>
    </Panel>
  );
}

export function StudioTools(p: Props) {
  const { locale, t, getBgLabel } = useI18n();
  const run = (action: () => void) => {
    p.onClose();
    action();
  };
  const sources = [
    [GITHUB_REPO_URL, 'GitHub', t.githubTooltip, <GitHubLogoIcon />],
    [BILIBILI_URL, 'Bilibili', t.biliTooltip, <BilibiliLogoIcon />],
    [X_POST_URL, 'X', t.xPostTooltip, <XLogoIcon />],
    [DISCORD_URL, 'Discord', t.discordTooltip, <DiscordLogoIcon />],
  ] as const;
  return (
    <Panel title={t.moreTools} onClose={p.onClose}>
      {p.mobile && <>
        <h3>{t.tourStageTitle}</h3>
        <div className="tool-grid">
          <label><Layers /><span>{t.switchBg}
            <small className="block text-[var(--md-sys-color-on-surface-variant)]">{p.stageThemeLabel ?? getBgLabel(p.render.backgroundStyle)}</small>
          </span><ChevronDown />
            <select aria-label={t.switchBg} value={p.stageThemeLabel ? 'theme' : p.render.backgroundStyle} onChange={(e) => {
              const style = e.target.value as RenderOptions['backgroundStyle'] | 'upload';
              run(() => style === 'upload' ? p.onUploadBackground() : p.onRender({ backgroundStyle: style }));
            }}>
              {p.stageThemeLabel && <option value="theme" disabled>{p.stageThemeLabel}</option>}
              {(['studio', 'dark', 'transparent', 'chroma', 'image', 'md3'] as const).map((style) => {
                if (style === 'image' && !p.render.backgroundImageUrl) return null;
                if (style === 'md3' && !p.backdrop) return null;
                return <option key={style} value={style}>{getBgLabel(style)}</option>;
              })}
              <option value="upload">{t.uploadBg}</option>
            </select>
          </label>
          <Md3BackdropSelect current={p.backdrop} expanded onSelect={(id) => run(() => p.onColor(id))}
            onRestore={() => run(p.onRestore)} />
          <button type="button" data-stage-cast-toggle="" onClick={() => run(p.onCast)}>
            <Users />{STAGE_COPY[locale].castButton} · {p.castCount}
          </button>
          <button type="button" data-accessory-library-toggle="" onClick={() => run(p.onAccessories)}>
            <Ribbon />{ACCESSORY_COPY[locale].button} · {p.accessoryCount}
          </button>
          <label className="col-span-full"><Music2 />{t.music}
            <span className="text-[var(--md-sys-color-on-surface-variant)]">
              {p.music === 'off' ? t.musicOff : p.music === 'custom' ? t.musicCustom : t.musicDefault}
            </span>
            <ChevronDown />
            <select aria-label={t.music} value={p.music} onChange={(e) => {
              const choice = e.target.value as MusicChoice | 'upload';
              run(() => choice === 'upload' ? p.onUploadMusic() : p.onMusic(choice));
            }}>
              {import.meta.env.HAS_DEFAULT_MUSIC && <option value="default">{t.musicDefault}</option>}
              {p.customMusic && <option value="custom">{t.musicCustom}</option>}
              <option value="upload">{t.musicUpload}</option>
              <option value="off">{t.musicOff}</option>
            </select>
          </label>
        </div>
      </>}
      <h3>{p.mobile ? t.saveAndShare : t.manageLooks}</h3>
      <div className="tool-grid">
        {p.mobile && <>
          <button type="button" onClick={() => run(p.onSnapshot)}><Camera />{t.snapshot} · PNG</button>
          <button type="button" onClick={() => run(p.onShare)}><Link2 />{t.shareLink}</button>
        </>}
        <button type="button" onClick={() => run(p.onExport)}><Download />{t.exportLook}</button>
        <button type="button" onClick={() => run(p.onImport)}><Upload />{t.importLook}</button>
      </div>
      <p className="text-xs mt-2 text-[var(--md-sys-color-on-surface-variant)]">{t.lookHint}</p>
      <h3>{t.displaySettings}</h3>
      <div className="tool-grid">
        <button type="button" onClick={p.onTheme}>{p.theme === 'dark' ? <Sun /> : <Moon />}{t.toggleTheme}</button>
        <button type="button" aria-pressed={p.render.showMeshWireframe}
          onClick={() => run(() => p.onRender({ showMeshWireframe: !p.render.showMeshWireframe }))}>
          <Grid3X3 />{t.wireframe}
        </button>
        <button type="button" onClick={() => run(p.onHide)}><EyeOff />{t.hideChrome}</button>
        <button type="button" onClick={() => run(p.onTour)}><CircleHelp />{t.tourReplay}</button>
      </div>
      <h3>{t.communityLinks} {p.online && <span className="font-normal"> · {p.online}</span>}</h3>
      <div className="tool-links">
        {sources.map(([href, name, title, icon]) => (
          <a key={href} href={href} target="_blank" rel="noopener noreferrer" title={title} aria-label={title}>
            {icon}{name}
          </a>
        ))}
      </div>
      {import.meta.env.VITE_SOURCE_ZIP && (
        <a className="mt-2 flex min-h-11 items-center gap-2 text-xs text-[var(--md-sys-color-primary)] underline underline-offset-4"
          href="./downloads/README.txt" target="_blank" rel="noopener noreferrer">
          {t.sourceReadme}<ExternalLink size={14} aria-hidden="true" />
        </a>
      )}
    </Panel>
  );
}

const sourceCopy = {
  'zh-CN': ['源码下载与版权声明', '语核酱素材禁止商用', '压缩包仅含语核酱。头像、拆分图层和绑定数据采用 CC BY-NC-ND 4.0。分享时须保留作者署名、来源和版权声明。未经另行授权，不得分发改编素材。', '程序源码另按 AGPL-3.0 授权。', '取消', '同意并下载'],
  'zh-TW': ['原始碼下載與版權聲明', '語核醬素材禁止商用', '壓縮檔僅含語核醬。頭像、拆分圖層及綁定資料採用 CC BY-NC-ND 4.0。分享時須保留作者署名、來源及版權聲明。未經另行授權，不得散布改編素材。', '程式原始碼另依 AGPL-3.0 授權。', '取消', '同意並下載'],
  en: ['Source download and copyright', 'LangCore assets are for non-commercial use only', 'This ZIP includes only LangCore. The avatar, layers and rig use CC BY-NC-ND 4.0. Keep the credit, source and copyright notice when sharing. Sharing adapted assets requires separate permission.', 'The code is licensed separately under AGPL-3.0.', 'Cancel', 'Agree and download'],
  ja: ['ソースのダウンロードと著作権', '語核ちゃんの素材は商用利用禁止です', '同梱キャラクターは語核ちゃんのみです。アイコン、レイヤー、リグは CC BY-NC-ND 4.0 に従います。共有時は作者名、出典、著作権表示を残してください。改変素材の配布には別途許可が必要です。', 'ソースコードには別途 AGPL-3.0 が適用されます。', 'キャンセル', '同意してダウンロード'],
  ko: ['소스 다운로드 및 저작권 안내', '랑코어 소재는 상업적으로 사용할 수 없습니다', '랑코어만 포함됩니다. 아바타, 레이어, 리깅 데이터에는 CC BY-NC-ND 4.0이 적용됩니다. 공유 시 저작자와 출처, 저작권 표시를 유지하세요. 수정한 소재를 배포하려면 별도 허가가 필요합니다.', '소스 코드는 별도로 AGPL-3.0을 따릅니다.', '취소', '동의하고 다운로드'],
};

export function SourceNotice({ onClose }: { onClose: () => void }) {
  const { locale } = useI18n();
  const [title, warning, details, code, cancel, agree] = sourceCopy[locale];
  function download() {
    const link = document.createElement('a');
    link.href = import.meta.env.VITE_SOURCE_ZIP;
    link.download = 'langcore-source.zip';
    document.body.appendChild(link);
    link.click();
    link.remove();
    onClose();
  }
  return (
    <Panel title={title} onClose={onClose}>
      <div className="source-notice">
        <strong className="block text-base text-[var(--md-sys-color-primary)]">{warning}</strong>
        <p className="mt-2 text-sm leading-relaxed">{details}</p>
        <p className="mt-2 text-sm">{code}</p>
        <a href="./downloads/README.txt" target="_blank" rel="noopener noreferrer"
          className="inline-flex items-center gap-1 py-3 text-sm underline">© 2026 Misakago · README.txt <ExternalLink size={14} /></a>
        <div className="mt-2 flex flex-wrap justify-end gap-2">
          <button type="button" className="min-h-11 rounded-full px-4 cursor-pointer" onClick={onClose}>{cancel}</button>
          <button type="button" className="min-h-11 rounded-full px-5 font-semibold cursor-pointer bg-[var(--md-sys-color-primary)] text-[var(--md-sys-color-on-primary)]" onClick={download}>{agree}</button>
        </div>
      </div>
    </Panel>
  );
}
