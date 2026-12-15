import type { Locale } from '../i18n/translations.ts';
import type { ParamId } from '../types/live2d.ts';
import type { AgentKeyframe } from '../types/agentDriver.ts';
import type { CharacterPack } from '../characters/types.ts';
import type { ParsedGitHubRepo, RepoAccessoryItem } from '../accessories/githubAccessoryRepo.ts';
import type { SarItem } from '../sarCard/sarPresets.ts';

export const PACKAGE_TEMPLATE_REPO_SPEC = 'Misakago/langcore-live2d-package-template';
export const PACKAGE_TEMPLATE_REPO_URL = `https://github.com/${PACKAGE_TEMPLATE_REPO_SPEC}`;
export const PACKAGE_REPOS_STORAGE_KEY = 'langcore:github-packages:v1';

export const PACKAGE_LIMITS = {
  maxRepos: 8,
  maxCharactersPerRepo: 8,
  maxAccessoriesPerRepo: 48,
  maxPluginsPerRepo: 8,
  maxSarCardsPerRepo: 24,
  maxRemoteRigParts: 128,
  maxRemoteCanvasDim: 4096,
  maxDeclarativeExpressions: 24,
  maxDeclarativeMotions: 16,
  maxDeclarativeThemes: 12,
  maxMotionKeyframes: 120,
  maxMotionDurationSec: 60,
  maxSandboxCodeBytes: 150_000,
  maxPluginStorageBytes: 65_536,
  maxPluginStorageKeys: 32,
  maxRpcCallsPerSec: 60,
  maxWidgetWidth: 340,
  maxWidgetHeight: 320,
} as const;

export type PluginPermission =
  | 'params:read'
  | 'params:write'
  | 'expressions:trigger'
  | 'timeline:play'
  | 'ui:widget'
  | 'storage:scoped';

export const ALL_PLUGIN_PERMISSIONS: readonly PluginPermission[] = [
  'params:read',
  'params:write',
  'expressions:trigger',
  'timeline:play',
  'ui:widget',
  'storage:scoped',
];

export const PLUGIN_PERMISSION_SET: ReadonlySet<string> = new Set(ALL_PLUGIN_PERMISSIONS);

export type LocalizedText = Partial<Record<Locale, string>>;

export interface DeclarativeExpressionPreset {
  id: string;
  key: string;
  label: string;
  labels: LocalizedText;
  icon: string;
  params: Partial<Record<ParamId, number>>;
  repoSpec: string;
  pluginId: string;
}

export interface DeclarativeMotionPreset {
  id: string;
  key: string;
  label: string;
  labels: LocalizedText;
  icon: string;
  loop: boolean;
  durationSec: number;
  keyframes: AgentKeyframe[];
  repoSpec: string;
  pluginId: string;
}

export interface DeclarativeStageTheme {
  id: string;
  key: string;
  label: string;
  labels: LocalizedText;
  /** Safe CSS gradient string or validated remote PNG/WebP URL. */
  backgroundCss?: string;
  backgroundImageUrl?: string;
  accent?: string;
  repoSpec: string;
  pluginId: string;
}

export interface LoadedDeclarativePlugin {
  kind: 'declarative';
  id: string;
  key: string;
  name: string;
  names: LocalizedText;
  description: string;
  repoSpec: string;
  repoUrl: string;
  sourceUrl: string;
  expressions: DeclarativeExpressionPreset[];
  motions: DeclarativeMotionPreset[];
  themes: DeclarativeStageTheme[];
}

export interface LoadedSandboxPlugin {
  kind: 'sandbox';
  id: string;
  key: string;
  name: string;
  names: LocalizedText;
  description: string;
  repoSpec: string;
  repoUrl: string;
  entryPath: string;
  entryUrl: string;
  sourceUrl: string;
  uiMode: 'headless' | 'widget';
  widgetWidth: number;
  widgetHeight: number;
  permissions: PluginPermission[];
}

export type LoadedPackagePlugin = LoadedDeclarativePlugin | LoadedSandboxPlugin;

