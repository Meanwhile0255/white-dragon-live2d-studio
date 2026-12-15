import type { Locale } from '../i18n/translations.ts';
import { PARAM_DEFINITIONS, type ParamId } from '../types/live2d.ts';
import type { AgentEase, AgentKeyframe } from '../types/agentDriver.ts';
import { getKeyframesDurationSec } from '../engine/agentTimeline.ts';
import {
  PACKAGE_LIMITS,
  isAllowedGitHubCdnUrl,
  isSafeCssGradient,
  joinSafeRepoPath,
  type DeclarativeExpressionPreset,
  type DeclarativeMotionPreset,
  type DeclarativeStageTheme,
  type LoadedDeclarativePlugin,
  type LocalizedText,
} from '../packages/packageProtocol.ts';
import type { ParsedGitHubRepo } from '../accessories/githubAccessoryRepo.ts';

const PARAM_BOUNDS = new Map<ParamId, { min: number; max: number; readOnly: boolean }>(
  PARAM_DEFINITIONS.map((def) => [
    def.id,
    { min: def.min, max: def.max, readOnly: def.readOnlyPhysics === true },
  ])
);

const VALID_EASES = new Set<AgentEase>(['linear', 'easeIn', 'easeOut', 'easeInOut']);
const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,48}$/;
const SAFE_HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function cleanShortText(raw: unknown, maxLen: number): string {
  if (typeof raw !== 'string') return '';
  return raw.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, maxLen);
}

export function parseLocalizedField(
  raw: unknown,
  maxLen = 36
): { fallback: string; localized: LocalizedText } | null {
  if (typeof raw === 'string') {
    const clean = cleanShortText(raw, maxLen);
    return clean ? { fallback: clean, localized: {} } : null;
  }
  if (isRecord(raw)) {
    const localized: LocalizedText = {};
    const locales: Locale[] = ['zh-CN', 'zh-TW', 'en', 'ja', 'ko'];
    for (const loc of locales) {
      const clean = cleanShortText(raw[loc], maxLen);
      if (clean) localized[loc] = clean;
    }
    const fallback =
      localized.en || localized['zh-CN'] || localized['zh-TW'] || localized.ja || localized.ko;
    return fallback ? { fallback, localized } : null;
  }
  return null;
}

/** Clamps and filters a partial Live2D parameter map against PARAM_DEFINITIONS bounds. */
export function sanitizeLive2DParamPatch(
  raw: unknown,
  allowReadOnlyPhysics = false
): Partial<Record<ParamId, number>> {
  if (!isRecord(raw)) return {};
  const out: Partial<Record<ParamId, number>> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== 'number' || !Number.isFinite(v)) continue;
    const bounds = PARAM_BOUNDS.get(k as ParamId);
    if (!bounds) continue;
    if (bounds.readOnly && !allowReadOnlyPhysics) continue;
    out[k as ParamId] = Math.max(bounds.min, Math.min(bounds.max, v));
  }
  return out;
}

function parseSafeKeyframes(raw: unknown): AgentKeyframe[] {
  if (!Array.isArray(raw)) return [];
  const keyframes: AgentKeyframe[] = [];
  for (const entry of raw) {
    if (keyframes.length >= PACKAGE_LIMITS.maxMotionKeyframes) break;
    if (!isRecord(entry)) continue;
    if (typeof entry.t !== 'number' || !Number.isFinite(entry.t) || entry.t < 0) continue;
    if (entry.t > PACKAGE_LIMITS.maxMotionDurationSec) continue;
    const params = sanitizeLive2DParamPatch(entry.params);
    if (Object.keys(params).length === 0) continue;
    const ease: AgentEase =
      typeof entry.ease === 'string' && VALID_EASES.has(entry.ease as AgentEase)
        ? (entry.ease as AgentEase)
        : 'easeInOut';
    keyframes.push({ t: entry.t, params, ease });
  }
  keyframes.sort((a, b) => a.t - b.t);
  return keyframes;
}

