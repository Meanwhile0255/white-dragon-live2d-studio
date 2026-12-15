import React, { useEffect, useState } from 'react';
import { ArrowUpRight } from 'lucide-react';
import { getOrCreatePresenceId } from '../bridge/presenceId';
import { useI18n } from '../i18n/translations';

export const LANGCORE_CN_URL = 'https://langcore.cn/?s=misaka';
export const NOUMI_GLOBAL_URL = 'https://noumi.ai/?s=misaka';
export const X_POST_URL = 'https://x.com/misakagogogo/status/2130546112713179347';
export const BILIBILI_URL = 'https://www.bilibili.com/video/BV1vgCez2Ekv/';
export const QQ_GROUP_URL = 'https://qm.qq.com/q/y1q9qcWsQa';
export const DISCORD_URL = 'https://discord.gg/8xuhXXWG8';
export const GITHUB_REPO_URL = 'https://github.com/Misakago/langcore-live2d-studio';

export function useOnlineCount(): number | null {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    const id = getOrCreatePresenceId();
    const HEARTBEAT_MS = 90_000;
    const MIN_RESUME_GAP_MS = 20_000;

    let cancelled = false;
    let lastBeatAt = 0;

    const beat = async () => {
      if (document.hidden) return;
      const now = Date.now();
      if (now - lastBeatAt < MIN_RESUME_GAP_MS) return;
      lastBeatAt = now;
      try {
        const res = await fetch('/api/presence', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ id }),
        });
        if (!res.ok) return;
        const data = (await res.json()) as { count?: unknown };
        if (!cancelled && typeof data.count === 'number') setCount(data.count);
      } catch {
        // Leave the badge hidden when presence is unreachable.
      }
    };

    const onVisibility = () => {
      if (!document.hidden) void beat();
    };

    void beat();
    const timer = window.setInterval(() => void beat(), HEARTBEAT_MS);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  return count;
}

const BRAND_ICON_CLASS = 'w-4 h-4 shrink-0';

const BrandIcon: React.FC<{ path: string; className?: string; color?: string }> = ({
  path,
  className = BRAND_ICON_CLASS,
  color,
}) => (
  <svg viewBox="0 0 24 24" fill={color ?? 'currentColor'} aria-hidden="true" className={className}>
    <path d={path} />
  </svg>
);

export const GitHubLogoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <BrandIcon
    className={className}
    path="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12"
  />
);

export const BilibiliLogoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <BrandIcon
    className={className}
    color="#00A1D6"
    path="M17.813 4.653h.854c1.51.054 2.769.578 3.773 1.574 1.004.995 1.524 2.249 1.56 3.76v7.36c-.036 1.51-.556 2.769-1.56 3.773s-2.262 1.524-3.773 1.56H5.333c-1.51-.036-2.769-.556-3.773-1.56S.036 18.858 0 17.347v-7.36c.036-1.511.556-2.765 1.56-3.76 1.004-.996 2.262-1.52 3.773-1.574h.774l-1.174-1.12a1.234 1.234 0 0 1-.373-.906c0-.356.124-.658.373-.907l.027-.027c.267-.249.573-.373.92-.373.347 0 .653.124.92.373L9.653 4.44c.071.071.134.142.187.213h4.267a.836.836 0 0 1 .16-.213l2.853-2.747c.267-.249.573-.373.92-.373.347 0 .662.151.929.4.267.249.391.551.391.907 0 .355-.124.657-.373.906zM5.333 7.24c-.746.018-1.373.276-1.88.773-.506.498-.769 1.13-.786 1.894v7.52c.017.764.28 1.395.786 1.893.507.498 1.134.756 1.88.773h13.334c.746-.017 1.373-.275 1.88-.773.506-.498.769-1.129.786-1.893v-7.52c-.017-.765-.28-1.396-.786-1.894-.507-.497-1.134-.755-1.88-.773zM8 11.107c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c0-.373.129-.689.386-.947.258-.257.574-.386.947-.386zm8 0c.373 0 .684.124.933.373.25.249.383.569.4.96v1.173c-.017.391-.15.711-.4.96-.249.25-.56.374-.933.374s-.684-.125-.933-.374c-.25-.249-.383-.569-.4-.96V12.44c.017-.391.15-.711.4-.96.249-.249.56-.373.933-.373Z"
  />
);

export const XLogoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <BrandIcon
    className={className}
    path="M14.234 10.162 22.977 0h-2.072l-7.591 8.824L7.251 0H.258l9.168 13.343L.258 24H2.33l8.016-9.318L16.749 24h6.993zm-2.837 3.299-.929-1.329L3.076 1.56h3.182l5.965 8.532.929 1.329 7.754 11.09h-3.182z"
  />
);

