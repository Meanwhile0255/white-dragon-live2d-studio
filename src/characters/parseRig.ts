import type { Live2DPartMeta, PartRect } from '../types/live2d';
import type { CharacterId, ParsedRigManifest, RigBustConfig, RigCapabilities } from './types';
import { normalizeManifestPartOpacity } from '../engine/eyeLayerOpacity.ts';
import { isHead9AxisEligiblePart } from '../engine/partRole.ts';
import {
  HEAD_9_AXIS_GROUP_IDS,
  HEAD_9_AXIS_POSE_KEYS,
  type AngleOpacityAxisRule,
  type Head9AxisGridPose,
  type Head9AxisGridSet,
  type Head9AxisGroupDeform,
  type Head9AxisGroupId,
  type Head9AxisPoseKey,
  type PartAngleOpacity,
  type PartZShiftByAngleX,
  type RigHead9AxisConfig,
} from '../engine/head9Axis.ts';
import { normalizeTongueManifestOpacity } from '../engine/tongueOut.ts';

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function asNumber(v: unknown, field: string): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) {
    throw new Error(`Invalid numeric field "${field}" in rig.json`);
  }
  return v;
}

function asString(v: unknown, field: string): string {
  if (typeof v !== 'string' || v.length === 0) {
    throw new Error(`Invalid string field "${field}" in rig.json`);
  }
  return v;
}

function asPair(v: unknown, field: string): [number, number] {
  if (!Array.isArray(v) || v.length < 2) {
    throw new Error(`Invalid coordinate pair "${field}" in rig.json`);
  }
  return [asNumber(v[0], `${field}[0]`), asNumber(v[1], `${field}[1]`)];
}

function toCanvasPixels(pair: [number, number], width: number, height: number): [number, number] {
  if (pair[0] <= 1.5 && pair[1] <= 1.5) {
    return [pair[0] * width, pair[1] * height];
  }
  return [pair[0], pair[1]];
}

const VALID_GROUPS = new Set<Live2DPartMeta['group']>(['hair', 'head', 'face', 'accessory', 'body']);