export function parseDeclarativePluginManifest(
  raw: unknown,
  opts: {
    repo: ParsedGitHubRepo;
    pluginId: string;
    pluginDir: string;
    entryPath: string;
    assetBaseUrl: string;
    fallbackName?: { fallback: string; localized: LocalizedText };
    fallbackDescription?: string;
  }
): LoadedDeclarativePlugin {
  if (!isRecord(raw)) {
    throw new Error(`Invalid declarative plugin JSON (${opts.entryPath})`);
  }
  if (raw.schema !== undefined && raw.schema !== 1) {
    throw new Error(`Unsupported declarative plugin schema (${opts.entryPath})`);
  }

  const parsedName =
    parseLocalizedField(raw.name, 40) ??
    opts.fallbackName ?? { fallback: opts.pluginId, localized: {} };
  const description =
    cleanShortText(raw.description, 160) || cleanShortText(opts.fallbackDescription, 160);

  const expressions: DeclarativeExpressionPreset[] = [];
  if (Array.isArray(raw.expressions)) {
    const seen = new Set<string>();
    for (const item of raw.expressions) {
      if (expressions.length >= PACKAGE_LIMITS.maxDeclarativeExpressions) break;
      if (!isRecord(item)) continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!SAFE_ID_RE.test(id) || seen.has(id)) continue;
      const params = sanitizeLive2DParamPatch(item.params);
      if (Object.keys(params).length === 0) continue;
      const label = parseLocalizedField(item.label ?? item.name, 24) ?? {
        fallback: id,
        localized: {},
      };
      const icon = cleanShortText(item.icon, 4) || '✨';
      seen.add(id);
      expressions.push({
        id,
        key: `${opts.repo.spec}:${opts.pluginId}:expr:${id}`,
        label: label.fallback,
        labels: label.localized,
        icon,
        params,
        repoSpec: opts.repo.spec,
        pluginId: opts.pluginId,
      });
    }
  }

  const motions: DeclarativeMotionPreset[] = [];
  if (Array.isArray(raw.motions)) {
    const seen = new Set<string>();
    for (const item of raw.motions) {
      if (motions.length >= PACKAGE_LIMITS.maxDeclarativeMotions) break;
      if (!isRecord(item)) continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!SAFE_ID_RE.test(id) || seen.has(id)) continue;
      const keyframes = parseSafeKeyframes(item.keyframes);
      if (keyframes.length < 2) continue;
      const durationSec = Math.max(0.2, getKeyframesDurationSec(keyframes));
      const label = parseLocalizedField(item.label ?? item.name, 24) ?? {
        fallback: id,
        localized: {},
      };
      const icon = cleanShortText(item.icon, 4) || '🎬';
      seen.add(id);
      motions.push({
        id,
        key: `${opts.repo.spec}:${opts.pluginId}:motion:${id}`,
        label: label.fallback,
        labels: label.localized,
        icon,
        loop: item.loop === true,
        durationSec,
        keyframes,
        repoSpec: opts.repo.spec,
        pluginId: opts.pluginId,
      });
    }
  }

  const themes: DeclarativeStageTheme[] = [];
  if (Array.isArray(raw.themes)) {
    const seen = new Set<string>();
    for (const item of raw.themes) {
      if (themes.length >= PACKAGE_LIMITS.maxDeclarativeThemes) break;
      if (!isRecord(item)) continue;
      const id = typeof item.id === 'string' ? item.id.trim() : '';
      if (!SAFE_ID_RE.test(id) || seen.has(id)) continue;
      const backgroundCss = isSafeCssGradient(item.backgroundCss) ? item.backgroundCss.trim() : undefined;
      let backgroundImageUrl: string | undefined;
      if (typeof item.backgroundImage === 'string' && item.backgroundImage.trim()) {
        const joined = joinSafeRepoPath(opts.pluginDir, item.backgroundImage);
        if (joined && /\.(?:png|webp|jpg|jpeg)$/i.test(joined)) {
          const candidate = `${opts.assetBaseUrl.replace(/\/+$/, '')}/${joined}`;
          if (isAllowedGitHubCdnUrl(candidate, ['.png', '.webp', '.jpg', '.jpeg'])) {
            backgroundImageUrl = candidate;
          }
        }
      }
      if (!backgroundCss && !backgroundImageUrl) continue;
      const label = parseLocalizedField(item.label ?? item.name, 24) ?? {
        fallback: id,
        localized: {},
      };
      const accent =
        typeof item.accent === 'string' && SAFE_HEX_COLOR_RE.test(item.accent.trim())
          ? item.accent.trim()
          : undefined;
      seen.add(id);
      themes.push({
        id,
        key: `${opts.repo.spec}:${opts.pluginId}:theme:${id}`,
        label: label.fallback,
        labels: label.localized,
        backgroundCss,
        backgroundImageUrl,
        accent,
        repoSpec: opts.repo.spec,
        pluginId: opts.pluginId,
      });
    }
  }

  return {
    kind: 'declarative',
    id: opts.pluginId,
    key: `${opts.repo.spec}:plugin:${opts.pluginId}`,
    name: parsedName.fallback,
    names: parsedName.localized,
    description,
    repoSpec: opts.repo.spec,
    repoUrl: opts.repo.repoUrl,
    sourceUrl: `${opts.repo.repoUrl}/blob/${opts.repo.ref}/${opts.entryPath}`,
    expressions,
    motions,
    themes,
  };
}
