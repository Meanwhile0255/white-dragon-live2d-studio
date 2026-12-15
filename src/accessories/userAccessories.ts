/**
 * User-attached accessories: turns a picture (from the community library or a local draft) into
 * an extra rig part. Placement is stored in "eye units" relative to an anchor, so the same
 * accessory lands in a sensible spot on any character.
 */
import type { ParsedRigManifest } from '../characters/types.ts';
import type { Live2DPartMeta, PartRect } from '../types/live2d.ts';
import {
  ACCESSORY_LIMITS,
  normalizePlacement,
  parseAccessoryAnchor,
  sanitizeAccessoryName,
  type AccessoryAnchor,
  type AccessoryItem,
  type AccessoryPlacement,
} from './accessoryProtocol.ts';
import { isAllowedRemoteAccessoryUrl } from './githubAccessoryRepo.ts';

export const MAX_WORN_ACCESSORIES = 6;
export const WORN_STORAGE_KEY = 'live2d-studio-worn-accessories';

export interface WornAccessory {
  /** Unique per worn accessory: the library id, or a short local key for an unpublished draft. */
  key: string;
  libraryId: string | null;
  name: string;
  anchor: AccessoryAnchor;
  placement: AccessoryPlacement;
  src: string;
  width: number;
  height: number;
}

type RigFrame = Pick<
  ParsedRigManifest,
  'canvasWidth' | 'canvasHeight' | 'neckPivot' | 'eyeLCenter' | 'eyeRCenter'
>;

const KEY_PATTERN = /^[0-9a-f]{1,16}$/;
const LIBRARY_ID_PATTERN = /^[0-9a-f]{16}$/;

/** Suggested starting placement per anchor (a hat is wider than a badge). */
export const DEFAULT_PLACEMENT: Record<AccessoryAnchor, AccessoryPlacement> = {
  head: { x: 0, y: 0, size: 2.2 },
  body: { x: 0, y: 0, size: 0.9 },
  float: { x: 0, y: 0, size: 1.5 },
};

export function accessoryImageUrl(libraryId: string): string {
  return `/api/accessories/${libraryId}/image`;
}

/** Distance between the eye centres in canvas pixels — the rig-independent unit for placement. */
export function rigEyeUnit(rig: RigFrame): number {
  const d = Math.hypot(rig.eyeLCenter[0] - rig.eyeRCenter[0], rig.eyeLCenter[1] - rig.eyeRCenter[1]);
  return d >= 8 ? d : rig.canvasWidth * 0.12;
}

/** Canvas point each anchor measures from: crown of the head, upper chest, or beside the head. */
export function accessoryAnchorOrigin(rig: RigFrame, anchor: AccessoryAnchor): [number, number] {
  const u = rigEyeUnit(rig);
  const eyeX = (rig.eyeLCenter[0] + rig.eyeRCenter[0]) * 0.5;
  const eyeY = (rig.eyeLCenter[1] + rig.eyeRCenter[1]) * 0.5;
  if (anchor === 'head') return [eyeX, eyeY - u * 1.15];
  if (anchor === 'body') return [rig.neckPivot[0], rig.neckPivot[1] + u * 0.9];
  return [eyeX + u * 2.3, eyeY - u * 0.5];
}

/**
 * Part ids select the renderer's motion: `prop_*hat*` rides the head, `badge_*` rides the torso
 * and any other `prop_*` floats. Keys are hex only, so they can never spell another role keyword.
 */
export function accessoryPartId(anchor: AccessoryAnchor, key: string): string {
  const safe = KEY_PATTERN.test(key) ? key : '0';
  if (anchor === 'head') return `prop_user_hat_${safe}`;
  if (anchor === 'body') return `badge_user_${safe}`;
  return `prop_user_${safe}`;
}

export function isUserAccessoryPartId(partId: string): boolean {
  return partId.startsWith('prop_user_') || partId.startsWith('badge_user_');
}

export function accessoryPartGeometry(
  rig: RigFrame,
  worn: Pick<WornAccessory, 'anchor' | 'placement' | 'width' | 'height'>
): { bounds: PartRect; pivot: [number, number] } {
  const u = rigEyeUnit(rig);
  const placement = normalizePlacement(worn.placement);
  const [ox, oy] = accessoryAnchorOrigin(rig, worn.anchor);
  const w = placement.size * u;
  const h = w * (worn.height > 0 && worn.width > 0 ? worn.height / worn.width : 1);
  const cx = ox + placement.x * u;
  const cy = oy + placement.y * u;
  // Head accessories sit on their bottom edge (a hat rests on the crown); others are centred.
  const top = worn.anchor === 'head' ? cy - h : cy - h * 0.5;
  return { bounds: { x: cx - w * 0.5, y: top, w, h }, pivot: [cx, cy] };
}