function fnv1aHash(str: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

/** Torso layers that can host a chest region (the parts the bust field deforms). */
export function isBustTorsoPartId(id: string): boolean {
  return (
    id === 'body_inner' ||
    id.startsWith('body_') ||
    id.startsWith('jacket_torso') ||
    id.startsWith('bodice_')
  );
}

/**
 * Resolves the chest region for the local bust mesh-deformation field.
 *
 * Explicit `bust` blocks in rig.json win. They follow the same unit convention as the pivots:
 * schema 2 = canvas pixels; schema 1 = normalized (points by W/H, radius by W/H).
 * Without one, the region is estimated from the face landmarks (one "eye-to-neck" unit below
 * the neck, slightly wider than the eyes) at a conservative amount, so community rigs still
 * work. Rigs without any torso layer get null and the feature stays off.
 * `"bust": false` or `null` turns it off explicitly; any other non-object value throws.
 */
export function resolveRigBust(
  raw: unknown,
  schema: 1 | 2,
  canvasWidth: number,
  canvasHeight: number,
  neckPivot: readonly [number, number],
  eyeLCenter: readonly [number, number],
  eyeRCenter: readonly [number, number],
  parts: readonly Live2DPartMeta[]
): RigBustConfig | null {
  // Explicit opt-out; anything else that isn't an object is an authoring error, not "estimate".
  if (raw === false || raw === null) return null;
  if (raw !== undefined && !isRecord(raw)) {
    throw new Error('Invalid "bust" in rig.json: expected an object, false, or null');
  }
  if (!parts.some((p) => isBustTorsoPartId(p.id))) return null;

  if (isRecord(raw)) {
    const left = asPair(raw.left, 'bust.left');
    const right = asPair(raw.right, 'bust.right');
    const radius = asPair(raw.radius, 'bust.radius');
    const normalized = schema === 1 && left[0] <= 1.5 && left[1] <= 1.5 && right[0] <= 1.5 && right[1] <= 1.5;
    const sx = normalized ? canvasWidth : 1;
    const sy = normalized ? canvasHeight : 1;
    const rNorm = normalized && radius[0] <= 1.5 && radius[1] <= 1.5;
    const amountRaw = raw.amount === undefined ? 1 : asNumber(raw.amount, 'bust.amount');
    return {
      left: [left[0] * sx, left[1] * sy],
      right: [right[0] * sx, right[1] * sy],
      radius: [
        Math.max(4, radius[0] * (rNorm ? canvasWidth : 1)),
        Math.max(4, radius[1] * (rNorm ? canvasHeight : 1)),
      ],
      amount: Math.max(0, Math.min(2, amountRaw)),
      explicit: true,
    };
  }

  const eyeY = (eyeLCenter[1] + eyeRCenter[1]) * 0.5;
  const headUnit = Math.max(24, neckPivot[1] - eyeY);
  const eyeHalf = Math.max(12, Math.abs(eyeLCenter[0] - eyeRCenter[0]) * 0.5);
  const leftSign = eyeLCenter[0] >= eyeRCenter[0] ? 1 : -1;
  const halfSep = eyeHalf * 1.2;
  const cy = neckPivot[1] + headUnit * 1.05;
  const rx = halfSep * 0.95;
  return {
    left: [neckPivot[0] + leftSign * halfSep, cy],
    right: [neckPivot[0] - leftSign * halfSep, cy],
    radius: [rx, rx * 0.92],
    amount: 0.6,
    explicit: false,
  };
}

const VALID_HEAD_9_AXIS_POSE_KEYS = new Set<string>(HEAD_9_AXIS_POSE_KEYS);
const VALID_HEAD_9_AXIS_GROUP_IDS = new Set<string>(HEAD_9_AXIS_GROUP_IDS);
const VALID_ANGLE_OPACITY_AXIS_KEYS = new Set([
  'minOpacity',
  'maxOpacity',
  'fadeInStart',
  'fadeInEnd',
  'fadeOutStart',
  'fadeOutEnd',
]);
const VALID_BOUNDS_KEYS = new Set(['x', 'y', 'w', 'h']);

function parseAngleOpacityAxisRule(raw: unknown, field: string): AngleOpacityAxisRule {
  if (!isRecord(raw)) {
    throw new Error(`Invalid "${field}" in rig.json: expected an object`);
  }
  for (const key of Object.keys(raw)) {
    if (!VALID_ANGLE_OPACITY_AXIS_KEYS.has(key)) {
      throw new Error(`Unknown key "${key}" in "${field}"`);
    }
  }
  const minOpacity = raw.minOpacity === undefined ? 0 : asNumber(raw.minOpacity, `${field}.minOpacity`);
  const maxOpacity = raw.maxOpacity === undefined ? 1 : asNumber(raw.maxOpacity, `${field}.maxOpacity`);
  if (minOpacity < 0 || minOpacity > 1 || maxOpacity < 0 || maxOpacity > 1 || minOpacity > maxOpacity) {
    throw new Error(`Invalid opacity range in "${field}": expected 0 <= minOpacity <= maxOpacity <= 1`);
  }

  const hasFadeIn = raw.fadeInStart !== undefined || raw.fadeInEnd !== undefined;
  const hasFadeOut = raw.fadeOutStart !== undefined || raw.fadeOutEnd !== undefined;
  if (!hasFadeIn && !hasFadeOut) {
    throw new Error(`Invalid "${field}": expected fadeInStart/fadeInEnd and/or fadeOutStart/fadeOutEnd`);
  }

  let fadeInStart: number | undefined;
  let fadeInEnd: number | undefined;
  if (hasFadeIn) {
    fadeInStart = asNumber(raw.fadeInStart, `${field}.fadeInStart`);
    fadeInEnd = asNumber(raw.fadeInEnd, `${field}.fadeInEnd`);
    if (fadeInStart >= fadeInEnd) {
      throw new Error(`Invalid "${field}": fadeInStart must be less than fadeInEnd`);
    }
  }

  let fadeOutStart: number | undefined;
  let fadeOutEnd: number | undefined;
  if (hasFadeOut) {
    fadeOutStart = asNumber(raw.fadeOutStart, `${field}.fadeOutStart`);
    fadeOutEnd = asNumber(raw.fadeOutEnd, `${field}.fadeOutEnd`);
    if (fadeOutStart >= fadeOutEnd) {
      throw new Error(`Invalid "${field}": fadeOutStart must be less than fadeOutEnd`);
    }
  }

  if (fadeInEnd !== undefined && fadeOutStart !== undefined && fadeInEnd > fadeOutStart) {
    throw new Error(`Invalid "${field}": fadeInEnd must be <= fadeOutStart`);
  }

  return {
    minOpacity,
    maxOpacity,
    ...(fadeInStart !== undefined ? { fadeInStart, fadeInEnd } : {}),
    ...(fadeOutStart !== undefined ? { fadeOutStart, fadeOutEnd } : {}),
  };
}

function parsePartAngleOpacity(raw: unknown, field: string): PartAngleOpacity {
  if (!isRecord(raw)) {
    throw new Error(`Invalid "${field}" in rig.json: expected an object`);
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'x' && key !== 'y') {
      throw new Error(`Unknown key "${key}" in "${field}"`);
    }
  }
  const x = raw.x !== undefined ? parseAngleOpacityAxisRule(raw.x, `${field}.x`) : undefined;
  const y = raw.y !== undefined ? parseAngleOpacityAxisRule(raw.y, `${field}.y`) : undefined;
  if (!x && !y) {
    throw new Error(`Invalid "${field}": expected at least one of "x" or "y"`);
  }
  return { ...(x ? { x } : {}), ...(y ? { y } : {}) };
}

