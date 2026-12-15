import {
  buildStarHistoryCacheUrl,
  buildStarHistoryHeaders,
  buildStarHistoryUpstreamUrl,
  STAR_HISTORY_CSP,
  STAR_HISTORY_FETCH_TIMEOUT_MS,
  STAR_HISTORY_MAX_SVG_BYTES,
  touchPresence,
} from './presenceCore.ts';
import {
  buildGitHubInfoRefsUrl,
  buildGitHubRefCacheUrl,
  buildGitHubRefHeaders,
  GITHUB_REF_FETCH_TIMEOUT_MS,
  GITHUB_REF_MAX_BYTES,
  parseGitHubRefQuery,
  scanGitUploadPackPktLines,
} from './githubRefCore.ts';

interface PresenceStorage {
  get<T>(key: string): Promise<T | undefined>;
  put<T>(key: string, value: T): Promise<void>;
}

interface PresenceState {
  storage: PresenceStorage;
}

interface PresenceNamespace {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(request: Request): Promise<Response> };
}

interface PresenceEnv {
  ASSETS: { fetch(request: Request): Promise<Response> };
  PRESENCE: PresenceNamespace;
}

const JSON_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
};

const MAX_BODY_BYTES = 1024;

export class PresenceRoom {
  private readonly sessions = new Map<string, number>();

  constructor(_state: PresenceState) {}

  async fetch(request: Request): Promise<Response> {
    const contentLength = Number(request.headers.get('content-length') || '0');
    if (Number.isFinite(contentLength) && contentLength > MAX_BODY_BYTES) {
      return Response.json({ error: 'Payload too large' }, { status: 413, headers: JSON_HEADERS });
    }
    let id = '';
    if (request.method === 'POST') {
      const raw = await request.text().catch(() => '');
      if (raw.length <= MAX_BODY_BYTES) {
        try {
          const body = JSON.parse(raw) as { id?: unknown } | null;
          if (body && typeof body.id === 'string') id = body.id;
        } catch {
          // Ignore malformed JSON body
        }
      }
    }
    const count = touchPresence(this.sessions, id, Date.now());
    return Response.json({ count }, { headers: JSON_HEADERS });
  }
}

export interface StarHistoryCache {
  match(request: Request): Promise<Response | undefined>;
  put(request: Request, response: Response): Promise<void>;
}

export interface StarHistoryHandlerOptions {
  fetchImpl?: typeof fetch;
  cacheStorage?: StarHistoryCache | null;
  now?: () => number;
  timeoutMs?: number;
  maxBytes?: number;
}

const TEXT_ERROR_HEADERS = {
  'content-type': 'text/plain; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

function cancelBodySafely(response: Response): void {
  try {
    void response.body?.cancel().catch(() => {});
  } catch {
    // Ignore body cancellation failures on already-closed streams
  }
}

async function readBoundedUtf8Body(response: Response, maxBytes: number): Promise<string | null> {
  const rawLength = response.headers.get('content-length');
  if (rawLength !== null && rawLength.trim() !== '') {
    const contentLength = Number(rawLength);
    if (Number.isFinite(contentLength) && contentLength > maxBytes) {
      cancelBodySafely(response);
      return null;
    }
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          await reader.cancel().catch(() => {});
          return null;
        }
        chunks.push(value);
      }
    } finally {
      reader.releaseLock();
    }
    const merged = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder('utf-8').decode(merged);
  }

  const buffer = await response.arrayBuffer();
  if (buffer.byteLength > maxBytes) return null;
  return new TextDecoder('utf-8').decode(buffer);
}

function hasHardenedStarHistoryHeaders(response: Response): boolean {
  return (
    response.headers.get('content-security-policy') === STAR_HISTORY_CSP &&
    response.headers.get('x-content-type-options') === 'nosniff' &&
    response.headers.get('x-frame-options') === 'DENY' &&
    response.headers.get('referrer-policy') === 'no-referrer'
  );
}

