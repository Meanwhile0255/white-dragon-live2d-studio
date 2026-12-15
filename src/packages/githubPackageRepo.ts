import { parseCreator } from '../characters/creator.ts';
import type {
  CharacterId,
  CharacterPack,
  CharacterPackCopy,
  CharacterPropSpec,
  PackLocale,
  PropAttachAnchor,
} from '../characters/types.ts';
import {
  buildRepoBaseUrls,
  parseAccessoriesManifest,
  parseGitHubRepoSpec,
  type ParsedGitHubRepo,
  type RepoAccessoryItem,
} from '../accessories/githubAccessoryRepo.ts';
import {
  PACKAGE_LIMITS,
  PLUGIN_PERMISSION_SET,
  isAllowedGitHubCdnUrl,
  isPinnedGitRef,
  isSafeRepoRelativePath,
  joinSafeRepoPath,
  type LoadedGitHubPackage,
  type LoadedPackagePlugin,
  type LoadedSandboxPlugin,
  type PluginPermission,
} from './packageProtocol.ts';
import { parseDeclarativePluginManifest, parseLocalizedField } from '../plugins/declarativePlugins.ts';
import { itemFromFile, type SarItem } from '../sarCard/sarPresets.ts';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cleanText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

const FULL_COMMIT_SHA_RE = /^[0-9a-f]{40}$/i;
const GIT_NULL_SHA = '0000000000000000000000000000000000000000';
const REF_RESOLVER_TIMEOUT_MS = 3_000;

export interface FetchGitHubPackageOptions {
  /** Override base URL for `/api/github-ref` (defaults to same-origin in browsers; disabled in Node). */
  refResolverBaseUrl?: string;
  /** Disable `/api/github-ref` resolution explicitly (forces floating-ref direct CDN loading). */
  disableRefResolver?: boolean;
}

/**
 * Resolves a floating GitHub branch/ref to an immutable 40-char commit SHA via the Worker's
 * `/api/github-ref` helper so manifests and bulk PNGs can load coherently from jsDelivr `@<sha>`
 * without hitting `raw.githubusercontent.com` anonymous rate limits. Returns `null` cleanly on
 * static builds or transient errors so callers fall back to direct same-origin loading.
 */
export async function resolveFloatingRefCommitSha(
  repo: ParsedGitHubRepo,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  options?: FetchGitHubPackageOptions
): Promise<string | null> {
  if (isPinnedGitRef(repo.ref) || options?.disableRefResolver) return null;
  let endpointPrefix: string | null = null;
  if (typeof options?.refResolverBaseUrl === 'string' && options.refResolverBaseUrl.trim()) {
    endpointPrefix = `${options.refResolverBaseUrl.replace(/\/+$/, '')}/api/github-ref`;
  } else if (
    typeof globalThis.location?.origin === 'string' &&
    /^https?:\/\//i.test(globalThis.location.origin)
  ) {
    endpointPrefix = '/api/github-ref';
  }
  if (!endpointPrefix) return null;

  const params = new URLSearchParams({
    owner: repo.owner,
    repo: repo.repo,
    ref: repo.ref,
  });
  const url = `${endpointPrefix}?${params.toString()}`;

  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) return null;
    signal.addEventListener('abort', onParentAbort, { once: true });
  }
  const timeoutId = setTimeout(() => controller.abort(), REF_RESOLVER_TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: controller.signal });
    if (!res.ok) {
      void res.body?.cancel?.().catch?.(() => {});
      return null;
    }
    const contentType = (res.headers?.get?.('content-type') ?? '').toLowerCase();
    if (contentType && !contentType.includes('application/json')) {
      void res.body?.cancel?.().catch?.(() => {});
      return null;
    }
    const data = (await res.json()) as unknown;
    if (
      isRecord(data) &&
      typeof data.sha === 'string' &&
      FULL_COMMIT_SHA_RE.test(data.sha) &&
      data.sha !== GIT_NULL_SHA
    ) {
      return data.sha.toLowerCase();
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timeoutId);
    signal?.removeEventListener('abort', onParentAbort);
  }
}