function parsePartZShiftByAngleX(raw: unknown, field: string): PartZShiftByAngleX {
  if (!isRecord(raw)) {
    throw new Error(`Invalid "${field}" in rig.json: expected an object`);
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'neg' && key !== 'pos' && key !== 'threshold') {
      throw new Error(`Unknown key "${key}" in "${field}"`);
    }
  }
  const neg = raw.neg === undefined ? 0 : asNumber(raw.neg, `${field}.neg`);
  const pos = raw.pos === undefined ? 0 : asNumber(raw.pos, `${field}.pos`);
  const threshold = raw.threshold === undefined ? 12 : asNumber(raw.threshold, `${field}.threshold`);
  if (threshold < 0 || threshold > 30) {
    throw new Error(`Invalid "${field}.threshold": expected a number in [0, 30]`);
  }
  if (neg === 0 && pos === 0) {
    throw new Error(`Invalid "${field}": at least one of "neg" or "pos" must be non-zero`);
  }
  return { neg, pos, threshold };
}

function parseGrid16(raw: unknown, field: string, maxAbsDelta: number): number[] {
  if (!Array.isArray(raw) || raw.length !== 16) {
    throw new Error(`Invalid "${field}" in rig.json: expected a 16-number 4x4 grid`);
  }
  const out = new Array<number>(16);
  for (let i = 0; i < 16; i++) {
    const val = asNumber(raw[i], `${field}[${i}]`);
    if (Math.abs(val) > maxAbsDelta) {
      throw new Error(`Invalid "${field}[${i}]": delta magnitude exceeds limit (${maxAbsDelta}px)`);
    }
    out[i] = val;
  }
  return out;
}

function parseHead9AxisGridPose(
  raw: unknown,
  field: string,
  maxAbsDelta: number
): Head9AxisGridPose {
  if (!isRecord(raw)) {
    throw new Error(`Invalid "${field}" in rig.json: expected an object with dx and dy`);
  }
  for (const key of Object.keys(raw)) {
    if (key !== 'dx' && key !== 'dy') {
      throw new Error(`Unknown key "${key}" in "${field}"`);
    }
  }
  return {
    dx: parseGrid16(raw.dx, `${field}.dx`, maxAbsDelta),
    dy: parseGrid16(raw.dy, `${field}.dy`, maxAbsDelta),
  };
}

function parseHead9AxisGridSet(
  raw: Record<string, unknown>,
  field: string,
  maxAbsDelta: number,
  ignoreKeys?: ReadonlySet<string>
): Head9AxisGridSet {
  const out: Partial<Record<Head9AxisPoseKey, Head9AxisGridPose>> = {};
  let poseCount = 0;
  for (const [key, value] of Object.entries(raw)) {
    if (ignoreKeys?.has(key) || value === undefined) continue;
    if (!VALID_HEAD_9_AXIS_POSE_KEYS.has(key)) {
      throw new Error(`Unknown pose key "${key}" in "${field}"`);
    }
    out[key as Head9AxisPoseKey] = parseHead9AxisGridPose(value, `${field}.${key}`, maxAbsDelta);
    poseCount++;
  }
  if (poseCount === 0) {
    throw new Error(`Invalid "${field}": expected at least one 3x3 pose grid`);
  }
  return out;
}

const GROUP_META_KEYS = new Set(['bounds', 'exclude']);
const HEAD_9_AXIS_ROOT_KEYS = new Set(['version', 'parallaxScale', 'groups', 'parts']);