export function buildAccessoryPart(rig: RigFrame, worn: WornAccessory, zIndex: number): Live2DPartMeta {
  const { bounds, pivot } = accessoryPartGeometry(rig, worn);
  return {
    id: accessoryPartId(worn.anchor, worn.key),
    name: worn.name,
    nameZh: worn.name,
    group: 'accessory',
    src: worn.src,
    zIndex,
    pivot,
    bounds,
    meshCols: 4,
    meshRows: 4,
    visible: true,
    opacity: 1,
  };
}

/**
 * Returns the rig with the worn accessories appended on top. The content hash only tracks which
 * pictures are attached (not where), because placement is applied live without a reload.
 */
export function augmentRigManifest(base: ParsedRigManifest, worn: readonly WornAccessory[]): ParsedRigManifest {
  if (worn.length === 0) return base;
  let topZ = 0;
  for (const part of base.parts) topZ = Math.max(topZ, part.zIndex);
  const taken = new Set(base.parts.map((p) => p.id));
  const extra: Live2DPartMeta[] = [];
  for (const item of worn.slice(0, MAX_WORN_ACCESSORIES)) {
    const part = buildAccessoryPart(base, item, topZ + 1 + extra.length);
    if (taken.has(part.id)) continue;
    taken.add(part.id);
    extra.push(part);
  }
  if (extra.length === 0) return base;
  return {
    ...base,
    parts: [...base.parts, ...extra],
    contentHash: `${base.contentHash}+${extra.map((p) => `${p.id}@${p.src}`).join(',')}`,
  };
}

export function wornFromLibraryItem(item: AccessoryItem): WornAccessory {
  return {
    key: item.id,
    libraryId: item.id,
    name: item.name,
    anchor: item.anchor,
    placement: normalizePlacement(item.placement),
    src: accessoryImageUrl(item.id),
    width: item.width,
    height: item.height,
  };
}

/** Adds (or replaces) one accessory; returns null when the wearable limit is reached. */
export function wearAccessory(worn: readonly WornAccessory[], next: WornAccessory): WornAccessory[] | null {
  const without = worn.filter((w) => w.key !== next.key);
  if (without.length >= MAX_WORN_ACCESSORIES) return null;
  return [...without, next];
}

/** Persists remote GitHub accessories (and legacy library IDs); local blob drafts stay in memory. */
export function serializeWorn(worn: readonly WornAccessory[]): string {
  return JSON.stringify(
    worn
      .filter((w) => !w.src.startsWith('blob:') && (w.libraryId !== null || isAllowedRemoteAccessoryUrl(w.src)))
      .map((w) => ({
        key: w.key,
        id: w.libraryId,
        src: isAllowedRemoteAccessoryUrl(w.src) ? w.src : undefined,
        name: w.name,
        anchor: w.anchor,
        placement: w.placement,
        width: w.width,
        height: w.height,
      }))
  );
}

export function parseWorn(raw: string | null): WornAccessory[] {
  if (!raw) return [];
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return [];
  }
  if (!Array.isArray(data)) return [];
  const out: WornAccessory[] = [];
  for (const entry of data) {
    if (typeof entry !== 'object' || entry === null) continue;
    const rec = entry as Record<string, unknown>;
    const remoteSrc = typeof rec.src === 'string' && isAllowedRemoteAccessoryUrl(rec.src) ? rec.src : null;
    const legacyId = typeof rec.id === 'string' && LIBRARY_ID_PATTERN.test(rec.id) ? rec.id : null;
    const key =
      typeof rec.key === 'string' && KEY_PATTERN.test(rec.key)
        ? rec.key
        : legacyId;
    const src = remoteSrc ?? (legacyId ? accessoryImageUrl(legacyId) : null);
    const name = sanitizeAccessoryName(rec.name);
    const anchor = parseAccessoryAnchor(rec.anchor);
    const width = Number(rec.width);
    const height = Number(rec.height);
    const sizeOk = (n: number) => Number.isInteger(n) && n > 0 && n <= ACCESSORY_LIMITS.maxDimension;
    if (!key || !src || !name || !anchor || !sizeOk(width) || !sizeOk(height)) continue;
    if (out.some((w) => w.key === key)) continue;
    out.push({
      key,
      libraryId: legacyId,
      name,
      anchor,
      placement: normalizePlacement(rec.placement),
      src,
      width,
      height,
    });
    if (out.length >= MAX_WORN_ACCESSORIES) break;
  }
  return out;
}