/**
 * Smart CDN ordering:
 * - Pinned tags / commit SHAs (including floating branches resolved via `/api/github-ref`):
 *   jsDelivr multi-CDN first (immutable global cache + CORS + no raw 429), raw fallback.
 * - Unresolved floating branches (e.g. main on static builds without `/api/github-ref`):
 *   raw.githubusercontent.com first for BOTH manifests and assets so manifests and PNG textures
 *   stay on the same origin and ~5-min TTL; jsDelivr remains fallback.
 */
export function buildSmartRepoBaseUrls(
  repo: ParsedGitHubRepo,
  _kind: 'manifest' | 'asset' = 'manifest'
): [string, string] {
  const [rawBase, jsdelivrBase] = buildRepoBaseUrls(repo);
  if (isPinnedGitRef(repo.ref)) {
    return [jsdelivrBase, rawBase];
  }
  return [rawBase, jsdelivrBase];
}

function selectOriginPair(
  bases: readonly [string, string],
  winnerIndex: number
): { primary: string; fallback: string } {
  const idx = winnerIndex === 1 ? 1 : 0;
  return {
    primary: bases[idx],
    fallback: bases[1 - idx],
  };
}

/** Parses a comma-separated list of GitHub repo specs (e.g. from `?pkg=a/b,c/d@v1`). */
export function parsePackageSpecList(raw: string | null | undefined): ParsedGitHubRepo[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const out: ParsedGitHubRepo[] = [];
  for (const part of raw.split(',')) {
    if (out.length >= PACKAGE_LIMITS.maxRepos) break;
    const parsed = parseGitHubRepoSpec(part.trim());
    if (!parsed || seen.has(parsed.spec)) continue;
    seen.add(parsed.spec);
    out.push(parsed);
  }
  return out;
}

const VALID_PROP_ANCHORS = new Set<PropAttachAnchor>([
  'head',
  'head_float',
  'hand_R',
  'hand_L',
  'shoulder_R',
  'shoulder_L',
]);

function parseRemoteCopy(raw: unknown, fallbackName: string): CharacterPackCopy {
  const rec = isRecord(raw) ? raw : {};
  const name = cleanText(rec.name, 36) || fallbackName;
  return {
    name,
    studioTitle: cleanText(rec.studioTitle, 48) || `${name} Studio`,
    tagline: cleanText(rec.tagline, 80) || 'Community GitHub Rig',
    featureHint: cleanText(rec.featureHint, 80) || '',
    keywords: cleanText(rec.keywords, 120) || name,
  };
}

/**
 * Parses a remote `pack.json` from a GitHub repository into a full `CharacterPack`
 * whose `rigUrl`, `assetBase`, and `avatar.candidates` point strictly to validated GitHub CDN URLs.
 */
