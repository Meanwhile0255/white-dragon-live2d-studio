export const PRESENCE_TTL_MS = 180_000;
export const MAX_PRESENCE_SESSIONS = 2_000;
export const STAR_HISTORY_CACHE_SEC = 1_800; // 30 minutes
export const STAR_HISTORY_FETCH_TIMEOUT_MS = 8_000;
export const STAR_HISTORY_MAX_SVG_BYTES = 512 * 1024; // 512 KiB
export const STAR_HISTORY_CSP =
  "sandbox; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; frame-ancestors 'none'";
const STAR_HISTORY_REPO = 'misakago/langcore-live2d-studio';
const SESSION_ID = /^[a-zA-Z0-9-]{8,64}$/;

export type StarHistoryTheme = 'light' | 'dark';

export function normalizeStarHistoryTheme(
  themeParam: string | null | undefined
): StarHistoryTheme {
  return themeParam === 'dark' ? 'dark' : 'light';
}

export function buildStarHistoryUpstreamUrl(
  themeParam: string | null | undefined,
  nowMs: number
): string {
  const theme = normalizeStarHistoryTheme(themeParam);
  const bucket = Math.floor(nowMs / (STAR_HISTORY_CACHE_SEC * 1000));
  const params = new URLSearchParams({
    repos: STAR_HISTORY_REPO,
    type: 'date',
    v: String(bucket),
  });
  if (theme === 'dark') params.set('theme', 'dark');
  return `https://api.star-history.com/chart?${params.toString()}`;
}

export function buildStarHistoryCacheUrl(requestUrl: URL): string {
  const theme = normalizeStarHistoryTheme(requestUrl.searchParams.get('theme'));
  return `${requestUrl.origin}${requestUrl.pathname}?theme=${theme}`;
}

export function buildStarHistoryHeaders(): Record<string, string> {
  return {
    'content-type': 'image/svg+xml; charset=utf-8',
    'cache-control': `public, max-age=${STAR_HISTORY_CACHE_SEC}, s-maxage=${STAR_HISTORY_CACHE_SEC}`,
    'content-security-policy': STAR_HISTORY_CSP,
    'x-content-type-options': 'nosniff',
    'x-frame-options': 'DENY',
    'referrer-policy': 'no-referrer',
  };
}

export function touchPresence(sessions: Map<string, number>, id: string, now: number): number {
  for (const [key, seen] of sessions) {
    if (now - seen > PRESENCE_TTL_MS) sessions.delete(key);
  }
  if (SESSION_ID.test(id)) {
    if (sessions.has(id)) {
      sessions.delete(id);
    } else if (sessions.size >= MAX_PRESENCE_SESSIONS) {
      const oldestKey = sessions.keys().next().value;
      if (oldestKey !== undefined) sessions.delete(oldestKey);
    }
    sessions.set(id, now);
  }
  return sessions.size;
}