export const QQLogoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <BrandIcon
    className={className}
    color="#12B7F5"
    path="M21.395 15.035a40 40 0 0 0-.803-2.264l-1.079-2.695c.001-.032.014-.562.014-.836C19.526 4.632 17.351 0 12 0S4.474 4.632 4.474 9.241c0 .274.013.804.014.836l-1.08 2.695a39 39 0 0 0-.802 2.264c-1.021 3.283-.69 4.643-.438 4.673.54.065 2.103-2.472 2.103-2.472 0 1.469.756 3.387 2.394 4.771-.612.188-1.363.479-1.845.835-.434.32-.379.646-.301.778.343.578 5.883.369 7.482.189 1.6.18 7.14.389 7.483-.189.078-.132.132-.458-.301-.778-.483-.356-1.233-.646-1.846-.836 1.637-1.384 2.393-3.302 2.393-4.771 0 0 1.563 2.537 2.103 2.472.251-.03.581-1.39-.438-4.673"
  />
);

export const DiscordLogoIcon: React.FC<{ className?: string }> = ({ className }) => (
  <BrandIcon
    className={className}
    color="#5865F2"
    path="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189Z"
  />
);

export function productUrl(locale: string, source: 'top_bar' | 'guide_cta') {
  const url = locale === 'zh-CN' || locale === 'zh-TW' ? LANGCORE_CN_URL : NOUMI_GLOBAL_URL;
  return `${url}&utm_source=live2d_studio&utm_medium=${source}`;
}

export const BrandLink: React.FC<{ compact?: boolean }> = ({ compact = false }) => {
  const { locale, t } = useI18n();
  return (
    <a
      href={productUrl(locale, 'top_bar')}
      target="_blank"
      rel="noopener noreferrer"
      className={`inline-flex items-center gap-0.5 font-bold tracking-[-0.015em] hover:underline shrink-0 rounded-full text-[var(--md-sys-color-primary)] ${
        compact ? 'text-[13px] px-1 h-11 -ml-0.5' : 'text-[14px] px-1.5 h-10 -ml-1.5'
      }`}
      aria-label="LangCore"
      data-tooltip={t.guideTitle}
    >
      <span>LangCore</span>
      {compact && <span aria-hidden="true" className="brand-short">LC</span>}
      {!compact && <ArrowUpRight className="w-3.5 h-3.5 opacity-80" />}
    </a>
  );
};

// The downloadable single-character edition omits the demo site's artwork.
const routekLogo = import.meta.glob<string>('../../docs/routek.webp', {
  eager: true, import: 'default',
})['../../docs/routek.webp'];

const ROUTEK_COPY = {
  'zh-CN': ['赞助商', '一站式接入文本、图像、视频与音频主流大模型'],
  'zh-TW': ['贊助商', '一站式接入文字、圖像、影片與音訊主流大模型'],
  en: ['Sponsor', 'Access leading text, image, video and audio models in one place'],
  ja: ['スポンサー', 'テキスト・画像・動画・音声の主要な大規模モデルを一か所で利用'],
  ko: ['스폰서', '텍스트, 이미지, 동영상, 오디오 분야의 주요 대규모 모델을 한곳에서 이용'],
};

export function RoutekSponsor({ placement }: { placement: 'header' | 'prompt' }) {
  const { locale } = useI18n();
  if (!routekLogo) return null;
  const [label, description] = ROUTEK_COPY[locale];
  const header = placement === 'header';
  return (
    <a
      href="https://www.routek.ai/?via=32oxn3vrzrj4gfe5"
      target="_blank"
      rel="sponsored noopener noreferrer"
      aria-label={`${label} · Routek.ai · ${description}`}
      data-tooltip={header ? description : undefined}
      style={header ? { '--routek-logo': `url("${routekLogo}")` } as React.CSSProperties : undefined}
      className={header
        ? 'routek-entry md3-interactive inline-flex shrink-0 items-center justify-center rounded-full'
        : 'md3-interactive flex min-h-11 items-center gap-2.5 rounded-2xl px-3 py-2.5 bg-[var(--md-sys-color-surface-container-high)]'}
    >
      <img src={routekLogo} alt="" className={header ? undefined : 'size-7 shrink-0'} />
      {!header && (
        <>
          <span className="flex-1 text-balance text-[12px] leading-snug text-[var(--md-sys-color-on-surface-variant)]">
            <span className="block mb-0.5">
              <strong className="text-[13px] text-[var(--md-sys-color-primary)] underline underline-offset-2">Routek.ai</strong>
              <span className="ml-2 text-[11px]">{label}</span>
            </span>
            {description}
          </span>
          <ArrowUpRight size={16} aria-hidden="true" className="text-[var(--md-sys-color-primary)]" />
        </>
      )}
    </a>
  );
}