export interface LoadedGitHubPackage {
  repo: ParsedGitHubRepo;
  manifestKind: 'unified' | 'accessories' | 'character';
  name: string;
  names: LocalizedText;
  description: string;
  author: string;
  license: string;
  characters: CharacterPack[];
  accessories: RepoAccessoryItem[];
  plugins: LoadedPackagePlugin[];
  /** SAR cards, card art and effects listed under `sarCards` (read-only workshop items). */
  sarCards: SarItem[];
}

export function resolveLocalizedText(fallback: string, localized: LocalizedText | undefined, locale: Locale): string {
  if (!localized) return fallback;
  return localized[locale] || localized.en || localized['zh-CN'] || fallback;
}

/** Checks if a git ref looks like an immutable tag (v1.2.3) or commit SHA (7-40 hex chars). */
export function isPinnedGitRef(ref: string): boolean {
  const trimmed = ref.trim();
  if (/^[0-9a-f]{7,40}$/i.test(trimmed)) return true;
  if (/^v?\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(trimmed)) return true;
  return false;
}

const SAFE_REL_PATH_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*$/;

/** Validates a relative path inside a GitHub repo against traversal and disallowed extensions. */
export function isSafeRepoRelativePath(
  rawPath: unknown,
  allowedExts: readonly string[]
): rawPath is string {
  if (typeof rawPath !== 'string') return false;
  const cleaned = rawPath.trim().replace(/^\.\//, '');
  if (!cleaned || cleaned.length > 240) return false;
  if (cleaned.includes('..') || cleaned.includes('\\') || cleaned.includes('//')) return false;
  if (!SAFE_REL_PATH_RE.test(cleaned)) return false;
  const lower = cleaned.toLowerCase();
  return allowedExts.some((ext) => lower.endsWith(ext));
}

/** Validates an HTTPS URL strictly hosted on GitHub raw or jsDelivr GitHub CDN. */
export function isAllowedGitHubCdnUrl(rawUrl: string, allowedExts?: readonly string[]): boolean {
  if (rawUrl.includes('..') || rawUrl.includes('\\')) return false;
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  if (parsed.hostname !== 'raw.githubusercontent.com' && parsed.hostname !== 'cdn.jsdelivr.net') {
    return false;
  }
  if (parsed.hostname === 'cdn.jsdelivr.net' && !parsed.pathname.startsWith('/gh/')) {
    return false;
  }
  if (parsed.pathname.includes('..') || parsed.pathname.includes('\\')) return false;
  if (allowedExts && allowedExts.length > 0) {
    const lower = parsed.pathname.toLowerCase();
    if (!allowedExts.some((ext) => lower.endsWith(ext))) return false;
  }
  return true;
}

/** Joins a relative path onto a repo directory safely (without leaving repo root). */
export function joinSafeRepoPath(dirPath: string, relPath: string): string | null {
  const cleanRel = relPath.trim().replace(/^\.\//, '');
  if (!cleanRel || cleanRel.includes('..') || cleanRel.includes('\\') || cleanRel.startsWith('/')) {
    return null;
  }
  const cleanDir = dirPath.trim().replace(/^\.\//, '').replace(/^\/+|\/+$/g, '');
  const joined = cleanDir ? `${cleanDir}/${cleanRel}` : cleanRel;
  if (joined.includes('..') || joined.includes('//') || !SAFE_REL_PATH_RE.test(joined)) {
    return null;
  }
  return joined;
}

/** Validates a CSS gradient string strictly (blocks url(), expression(), semicolons, quotes). */
export function isSafeCssGradient(raw: unknown): raw is string {
  if (typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 320) return false;
  if (/[;{}<>'"\\]|url\s*\(|expression\s*\(|javascript:/i.test(trimmed)) return false;
  return /^(linear-gradient|radial-gradient|conic-gradient)\([^()]*(\([^()]*\)[^()]*)*\)$/i.test(trimmed) ||
    /^#[0-9a-f]{3,8}$/i.test(trimmed);
}