export function parseRemoteCharacterPack(
  raw: unknown,
  opts: {
    repo: ParsedGitHubRepo;
    /** Effective git ref used for CDN fetches (e.g. a resolved commit SHA for a floating branch). */
    fetchRef?: string;
    packPath: string;
    manifestBaseUrl: string;
    assetBaseUrl: string;
    fallbackAssetBaseUrl?: string;
    order?: number;
  }
): CharacterPack {
  if (!isRecord(raw)) {
    throw new Error(`Invalid character pack.json (${opts.packPath})`);
  }
  if (raw.schema !== undefined && raw.schema !== 1) {
    throw new Error(`Unsupported character pack schema in ${opts.packPath}`);
  }
  const rawCharId = cleanText(raw.id, 48);
  if (!rawCharId || !/^[A-Za-z0-9._-]+$/.test(rawCharId)) {
    throw new Error(`Invalid character id in ${opts.packPath}`);
  }

  const packDir = opts.packPath.includes('/')
    ? opts.packPath.slice(0, opts.packPath.lastIndexOf('/'))
    : '';
  const relAssetDirRaw = typeof raw.assetBase === 'string' ? raw.assetBase.trim() : '.';
  const resolvedAssetDir =
    relAssetDirRaw === '.' || relAssetDirRaw === './' || relAssetDirRaw === ''
      ? packDir
      : joinSafeRepoPath(packDir, relAssetDirRaw) ?? packDir;

  const rigFile = typeof raw.rig === 'string' && raw.rig.trim() ? raw.rig.trim() : 'rig.json';
  const rigRelPath = joinSafeRepoPath(resolvedAssetDir, rigFile);
  if (!rigRelPath || !rigRelPath.toLowerCase().endsWith('.json')) {
    throw new Error(`Invalid rig path in ${opts.packPath}`);
  }

  const manifestRoot = opts.manifestBaseUrl.replace(/\/+$/, '');
  const assetRoot = opts.assetBaseUrl.replace(/\/+$/, '');
  const fallbackAssetRoot = opts.fallbackAssetBaseUrl?.replace(/\/+$/, '');

  const rigUrl = `${manifestRoot}/${rigRelPath}`;
  if (!isAllowedGitHubCdnUrl(rigUrl, ['.json'])) {
    throw new Error(`Disallowed rigUrl in ${opts.packPath}`);
  }
  const fullAssetBaseUrl = resolvedAssetDir ? `${assetRoot}/${resolvedAssetDir}` : assetRoot;
  if (!isAllowedGitHubCdnUrl(fullAssetBaseUrl)) {
    throw new Error(`Disallowed assetBaseUrl in ${opts.packPath}`);
  }

  const candidateFallbackAssetBaseUrl = fallbackAssetRoot
    ? resolvedAssetDir
      ? `${fallbackAssetRoot}/${resolvedAssetDir}`
      : fallbackAssetRoot
    : undefined;
  const fullFallbackAssetBaseUrl =
    candidateFallbackAssetBaseUrl && isAllowedGitHubCdnUrl(candidateFallbackAssetBaseUrl)
      ? candidateFallbackAssetBaseUrl
      : undefined;
  const candidateFallbackRigUrl =
    fullFallbackAssetBaseUrl && fallbackAssetRoot ? `${fallbackAssetRoot}/${rigRelPath}` : undefined;
  const fallbackRigUrl =
    candidateFallbackRigUrl && isAllowedGitHubCdnUrl(candidateFallbackRigUrl, ['.json'])
      ? candidateFallbackRigUrl
      : undefined;

  const rawAvatar = isRecord(raw.avatar) ? raw.avatar : {};
  const rawCandidates = Array.isArray(rawAvatar.candidates) ? rawAvatar.candidates : [];
  const candidates: string[] = [];
  const fallbackAvatarCandidates: string[] = [];
  for (const c of rawCandidates) {
    if (typeof c !== 'string') continue;
    const joined = joinSafeRepoPath(resolvedAssetDir, c);
    if (!joined) continue;
    const url = `${assetRoot}/${joined}`;
    if (isAllowedGitHubCdnUrl(url, ['.png', '.webp', '.jpg', '.jpeg']) && !candidates.includes(url)) {
      candidates.push(url);
    }
    if (fullFallbackAssetBaseUrl && fallbackAssetRoot && fallbackAssetRoot !== assetRoot) {
      const fbUrl = `${fallbackAssetRoot}/${joined}`;
      if (isAllowedGitHubCdnUrl(fbUrl, ['.png', '.webp', '.jpg', '.jpeg'])) {
        fallbackAvatarCandidates.push(fbUrl);
      }
    }
  }
  for (const fbUrl of fallbackAvatarCandidates) {
    if (!candidates.includes(fbUrl)) {
      candidates.push(fbUrl);
    }
  }
  const badgeStyle = rawAvatar.badgeStyle === 'icon' ? 'icon' : 'portrait';

  const rawRender = isRecord(raw.render) ? raw.render : {};
  const rawShadow = isRecord(rawRender.bangsShadow) ? rawRender.bangsShadow : {};
  const bangsShadow = {
    alpha: typeof rawShadow.alpha === 'number' && Number.isFinite(rawShadow.alpha) ? rawShadow.alpha : 0.18,
    offsetY: typeof rawShadow.offsetY === 'number' && Number.isFinite(rawShadow.offsetY) ? rawShadow.offsetY : 10,
  };

  let eyeGaze: CharacterPack['render']['eyeGaze'];
  if (isRecord(rawRender.eyeGaze)) {
    const g = rawRender.eyeGaze;
    const num = (k: string, fb: number) => (typeof g[k] === 'number' && Number.isFinite(g[k] as number) ? (g[k] as number) : fb);
    eyeGaze = {
      irisX: num('irisX', 12),
      irisUpY: num('irisUpY', 9),
      irisDownY: num('irisDownY', 9),
      pupilX: num('pupilX', 14),
      pupilUpY: num('pupilUpY', 10),
      pupilDownY: num('pupilDownY', 10),
      highlightMainX: num('highlightMainX', 7),
      highlightMainY: num('highlightMainY', 5),
      highlightSubX: num('highlightSubX', 5),
      highlightSubY: num('highlightSubY', 4),
    };
  }

  const collarTop =
    typeof rawRender.collarTop === 'number' && rawRender.collarTop > 0 && rawRender.collarTop < 1
      ? rawRender.collarTop
      : undefined;
  const lashBend = rawRender.lashBend === true;
  const mouthLine = rawRender.mouthLine === true;

  const rawI18n = isRecord(raw.i18n) ? raw.i18n : {};
  const enCopy = parseRemoteCopy(rawI18n.en ?? rawI18n['zh-CN'], rawCharId);
  const zhCopy = parseRemoteCopy(rawI18n['zh-CN'] ?? rawI18n.en, enCopy.name);
  const i18n: CharacterPack['i18n'] = {
    'zh-CN': zhCopy,
    en: enCopy,
  };
  for (const loc of ['zh-TW', 'ja', 'ko'] as const) {
    if (isRecord(rawI18n[loc])) {
      (i18n as Record<PackLocale, CharacterPackCopy>)[loc] = parseRemoteCopy(rawI18n[loc], enCopy.name);
    }
  }

  const props: CharacterPropSpec[] = [];
  if (Array.isArray(raw.props)) {
    for (const p of raw.props) {
      if (!isRecord(p)) continue;
      const pid = cleanText(p.id, 32);
      const icon = cleanText(p.icon, 4) || '✨';
      const attach = p.attach as PropAttachAnchor;
      if (!pid || !VALID_PROP_ANCHORS.has(attach) || !isRecord(p.label)) continue;
      const zh = cleanText(p.label['zh-CN'], 24) || pid;
      const en = cleanText(p.label.en, 24) || zh;
      props.push({
        id: pid,
        icon,
        attach,
        label: { 'zh-CN': zh, en },
        keywords: cleanText(p.keywords, 64) || pid,
      });
    }
  }

  const accent =
    typeof raw.accent === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.accent.trim())
      ? raw.accent.trim()
      : '#2E7EF7';
  const license = cleanText(raw.license, 48) || 'See Repository License';
  const namespacedId = `gh:${opts.repo.spec}:${rawCharId}` as CharacterId;

  return {
    schema: 1,
    creator: parseCreator(raw.creator),
    id: namespacedId,
    order: opts.order ?? 100,
    accent,
    assetBase: fullAssetBaseUrl,
    rigUrl,
    avatar: { candidates, badgeStyle },
    render: {
      bangsShadow,
      eyeGaze,
      ...(collarTop !== undefined ? { collarTop } : {}),
      ...(lashBend ? { lashBend } : {}),
      ...(mouthLine ? { mouthLine } : {}),
    },
    props,
    license,
    i18n,
    remoteSource: {
      repoSpec: opts.repo.spec,
      repoUrl: opts.repo.repoUrl,
      author: opts.repo.owner,
      assetBaseUrl: fullAssetBaseUrl,
      fallbackAssetBaseUrl: fullFallbackAssetBaseUrl,
      fallbackRigUrl,
      isFloatingRef: !isPinnedGitRef(opts.fetchRef ?? opts.repo.ref),
      floatingSourceRef: !isPinnedGitRef(opts.repo.ref) ? opts.repo.ref : undefined,
      repoBaseUrl: assetRoot,
      fallbackRepoBaseUrl: fullFallbackAssetBaseUrl ? fallbackAssetRoot : undefined,
    },
  };
}