export async function handleStarHistory(
  request: Request,
  url: URL,
  options: StarHistoryHandlerOptions = {}
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: {
        allow: 'GET, HEAD',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }
  const cacheStorage =
    options.cacheStorage !== undefined
      ? options.cacheStorage
      : (globalThis as unknown as { caches?: { default?: StarHistoryCache } }).caches?.default;
  const cacheKey = new Request(buildStarHistoryCacheUrl(url), { method: 'GET' });
  if (cacheStorage) {
    const cached = await cacheStorage.match(cacheKey).catch(() => undefined);
    if (cached) {
      if (cached.status === 200 && hasHardenedStarHistoryHeaders(cached)) {
        if (request.method === 'HEAD') {
          cancelBodySafely(cached);
          return new Response(null, { status: cached.status, headers: cached.headers });
        }
        return cached;
      }
      cancelBodySafely(cached);
    }
  }
  const nowMs = options.now ? options.now() : Date.now();
  const timeoutMs = options.timeoutMs ?? STAR_HISTORY_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? STAR_HISTORY_MAX_SVG_BYTES;
  const fetchImpl = options.fetchImpl ?? fetch;
  const upstreamUrl = buildStarHistoryUpstreamUrl(url.searchParams.get('theme'), nowMs);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetchImpl(upstreamUrl, {
      headers: { accept: 'image/svg+xml,*/*' },
      signal: controller.signal,
    });
    const mediaType = (upstream.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    if (!upstream.ok || mediaType !== 'image/svg+xml') {
      cancelBodySafely(upstream);
      return new Response('Star history upstream unavailable', {
        status: 502,
        headers: TEXT_ERROR_HEADERS,
      });
    }
    const body = await readBoundedUtf8Body(upstream, maxBytes);
    if (body === null || !/<(?:[a-z0-9_-]+:)?svg[\s>/]/i.test(body)) {
      return new Response('Star history upstream invalid', {
        status: 502,
        headers: TEXT_ERROR_HEADERS,
      });
    }
    const headers = new Headers(buildStarHistoryHeaders());
    if (request.method === 'HEAD') {
      if (cacheStorage) {
        await cacheStorage.put(cacheKey, new Response(body, { status: 200, headers })).catch(() => {});
      }
      return new Response(null, { status: 200, headers });
    }
    const response = new Response(body, { status: 200, headers });
    if (cacheStorage) {
      await cacheStorage.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return new Response('Star history fetch failed', {
      status: 502,
      headers: TEXT_ERROR_HEADERS,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

const JSON_ERROR_HEADERS = {
  'content-type': 'application/json; charset=utf-8',
  'cache-control': 'no-store',
  'x-content-type-options': 'nosniff',
};

export interface GitHubRefHandlerOptions {
  fetchImpl?: typeof fetch;
  cacheStorage?: StarHistoryCache | null;
  timeoutMs?: number;
  maxBytes?: number;
}

function concatBytes(a: Uint8Array, b: Uint8Array): Uint8Array {
  if (a.byteLength === 0) return b;
  if (b.byteLength === 0) return a;
  const out = new Uint8Array(a.byteLength + b.byteLength);
  out.set(a, 0);
  out.set(b, a.byteLength);
  return out;
}

async function resolveRefShaFromResponse(
  response: Response,
  ref: string,
  maxBytes: number
): Promise<{ ok: true; sha: string | null } | { ok: false }> {
  let state = {
    peeledTagSha: null as string | null,
    tagSha: null as string | null,
    sawValidHeader: false,
  };

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    let pending: Uint8Array = new Uint8Array(0);
    let totalBytes = 0;
    let streamClosed = false;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          streamClosed = true;
          break;
        }
        if (!value || value.byteLength === 0) continue;
        const remaining = maxBytes - totalBytes;
        const exceedsBudget = value.byteLength > remaining;
        const slice = exceedsBudget ? value.subarray(0, Math.max(0, remaining)) : value;
        totalBytes += slice.byteLength;
        if (slice.byteLength > 0) {
          pending = concatBytes(pending, slice);
          const scanned = scanGitUploadPackPktLines(pending, ref, state);
          if (scanned.malformed) {
            return { ok: false };
          }
          state = {
            peeledTagSha: scanned.peeledTagSha,
            tagSha: scanned.tagSha,
            sawValidHeader: scanned.sawValidHeader,
          };
          if (scanned.consumedBytes > 0) {
            pending = pending.subarray(scanned.consumedBytes);
          }
          if (scanned.branchSha) {
            return scanned.sawValidHeader ? { ok: true, sha: scanned.branchSha } : { ok: false };
          }
        }
        if (exceedsBudget) {
          return { ok: false };
        }
      }
    } finally {
      if (!streamClosed) {
        await reader.cancel().catch(() => {});
      }
      reader.releaseLock();
    }
    if (!state.sawValidHeader || pending.byteLength > 0) {
      return { ok: false };
    }
    return { ok: true, sha: state.peeledTagSha ?? state.tagSha };
  }

  const buffer = await response.arrayBuffer();
  const safeMaxBytes = Math.max(0, maxBytes);
  const exceedsBudget = buffer.byteLength > safeMaxBytes;
  const bytes = exceedsBudget ? new Uint8Array(buffer, 0, safeMaxBytes) : new Uint8Array(buffer);
  const scanned = scanGitUploadPackPktLines(bytes, ref);
  if (scanned.malformed || !scanned.sawValidHeader) return { ok: false };
  if (scanned.branchSha) return { ok: true, sha: scanned.branchSha };
  if (exceedsBudget || scanned.consumedBytes !== bytes.byteLength) return { ok: false };
  return { ok: true, sha: scanned.peeledTagSha ?? scanned.tagSha };
}

function hasHardenedGitHubRefHeaders(response: Response): boolean {
  const ct = (response.headers.get('content-type') || '').toLowerCase();
  return (
    ct.startsWith('application/json') &&
    response.headers.get('x-content-type-options') === 'nosniff' &&
    response.headers.get('referrer-policy') === 'no-referrer'
  );
}

export async function handleGitHubRef(
  request: Request,
  url: URL,
  options: GitHubRefHandlerOptions = {}
): Promise<Response> {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return new Response(null, {
      status: 405,
      headers: {
        allow: 'GET, HEAD',
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      },
    });
  }

  const target = parseGitHubRefQuery(url);
  if (!target) {
    return Response.json({ error: 'Invalid GitHub repository or ref' }, {
      status: 400,
      headers: JSON_ERROR_HEADERS,
    });
  }

  const cacheStorage =
    options.cacheStorage !== undefined
      ? options.cacheStorage
      : (globalThis as unknown as { caches?: { default?: StarHistoryCache } }).caches?.default;
  const cacheKey = new Request(buildGitHubRefCacheUrl(url, target), { method: 'GET' });
  if (cacheStorage) {
    const cached = await cacheStorage.match(cacheKey).catch(() => undefined);
    if (cached) {
      if (cached.status === 200 && hasHardenedGitHubRefHeaders(cached)) {
        if (request.method === 'HEAD') {
          cancelBodySafely(cached);
          return new Response(null, { status: cached.status, headers: cached.headers });
        }
        return cached;
      }
      cancelBodySafely(cached);
    }
  }

  const timeoutMs = options.timeoutMs ?? GITHUB_REF_FETCH_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? GITHUB_REF_MAX_BYTES;
  const fetchImpl = options.fetchImpl ?? fetch;
  const upstreamUrl = buildGitHubInfoRefsUrl(target);

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const upstream = await fetchImpl(upstreamUrl, {
      method: 'GET',
      redirect: 'error',
      headers: { 'user-agent': 'git/2.40.0' },
      signal: controller.signal,
    });
    if (upstream.status === 401 || upstream.status === 404) {
      cancelBodySafely(upstream);
      return Response.json({ error: 'Ref not found' }, {
        status: 404,
        headers: JSON_ERROR_HEADERS,
      });
    }
    const mediaType = (upstream.headers.get('content-type') || '').split(';', 1)[0].trim().toLowerCase();
    if (!upstream.ok || mediaType !== 'application/x-git-upload-pack-advertisement') {
      cancelBodySafely(upstream);
      return Response.json({ error: 'GitHub upstream unavailable' }, {
        status: 502,
        headers: JSON_ERROR_HEADERS,
      });
    }
    const parsed = await resolveRefShaFromResponse(upstream, target.ref, maxBytes);
    if (!parsed.ok) {
      return Response.json({ error: 'GitHub upstream invalid' }, {
        status: 502,
        headers: JSON_ERROR_HEADERS,
      });
    }
    if (!parsed.sha) {
      return Response.json({ error: 'Ref not found' }, {
        status: 404,
        headers: JSON_ERROR_HEADERS,
      });
    }

    const body = JSON.stringify({
      owner: target.owner,
      repo: target.repo,
      ref: target.ref,
      sha: parsed.sha,
    });
    const headers = new Headers(buildGitHubRefHeaders());
    if (request.method === 'HEAD') {
      if (cacheStorage) {
        await cacheStorage.put(cacheKey, new Response(body, { status: 200, headers })).catch(() => {});
      }
      return new Response(null, { status: 200, headers });
    }
    const response = new Response(body, { status: 200, headers });
    if (cacheStorage) {
      await cacheStorage.put(cacheKey, response.clone()).catch(() => {});
    }
    return response;
  } catch {
    return Response.json({ error: 'GitHub ref resolution failed' }, {
      status: 502,
      headers: JSON_ERROR_HEADERS,
    });
  } finally {
    clearTimeout(timeoutId);
  }
}

export default {
  async fetch(request: Request, env: PresenceEnv): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === '/api/presence') {
      if (request.method !== 'GET' && request.method !== 'POST') {
        return new Response(null, { status: 405, headers: JSON_HEADERS });
      }
      const room = env.PRESENCE.get(env.PRESENCE.idFromName('studio'));
      return room.fetch(request);
    }
    if (url.pathname === '/api/star-history') {
      return handleStarHistory(request, url);
    }
    if (url.pathname === '/api/github-ref') {
      return handleGitHubRef(request, url);
    }
    return env.ASSETS.fetch(request);
  },
};