function resolveRigHead9Axis(
  raw: unknown,
  parts: readonly Live2DPartMeta[],
  canvasWidth: number,
  canvasHeight: number
): RigHead9AxisConfig | null {
  if (raw === undefined || raw === false || raw === null) return null;
  if (!isRecord(raw)) {
    throw new Error('Invalid "head9Axis" in rig.json: expected an object, false, or null');
  }
  for (const key of Object.keys(raw)) {
    if (!HEAD_9_AXIS_ROOT_KEYS.has(key)) {
      throw new Error(`Unknown key "${key}" in "head9Axis"`);
    }
  }
  if (raw.version !== undefined && raw.version !== 1) {
    throw new Error(`Unsupported "head9Axis.version" in rig.json: ${String(raw.version)}`);
  }
  const parallaxScale =
    raw.parallaxScale === undefined ? 1 : asNumber(raw.parallaxScale, 'head9Axis.parallaxScale');
  if (parallaxScale < 0 || parallaxScale > 1) {
    throw new Error('Invalid "head9Axis.parallaxScale": expected a number in [0, 1]');
  }

  const maxAbsDelta = Math.max(canvasWidth, canvasHeight) * 2;
  const partById = new Map(parts.map((p) => [p.id, p]));
  const parsedParts: Record<string, Head9AxisGridSet> = {};
  if (raw.parts !== undefined) {
    if (!isRecord(raw.parts)) {
      throw new Error('Invalid "head9Axis.parts" in rig.json: expected an object');
    }
    for (const [partId, rawGrid] of Object.entries(raw.parts)) {
      const targetPart = partById.get(partId);
      if (!targetPart) {
        throw new Error(`Unknown part "${partId}" in "head9Axis.parts"`);
      }
      if (!isHead9AxisEligiblePart(targetPart)) {
        throw new Error(
          `Invalid part "${partId}" in "head9Axis.parts": part is not bound to the head transform`
        );
      }
      if (!isRecord(rawGrid)) {
        throw new Error(`Invalid "head9Axis.parts.${partId}": expected an object`);
      }
      Object.defineProperty(parsedParts, partId, {
        value: parseHead9AxisGridSet(rawGrid, `head9Axis.parts.${partId}`, maxAbsDelta),
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }

  const parsedGroups: Partial<Record<Head9AxisGroupId, Head9AxisGroupDeform>> = {};
  if (raw.groups !== undefined) {
    if (!isRecord(raw.groups)) {
      throw new Error('Invalid "head9Axis.groups" in rig.json: expected an object');
    }
    for (const [groupKey, rawGroup] of Object.entries(raw.groups)) {
      if (!VALID_HEAD_9_AXIS_GROUP_IDS.has(groupKey)) {
        throw new Error(`Invalid group "${groupKey}" in "head9Axis.groups"`);
      }
      if (!isRecord(rawGroup)) {
        throw new Error(`Invalid "head9Axis.groups.${groupKey}": expected an object`);
      }

      let exclude: string[] | undefined;
      if (rawGroup.exclude !== undefined) {
        if (
          !Array.isArray(rawGroup.exclude) ||
          rawGroup.exclude.some((id) => typeof id !== 'string' || id.length === 0)
        ) {
          throw new Error(
            `Invalid "head9Axis.groups.${groupKey}.exclude": expected an array of non-empty part IDs`
          );
        }
        for (const excludedId of rawGroup.exclude) {
          if (!partById.has(excludedId)) {
            throw new Error(
              `Unknown part "${excludedId}" in "head9Axis.groups.${groupKey}.exclude"`
            );
          }
        }
        exclude = [...rawGroup.exclude];
      }

      const excludeSet = exclude ? new Set(exclude) : null;
      let hasBindablePart = false;
      for (const p of parts) {
        if (p.group !== groupKey) continue;
        if (excludeSet?.has(p.id)) continue;
        if (!isHead9AxisEligiblePart(p)) continue;
        hasBindablePart = true;
        break;
      }
      if (!hasBindablePart) {
        throw new Error(
          `Invalid "head9Axis.groups.${groupKey}": no bindable head-attached parts found`
        );
      }

      let bounds: PartRect | undefined;
      if (rawGroup.bounds !== undefined) {
        if (!isRecord(rawGroup.bounds)) {
          throw new Error(`Invalid "head9Axis.groups.${groupKey}.bounds": expected an object`);
        }
        for (const key of Object.keys(rawGroup.bounds)) {
          if (!VALID_BOUNDS_KEYS.has(key)) {
            throw new Error(`Unknown key "${key}" in "head9Axis.groups.${groupKey}.bounds"`);
          }
        }
        const bx = asNumber(rawGroup.bounds.x, `head9Axis.groups.${groupKey}.bounds.x`);
        const by = asNumber(rawGroup.bounds.y, `head9Axis.groups.${groupKey}.bounds.y`);
        const bw = asNumber(rawGroup.bounds.w, `head9Axis.groups.${groupKey}.bounds.w`);
        const bh = asNumber(rawGroup.bounds.h, `head9Axis.groups.${groupKey}.bounds.h`);
        if (bw <= 0 || bh <= 0) {
          throw new Error(`Invalid "head9Axis.groups.${groupKey}.bounds": w and h must be positive`);
        }
        bounds = { x: bx, y: by, w: bw, h: bh };
      }

      const gridSet = parseHead9AxisGridSet(
        rawGroup,
        `head9Axis.groups.${groupKey}`,
        maxAbsDelta,
        GROUP_META_KEYS
      );
      parsedGroups[groupKey as Head9AxisGroupId] = {
        ...gridSet,
        ...(bounds ? { bounds } : {}),
        ...(exclude && exclude.length > 0 ? { exclude } : {}),
      };
    }
  }

  if (Object.keys(parsedParts).length === 0 && Object.keys(parsedGroups).length === 0) {
    throw new Error('Invalid "head9Axis" in rig.json: expected at least one part or group grid');
  }

  return {
    version: 1,
    parallaxScale,
    groups: parsedGroups,
    parts: parsedParts,
  };
}

function fingerprintAxisOpacity(rule: AngleOpacityAxisRule): string {
  return `${rule.minOpacity.toFixed(3)},${rule.maxOpacity.toFixed(3)},${rule.fadeInStart ?? ''},${rule.fadeInEnd ?? ''},${rule.fadeOutStart ?? ''},${rule.fadeOutEnd ?? ''}`;
}

function fingerprintPartAngleOpacity(ao: PartAngleOpacity): string {
  return `${ao.x ? `x(${fingerprintAxisOpacity(ao.x)})` : ''}${ao.y ? `y(${fingerprintAxisOpacity(ao.y)})` : ''}`;
}

function fingerprintGridSet(gridSet: Head9AxisGridSet): string {
  const tokens: string[] = [];
  for (const key of HEAD_9_AXIS_POSE_KEYS) {
    const pose = gridSet[key];
    if (!pose) continue;
    tokens.push(`${key}:${Array.from(pose.dx, (n) => n.toFixed(2)).join(',')};${Array.from(pose.dy, (n) => n.toFixed(2)).join(',')}`);
  }
  return tokens.join('/');
}

function fingerprintHead9Axis(cfg: RigHead9AxisConfig | null): string {
  if (!cfg) return 'no9axis';
  return JSON.stringify({
    v: cfg.version,
    ps: cfg.parallaxScale,
    groups: HEAD_9_AXIS_GROUP_IDS.filter((g) => cfg.groups[g]).map((g) => {
      const entry = cfg.groups[g]!;
      return {
        g,
        b: entry.bounds
          ? [entry.bounds.x, entry.bounds.y, entry.bounds.w, entry.bounds.h]
          : null,
        ex: entry.exclude ?? [],
        grid: fingerprintGridSet(entry),
      };
    }),
    parts: Object.keys(cfg.parts)
      .sort()
      .map((id) => [id, fingerprintGridSet(cfg.parts[id])]),
  });
}

export function deriveRigCapabilities(
  parts: readonly Live2DPartMeta[],
  bust: RigBustConfig | null = null,
  head9Axis: RigHead9AxisConfig | null = null
): RigCapabilities {
  let catEars = false;
  let whaleTail = false;
  let headFins = false;
  let starryEyes = false;
  let hasPartHead9Axis = false;

  for (const p of parts) {
    const id = p.id;
    if (id.startsWith('cat_ear')) catEars = true;
    if (id.startsWith('whale_tail')) whaleTail = true;
    if (id.startsWith('head_fin')) headFins = true;
    if (id.endsWith('_starry')) starryEyes = true;
    if (p.angleOpacity || p.zShiftByAngleX) hasPartHead9Axis = true;
  }

  return {
    ledGlow: catEars,
    whaleTail,
    headFins,
    catEars,
    starryEyes,
    bust: bust !== null && bust.amount > 0,
    head9Axis: head9Axis !== null || hasPartHead9Axis,
  };
}

export interface RemoteRigRebindConfig {
  readonly owner: string;
  readonly repo: string;
  /** Original floating ref from the package spec (e.g. `main`). */
  readonly floatingRef: string;
  /** Selected repo-root CDN URL to rebind matching absolute URLs onto (e.g. `https://cdn.jsdelivr.net/gh/o/r@<sha>`). */
  readonly targetRepoBaseUrl: string;
}

export interface ParseRigOptions {
  /** When loading a remote GitHub character rig, resolves relative part paths against this HTTPS CDN base URL. */
  assetBaseUrl?: string;
  /** Maximum number of parts allowed (guards client GPU memory for untrusted remote rigs). */
  maxParts?: number;
  /** Maximum canvas width/height allowed. */
  maxCanvasDim?: number;
  /**
   * When true (used for floating remote git refs like `main`), tags relative part URLs (and
   * rebound same-repo floating URLs) with `?v=<contentHash>` so browser HTTP/memory caches never
   * pair an updated `rig.json` with stale PNGs from an earlier commit on the same branch.
   */
  cacheTagByRigHash?: boolean;
  /** Rebinds absolute GitHub CDN URLs targeting the same repo's current floating ref to the resolved SHA/mirror. */
  rebindSameRepoFloatingUrls?: RemoteRigRebindConfig;
}

const REMOTE_SAFE_PART_PATH_RE = /^[A-Za-z0-9._-]+(?:\/[A-Za-z0-9._-]+)*\.(?:png|webp)$/i;

function isAllowedGitHubCdnOriginBase(rawUrl: string): boolean {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:') return false;
  return (
    parsed.hostname === 'raw.githubusercontent.com' ||
    (parsed.hostname === 'cdn.jsdelivr.net' && parsed.pathname.startsWith('/gh/'))
  );
}

function rebindSameRepoFloatingUrl(parsed: URL, cfg: RemoteRigRebindConfig): string | null {
  const targetRoot = cfg.targetRepoBaseUrl.replace(/\/+$/, '');
  if (!cfg.floatingRef || !isAllowedGitHubCdnOriginBase(targetRoot)) return null;
  const ownerLower = cfg.owner.toLowerCase();
  const repoLower = cfg.repo.toLowerCase();
  const refPrefix = `${cfg.floatingRef}/`;

  let relPath: string | null = null;
  if (parsed.hostname === 'raw.githubusercontent.com') {
    const repoPrefix = `/${ownerLower}/${repoLower}/`;
    if (parsed.pathname.slice(0, repoPrefix.length).toLowerCase() === repoPrefix) {
      const rest = parsed.pathname.slice(repoPrefix.length);
      if (rest.startsWith(refPrefix)) {
        relPath = rest.slice(refPrefix.length);
      } else if (rest.startsWith(`refs/heads/${refPrefix}`)) {
        relPath = rest.slice(`refs/heads/${refPrefix}`.length);
      } else if (rest.startsWith(`refs/tags/${refPrefix}`)) {
        relPath = rest.slice(`refs/tags/${refPrefix}`.length);
      }
    }
  } else if (parsed.hostname === 'cdn.jsdelivr.net') {
    const repoPrefix = `/gh/${ownerLower}/${repoLower}@`;
    if (parsed.pathname.slice(0, repoPrefix.length).toLowerCase() === repoPrefix) {
      const rest = parsed.pathname.slice(repoPrefix.length);
      if (rest.startsWith(refPrefix)) {
        relPath = rest.slice(refPrefix.length);
      }
    }
  }

  if (!relPath || relPath.startsWith('/') || relPath.includes('//')) return null;
  return `${targetRoot}/${relPath}`;
}

function resolveRemotePartSrc(
  rawSrc: string,
  assetBaseUrl: string,
  rebind?: RemoteRigRebindConfig
): string {
  const trimmed = rawSrc.trim();
  if (trimmed.includes('..') || trimmed.includes('\\')) {
    throw new Error(`Unsafe remote part path: "${rawSrc}"`);
  }
  if (/^https?:\/\//i.test(trimmed)) {
    let parsed: URL;
    try {
      parsed = new URL(trimmed);
    } catch {
      throw new Error(`Invalid remote part URL: "${rawSrc}"`);
    }
    const allowedHost =
      parsed.hostname === 'raw.githubusercontent.com' ||
      (parsed.hostname === 'cdn.jsdelivr.net' && parsed.pathname.startsWith('/gh/'));
    if (parsed.protocol !== 'https:' || !allowedHost || !/\.(?:png|webp)$/i.test(parsed.pathname)) {
      throw new Error(`Disallowed remote part URL: "${rawSrc}"`);
    }
    if (rebind) {
      const rebound = rebindSameRepoFloatingUrl(parsed, rebind);
      if (rebound) return rebound;
    }
    return trimmed;
  }

  let rel = trimmed.replace(/^\.\//, '');
  if (rel.startsWith('/')) {
    throw new Error(`Absolute path not allowed in remote rig: "${rawSrc}"`);
  }
  // Support rigs copied from local `./model/parts/...` or `./characters/<id>/parts/...`
  const partsIdx = rel.indexOf('parts/');
  if (partsIdx > 0 && !rel.startsWith('parts/')) {
    rel = rel.slice(partsIdx);
  }
  if (!REMOTE_SAFE_PART_PATH_RE.test(rel)) {
    throw new Error(`Invalid remote part asset path: "${rawSrc}"`);
  }
  return `${assetBaseUrl.replace(/\/+$/, '')}/${rel}`;
}

/**
 * Boundary parser for external rig.json payloads.
 * Accepts schema:2 (explicit pixel coordinates) and transparently normalizes legacy schema:1 rigs
 * so internal engine code never guesses pixel vs normalized units.
 */
export function parseRigManifest(
  raw: unknown,
  packId: CharacterId,
  options?: ParseRigOptions
): ParsedRigManifest {
  if (!isRecord(raw)) {
    throw new Error('rig.json root must be an object');
  }

  const schema = raw.schema === 2 ? 2 : 1;
  const modelName = asString(raw.modelName, 'modelName');
  const version = typeof raw.version === 'string' && raw.version.length > 0 ? raw.version : '1.0.0';
  const canvasWidth = asNumber(raw.canvasWidth, 'canvasWidth');
  const canvasHeight = asNumber(raw.canvasHeight, 'canvasHeight');

  if (canvasWidth <= 0 || canvasHeight <= 0) {
    throw new Error('rig.json canvas dimensions must be positive');
  }
  if (options?.maxCanvasDim && (canvasWidth > options.maxCanvasDim || canvasHeight > options.maxCanvasDim)) {
    throw new Error(`rig.json canvas dimensions exceed limit (${options.maxCanvasDim}px)`);
  }

  const faceTurn = isRecord(raw.faceTurn) &&
      typeof raw.faceTurn.chinHeight === 'number' &&
      raw.faceTurn.chinHeight >= 0.5 && raw.faceTurn.chinHeight <= 1.5
    ? {
        chinHeight: raw.faceTurn.chinHeight,
        neckJoin: raw.faceTurn.neckJoin === undefined
          ? undefined
          : asPair(raw.faceTurn.neckJoin, 'faceTurn.neckJoin'),
      }
    : undefined;

  const rawHead = asPair(raw.headPivot, 'headPivot');
  const headPivot: [number, number] =
    schema === 2 ? rawHead : toCanvasPixels(rawHead, canvasWidth, canvasHeight);

  const rawNeck = raw.neckPivot ? asPair(raw.neckPivot, 'neckPivot') : null;
  const neckPivot: [number, number] = rawNeck
    ? schema === 2
      ? rawNeck
      : toCanvasPixels(rawNeck, canvasWidth, canvasHeight)
    : [canvasWidth * 0.5, canvasHeight * 0.358];

  const rawEyeL = asPair(raw.eyeLCenter, 'eyeLCenter');
  const rawEyeR = asPair(raw.eyeRCenter, 'eyeRCenter');
  const rawMouth = asPair(raw.mouthCenter, 'mouthCenter');

  const eyeLCenter: [number, number] =
    schema === 2 ? rawEyeL : toCanvasPixels(rawEyeL, canvasWidth, canvasHeight);
  const eyeRCenter: [number, number] =
    schema === 2 ? rawEyeR : toCanvasPixels(rawEyeR, canvasWidth, canvasHeight);
  const mouthCenter: [number, number] =
    schema === 2 ? rawMouth : toCanvasPixels(rawMouth, canvasWidth, canvasHeight);

  if (!Array.isArray(raw.parts) || raw.parts.length === 0) {
    throw new Error('rig.json must include a non-empty parts array');
  }
  if (options?.maxParts && raw.parts.length > options.maxParts) {
    throw new Error(`rig.json parts count (${raw.parts.length}) exceeds limit (${options.maxParts})`);
  }

  const legacyLocalPivots =
    schema === 1 && (rawHead[0] > 1.5 || rawHead[1] > 1.5);

  const parts: Live2DPartMeta[] = raw.parts.map((entry, idx) => {
    if (!isRecord(entry)) {
      throw new Error(`Invalid part entry at index ${idx}`);
    }
    const id = asString(entry.id, `parts[${idx}].id`);
    const name = typeof entry.name === 'string' && entry.name ? entry.name : id;
    const nameZh = typeof entry.nameZh === 'string' && entry.nameZh ? entry.nameZh : name;
    const groupRaw = asString(entry.group, `parts[${idx}].group`) as Live2DPartMeta['group'];
    if (!VALID_GROUPS.has(groupRaw)) {
      throw new Error(`Invalid part group "${groupRaw}" on "${id}"`);
    }
    const zIndex = asNumber(entry.zIndex, `parts[${idx}].zIndex`);
    const rawPivot = asPair(entry.pivot, `parts[${idx}].pivot`);
    const meshCols = Math.max(1, Math.round(asNumber(entry.meshCols, `parts[${idx}].meshCols`)));
    const meshRows = Math.max(1, Math.round(asNumber(entry.meshRows, `parts[${idx}].meshRows`)));
    const rawPartSrc = asString(entry.src, `parts[${idx}].src`);
    const src = options?.assetBaseUrl
      ? resolveRemotePartSrc(rawPartSrc, options.assetBaseUrl, options.rebindSameRepoFloatingUrls)
      : rawPartSrc;

    if (!isRecord(entry.bounds)) {
      throw new Error(`Invalid bounds on part "${id}"`);
    }
    const bounds = {
      x: asNumber(entry.bounds.x, `parts[${idx}].bounds.x`),
      y: asNumber(entry.bounds.y, `parts[${idx}].bounds.y`),
      w: Math.max(1, asNumber(entry.bounds.w, `parts[${idx}].bounds.w`)),
      h: Math.max(1, asNumber(entry.bounds.h, `parts[${idx}].bounds.h`)),
    };

    let pivotPx: [number, number];
    if (schema === 2 || rawPivot[0] > 1.5 || rawPivot[1] > 1.5) {
      pivotPx = [rawPivot[0], rawPivot[1]];
    } else if (legacyLocalPivots) {
      pivotPx = [bounds.x + rawPivot[0] * bounds.w, bounds.y + rawPivot[1] * bounds.h];
    } else {
      pivotPx = [rawPivot[0] * canvasWidth, rawPivot[1] * canvasHeight];
    }

    const meta: Live2DPartMeta = {
      id,
      name,
      nameZh,
      group: groupRaw,
      zIndex,
      pivot: pivotPx,
      meshCols,
      meshRows,
      src,
      bounds,
      visible: entry.visible !== false,
      opacity: normalizeTongueManifestOpacity(id, normalizeManifestPartOpacity(id, entry.opacity)),
    };
    if (typeof entry.clipBy === 'string' && entry.clipBy.length > 0) {
      meta.clipBy = entry.clipBy;
    }
    if (entry.grip !== undefined) {
      const grip = entry.grip;
      if (!isRecord(grip) || !Array.isArray(grip.at) || grip.at.length !== 2) {
        throw new Error(`Invalid grip on part "${id}"`);
      }
      const part = asString(grip.part, `parts[${idx}].grip.part`);
      const at = asPair(grip.at, `parts[${idx}].grip.at`);
      if (part === id || Math.hypot(at[0] - pivotPx[0], at[1] - pivotPx[1]) < 1e-3) {
        throw new Error(`Invalid grip on part "${id}": target and anchor must be distinct from the part and pivot`);
      }
      meta.grip = { part, at };
    }
    if (entry.angleOpacity !== undefined) {
      meta.angleOpacity = parsePartAngleOpacity(entry.angleOpacity, `parts[${idx}].angleOpacity`);
    }
    if (entry.zShiftByAngleX !== undefined) {
      meta.zShiftByAngleX = parsePartZShiftByAngleX(entry.zShiftByAngleX, `parts[${idx}].zShiftByAngleX`);
    }
    return meta;
  });

  // Grip targets may come after the source part, so check them after all parts are read.
  for (const source of parts) {
    const { grip } = source;
    if (!grip) continue;
    const targets = parts.filter((p) => p.id === grip.part);
    if (targets.length !== 1 || targets[0].grip) {
      throw new Error(`Invalid grip on "${source.id}": expected one unbound target "${grip.part}"`);
    }
    const [gx, gy] = grip.at;
    if (gx < 0 || gy < 0 || gx > canvasWidth || gy > canvasHeight) {
      throw new Error(`Invalid grip on "${source.id}": point outside canvas`);
    }
    for (const part of [source, targets[0]]) {
      const { x, y, w, h } = part.bounds;
      if (gx < x || gy < y || gx > x + w || gy > y + h) {
        throw new Error(`Invalid grip on "${source.id}": point outside "${part.id}" bounds`);
      }
    }
  }

  parts.sort((a, b) => a.zIndex - b.zIndex);

  const bust = resolveRigBust(
    raw.bust,
    schema,
    canvasWidth,
    canvasHeight,
    neckPivot,
    eyeLCenter,
    eyeRCenter,
    parts
  );

  const head9Axis = resolveRigHead9Axis(raw.head9Axis, parts, canvasWidth, canvasHeight);

  const hashPayload = [
    packId,
    modelName,
    version,
    `${canvasWidth}x${canvasHeight}`,
    headPivot.join(','),
    ...(faceTurn ? [JSON.stringify(faceTurn)] : []),
    neckPivot.join(','),
    bust ? `${bust.left.join(',')}|${bust.right.join(',')}|${bust.radius.join(',')}|${bust.amount}` : 'nobust',
    fingerprintHead9Axis(head9Axis),
    parts
      .map(
        (p) =>
          `${p.id}:${p.group}:${p.zIndex}:${p.bounds.x},${p.bounds.y},${p.bounds.w},${p.bounds.h}:${p.pivot[0].toFixed(1)},${p.pivot[1].toFixed(1)}:${p.meshCols}x${p.meshRows}:${p.src}:${p.clipBy ?? ''}${p.grip ? `:${p.grip.part}@${p.grip.at.join(',')}` : ''}${p.angleOpacity ? `:ao(${fingerprintPartAngleOpacity(p.angleOpacity)})` : ''}${p.zShiftByAngleX ? `:zs(${p.zShiftByAngleX.neg},${p.zShiftByAngleX.pos},${p.zShiftByAngleX.threshold})` : ''}`
      )
      .join('|'),
  ].join('#');

  const contentHash = fnv1aHash(hashPayload);

  if (options?.cacheTagByRigHash && options.assetBaseUrl) {
    const normalizedBase = `${options.assetBaseUrl.replace(/\/+$/, '')}/`;
    const normalizedRepoBase = options.rebindSameRepoFloatingUrls?.targetRepoBaseUrl
      ? `${options.rebindSameRepoFloatingUrls.targetRepoBaseUrl.replace(/\/+$/, '')}/`
      : null;
    for (const part of parts) {
      const ownedByCurrentRepo =
        part.src.startsWith(normalizedBase) ||
        (normalizedRepoBase !== null && part.src.startsWith(normalizedRepoBase));
      if (ownedByCurrentRepo && !part.src.includes('?') && !part.src.includes('#')) {
        part.src = `${part.src}?v=${contentHash}`;
      }
    }
  }

  return {
    schema: 2,
    packId,
    contentHash,
    modelName,
    version,
    canvasWidth,
    canvasHeight,
    headPivot,
    faceTurn,
    neckPivot,
    eyeLCenter,
    eyeRCenter,
    mouthCenter,
    parts,
    bust,
    head9Axis,
    capabilities: deriveRigCapabilities(parts, bust, head9Axis),
  };
}