function throwIfAborted(signal?: AbortSignal): void {
  if (!signal?.aborted) return;
  const err = new Error('The operation was aborted.');
  err.name = 'AbortError';
  throw err;
}

async function fetchJsonWithFallback(
  urls: readonly string[],
  fetchImpl: typeof fetch,
  signal?: AbortSignal,
  cacheMode?: RequestCache
): Promise<{ json: unknown; baseIndex: number } | null> {
  for (let i = 0; i < urls.length; i++) {
    if (signal?.aborted) return null;
    try {
      const init: RequestInit = {};
      if (cacheMode) init.cache = cacheMode;
      if (signal) init.signal = signal;
      const res = await fetchImpl(urls[i], init);
      if (!res.ok) continue;
      const json = (await res.json()) as unknown;
      return { json, baseIndex: i };
    } catch {
      if (signal?.aborted) return null;
      // Try next CDN
    }
  }
  return null;
}

async function fetchTextWithFallback(
  urls: readonly string[],
  fetchImpl: typeof fetch,
  cacheMode?: RequestCache
): Promise<string | null> {
  for (const url of urls) {
    try {
      const init: RequestInit | undefined = cacheMode ? { cache: cacheMode } : undefined;
      const res = await fetchImpl(url, init);
      if (!res.ok) continue;
      const text = await res.text();
      if (text.length <= PACKAGE_LIMITS.maxSandboxCodeBytes) return text;
    } catch {
      // Try next CDN
    }
  }
  return null;
}

function extractSameRepoCommitSha(
  entryUrl: string | undefined,
  repo: ParsedGitHubRepo,
  entryPath: string
): string | null {
  if (!entryUrl) return null;
  let parsed: URL;
  try {
    parsed = new URL(entryUrl);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  const suffix = `/${entryPath}`;
  if (!parsed.pathname.endsWith(suffix)) return null;
  const basePath = parsed.pathname.slice(0, -suffix.length);
  const ownerLower = repo.owner.toLowerCase();
  const repoLower = repo.repo.toLowerCase();
  if (parsed.hostname === 'cdn.jsdelivr.net') {
    const prefix = `/gh/${ownerLower}/${repoLower}@`;
    if (!basePath.toLowerCase().startsWith(prefix)) return null;
    const sha = basePath.slice(prefix.length);
    return FULL_COMMIT_SHA_RE.test(sha) && sha !== GIT_NULL_SHA ? sha.toLowerCase() : null;
  }
  if (parsed.hostname === 'raw.githubusercontent.com') {
    const prefix = `/${ownerLower}/${repoLower}/`;
    if (!basePath.toLowerCase().startsWith(prefix)) return null;
    const sha = basePath.slice(prefix.length);
    return FULL_COMMIT_SHA_RE.test(sha) && sha !== GIT_NULL_SHA ? sha.toLowerCase() : null;
  }
  return null;
}

/** Fetches the source code for a sandbox plugin safely (enforcing size cap and host allowlist). */
export async function fetchSandboxPluginSource(
  plugin: LoadedSandboxPlugin,
  fetchImpl: typeof fetch = fetch
): Promise<string> {
  const repo = parseGitHubRepoSpec(plugin.repoSpec);
  if (!repo) throw new Error('Invalid plugin repo spec');
  const pinnedSha = extractSameRepoCommitSha(plugin.entryUrl, repo, plugin.entryPath);
  const fetchRepo = pinnedSha ? { ...repo, ref: pinnedSha } : repo;
  const [primary, fallback] = buildSmartRepoBaseUrls(fetchRepo, 'manifest');
  const candidates = [`${primary}/${plugin.entryPath}`, `${fallback}/${plugin.entryPath}`];
  if (plugin.entryUrl && candidates.includes(plugin.entryUrl)) {
    // Prefer the origin that already succeeded for langcore.json without expanding the allowlist
    candidates.sort((a, b) => (a === plugin.entryUrl ? -1 : b === plugin.entryUrl ? 1 : 0));
  }
  const urls = candidates.filter((u) =>
    isAllowedGitHubCdnUrl(u, ['.html', '.htm', '.js', '.mjs'])
  );
  const cacheMode: RequestCache | undefined = isPinnedGitRef(fetchRepo.ref) ? undefined : 'no-cache';
  const source = await fetchTextWithFallback(urls, fetchImpl, cacheMode);
  if (source === null) {
    throw new Error(`Failed to fetch sandbox plugin source (${plugin.entryPath})`);
  }
  return source;
}

/**
 * Fetches and parses a GitHub repository as a unified LangCore package.
 * Discovery order:
 * 1. `langcore.json` (unified manifest: characters + accessories + plugins)
 * 2. `accessories.json` (backward-compatible accessories-only repo)
 * 3. `pack.json` (standalone remote character pack repo)
 */
export async function fetchGitHubPackage(
  rawSpec: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
  options?: FetchGitHubPackageOptions
): Promise<LoadedGitHubPackage> {
  throwIfAborted(signal);
  const repo = parseGitHubRepoSpec(rawSpec);
  if (!repo) {
    throw new Error('Invalid GitHub repository format. Use owner/repo or https://github.com/owner/repo');
  }

  const resolvedSha = await resolveFloatingRefCommitSha(repo, fetchImpl, signal, options);
  throwIfAborted(signal);
  const fetchRepo: ParsedGitHubRepo = resolvedSha ? { ...repo, ref: resolvedSha } : repo;
  const repoBases = buildSmartRepoBaseUrls(fetchRepo, 'manifest');
  const manifestCacheMode: RequestCache | undefined = isPinnedGitRef(fetchRepo.ref) ? undefined : 'no-cache';

  // 1. Try langcore.json
  const langcoreRes = await fetchJsonWithFallback(
    repoBases.map((b) => `${b}/langcore.json`),
    fetchImpl,
    signal,
    manifestCacheMode
  );
  throwIfAborted(signal);

  if (langcoreRes && isRecord(langcoreRes.json)) {
    const obj = langcoreRes.json;
    if (obj.schema !== 1) {
      throw new Error('Unsupported langcore.json schema (expected schema: 1)');
    }
    const langcoreOrigin = selectOriginPair(repoBases, langcoreRes.baseIndex);
    const preferredBases: [string, string] = [langcoreOrigin.primary, langcoreOrigin.fallback];

    const parsedName = parseLocalizedField(obj.name, 48) ?? { fallback: repo.repo, localized: {} };
    const description = cleanText(obj.description, 180);
    const author = cleanText(obj.author, 48) || repo.owner;
    const license = cleanText(obj.license, 48) || '';

    // Parse characters[]
    const characters: CharacterPack[] = [];
    if (Array.isArray(obj.characters)) {
      let order = 100;
      for (const entry of obj.characters) {
        throwIfAborted(signal);
        if (characters.length >= PACKAGE_LIMITS.maxCharactersPerRepo) break;
        const packPath = isRecord(entry) ? entry.pack : typeof entry === 'string' ? entry : null;
        if (!isSafeRepoRelativePath(packPath, ['.json'])) continue;
        const packRes = await fetchJsonWithFallback(
          preferredBases.map((b) => `${b}/${packPath}`),
          fetchImpl,
          signal,
          manifestCacheMode
        );
        throwIfAborted(signal);
        if (!packRes) continue;
        const packOrigin = selectOriginPair(preferredBases, packRes.baseIndex);
        try {
          const charPack = parseRemoteCharacterPack(packRes.json, {
            repo,
            fetchRef: fetchRepo.ref,
            packPath,
            manifestBaseUrl: packOrigin.primary,
            assetBaseUrl: packOrigin.primary,
            fallbackAssetBaseUrl: packOrigin.fallback,
            order: order++,
          });
          characters.push(charPack);
        } catch {
          // Skip malformed character entry rather than failing the whole repo
        }
      }
    }

    // Parse accessories[] (inline array or delegate to parseAccessoriesManifest)
    let accessories: RepoAccessoryItem[] = [];
    if (Array.isArray(obj.accessories) && obj.accessories.length > 0) {
      const parsedAcc = parseAccessoriesManifest(
        { schema: 1, name: parsedName.fallback, author, license, items: obj.accessories },
        repo,
        langcoreOrigin.primary
      );
      accessories = parsedAcc.items;
    }

    // Parse plugins[]
    const plugins: LoadedPackagePlugin[] = [];
    if (Array.isArray(obj.plugins)) {
      const seenPluginIds = new Set<string>();
      for (const entry of obj.plugins) {
        if (plugins.length >= PACKAGE_LIMITS.maxPluginsPerRepo) break;
        if (!isRecord(entry)) continue;
        const pluginId = cleanText(entry.id, 48);
        if (!pluginId || !/^[A-Za-z0-9._-]+$/.test(pluginId) || seenPluginIds.has(pluginId)) continue;
        const kind = entry.kind === 'sandbox' ? 'sandbox' : 'declarative';
        const fallbackName = parseLocalizedField(entry.name, 40) ?? { fallback: pluginId, localized: {} };
        const fallbackDesc = cleanText(entry.description, 160);

        if (kind === 'declarative') {
          throwIfAborted(signal);
          if (!isSafeRepoRelativePath(entry.entry, ['.json'])) continue;
          const entryPath = entry.entry.trim().replace(/^\.\//, '');
          const pluginRes = await fetchJsonWithFallback(
            preferredBases.map((b) => `${b}/${entryPath}`),
            fetchImpl,
            signal,
            manifestCacheMode
          );
          throwIfAborted(signal);
          if (!pluginRes) continue;
          const pluginOrigin = selectOriginPair(preferredBases, pluginRes.baseIndex);
          const pluginDir = entryPath.includes('/') ? entryPath.slice(0, entryPath.lastIndexOf('/')) : '';
          try {
            const loaded = parseDeclarativePluginManifest(pluginRes.json, {
              repo,
              pluginId,
              pluginDir,
              entryPath,
              assetBaseUrl: pluginOrigin.primary,
              fallbackName,
              fallbackDescription: fallbackDesc,
            });
            seenPluginIds.add(pluginId);
            plugins.push(loaded);
          } catch {
            // Skip invalid plugin JSON
          }
        } else {
          if (!isSafeRepoRelativePath(entry.entry, ['.html', '.htm', '.js', '.mjs'])) continue;
          const entryPath = entry.entry.trim().replace(/^\.\//, '');
          const entryUrl = `${langcoreOrigin.primary}/${entryPath}`;
          if (!isAllowedGitHubCdnUrl(entryUrl, ['.html', '.htm', '.js', '.mjs'])) continue;

          const perms: PluginPermission[] = [];
          if (Array.isArray(entry.permissions)) {
            for (const p of entry.permissions) {
              if (typeof p === 'string' && PLUGIN_PERMISSION_SET.has(p) && !perms.includes(p as PluginPermission)) {
                perms.push(p as PluginPermission);
              }
            }
          }
          const rawUi = isRecord(entry.ui) ? entry.ui : {};
          const uiMode =
            rawUi.mode === 'widget' && perms.includes('ui:widget') ? 'widget' : 'headless';
          const widgetWidth =
            typeof rawUi.width === 'number' && Number.isFinite(rawUi.width)
              ? Math.max(180, Math.min(PACKAGE_LIMITS.maxWidgetWidth, Math.round(rawUi.width)))
              : 280;
          const widgetHeight =
            typeof rawUi.height === 'number' && Number.isFinite(rawUi.height)
              ? Math.max(100, Math.min(PACKAGE_LIMITS.maxWidgetHeight, Math.round(rawUi.height)))
              : 180;

          seenPluginIds.add(pluginId);
          plugins.push({
            kind: 'sandbox',
            id: pluginId,
            key: `${repo.spec}:plugin:${pluginId}`,
            name: fallbackName.fallback,
            names: fallbackName.localized,
            description: fallbackDesc,
            repoSpec: repo.spec,
            repoUrl: repo.repoUrl,
            entryPath,
            entryUrl,
            sourceUrl: `${repo.repoUrl}/blob/${fetchRepo.ref}/${entryPath}`,
            uiMode,
            widgetWidth,
            widgetHeight,
            permissions: perms,
          });
        }
      }
    }

    // Parse sarCards[]: paths to .sarcard.json files (the app's own export format). Pictures inside may be
    // data: URLs or paths relative to the card file; paths become checked GitHub CDN URLs.
    const sarCards: SarItem[] = [];
    if (Array.isArray(obj.sarCards)) {
      const seenFiles = new Set<string>();
      for (const entry of obj.sarCards) {
        throwIfAborted(signal);
        if (sarCards.length >= PACKAGE_LIMITS.maxSarCardsPerRepo) break;
        const rawPath = isRecord(entry) ? entry.file : entry;
        if (!isSafeRepoRelativePath(rawPath, ['.json'])) continue;
        const file = rawPath.trim().replace(/^\.\//, '');
        if (seenFiles.has(file)) continue;
        seenFiles.add(file);
        const cardRes = await fetchJsonWithFallback(
          preferredBases.map((b) => `${b}/${file}`),
          fetchImpl,
          signal,
          manifestCacheMode
        );
        throwIfAborted(signal);
        if (!cardRes) continue;
        const cardOrigin = selectOriginPair(preferredBases, cardRes.baseIndex);
        const dir = file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '';
        try {
          const item = itemFromFile(cardRes.json, (rel) => {
            const joined = joinSafeRepoPath(dir, rel);
            return joined ? `${cardOrigin.primary}/${joined}` : undefined;
          });
          sarCards.push({
            ...item,
            id: `${repo.spec}:sar:${file}`,
            createdAt: 0,
            author: item.author ?? author,
            source: { repoSpec: repo.spec, repoUrl: repo.repoUrl, file },
          });
        } catch {
          // Skip a malformed or unsafe card rather than failing the whole repo
        }
      }
    }

    return {
      repo,
      manifestKind: 'unified',
      name: parsedName.fallback,
      names: parsedName.localized,
      description,
      author,
      license,
      characters,
      accessories,
      plugins,
      sarCards,
    };
  }

  // 2. Fallback: accessories.json (backward compatible)
  const accRes = await fetchJsonWithFallback(
    repoBases.map((b) => `${b}/accessories.json`),
    fetchImpl,
    signal,
    manifestCacheMode
  );
  throwIfAborted(signal);
  if (accRes) {
    const accOrigin = selectOriginPair(repoBases, accRes.baseIndex);
    const loaded = parseAccessoriesManifest(accRes.json, repo, accOrigin.primary);
    return {
      repo,
      manifestKind: 'accessories',
      name: loaded.name,
      names: {},
      description: loaded.description,
      author: loaded.author,
      license: loaded.license,
      characters: [],
      accessories: loaded.items,
      plugins: [],
      sarCards: [],
    };
  }

  // 3. Fallback: standalone pack.json (character-only repo)
  const packRes = await fetchJsonWithFallback(
    repoBases.map((b) => `${b}/pack.json`),
    fetchImpl,
    signal,
    manifestCacheMode
  );
  throwIfAborted(signal);
  if (packRes) {
    const packOrigin = selectOriginPair(repoBases, packRes.baseIndex);
    const charPack = parseRemoteCharacterPack(packRes.json, {
      repo,
      fetchRef: fetchRepo.ref,
      packPath: 'pack.json',
      manifestBaseUrl: packOrigin.primary,
      assetBaseUrl: packOrigin.primary,
      fallbackAssetBaseUrl: packOrigin.fallback,
    });
    return {
      repo,
      manifestKind: 'character',
      name: charPack.i18n.en.name,
      names: { 'zh-CN': charPack.i18n['zh-CN'].name, en: charPack.i18n.en.name },
      description: charPack.i18n.en.tagline,
      author: repo.owner,
      license: charPack.license,
      characters: [charPack],
      accessories: [],
      plugins: [],
      sarCards: [],
    };
  }

  throw new Error(
    `Could not find langcore.json, accessories.json, or pack.json in ${repo.spec}. Ensure the repository is public.`
  );
}
