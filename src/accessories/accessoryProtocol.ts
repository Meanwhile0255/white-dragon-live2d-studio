/**
 * Community accessory library — wire protocol shared by the studio UI and the server core.
 * Pure data and validation only, so both sides (and the unit tests) agree on every limit.
 */

export const ACCESSORY_API_PREFIX = '/api/accessories';

export const ACCESSORY_LIMITS = {
  /** Hard cap per image; the studio downsizes before uploading. */
  maxImageBytes: 300_000,
  /** Longest side in pixels. */
  maxDimension: 512,
  minDimension: 8,
  maxNameLength: 24,
  /** Library-wide cap so a single Durable Object stays far below its storage limit. */
  maxItems: 2_000,
  uploadsPerClientPerDay: 10,
  reportsPerClientPerDay: 20,
  likesPerClientPerDay: 200,
  /** Distinct reporters needed before an item disappears from the public list. */
  reportsToHide: 3,
  pageSize: 48,
} as const;

export type AccessoryAnchor = 'head' | 'body' | 'float';
export const ACCESSORY_ANCHORS: readonly AccessoryAnchor[] = ['head', 'body', 'float'];

/**
 * Placement relative to the anchor origin. All three values are in "eye units" (the distance
 * between the rig's eye centres), so one placement fits rigs of any canvas size.
 * `size` is the accessory's width.
 */
export interface AccessoryPlacement {
  x: number;
  y: number;
  size: number;
}

export const PLACEMENT_RANGE = {
  offset: 8,
  minSize: 0.2,
  maxSize: 10,
  defaultSize: 1.6,
} as const;

export interface AccessoryItem {
  id: string;
  name: string;
  anchor: AccessoryAnchor;
  placement: AccessoryPlacement;
  width: number;
  height: number;
  bytes: number;
  createdAt: number;
  likes: number;
}

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Reads width/height from a PNG's IHDR chunk; null when the bytes are not a PNG. */
export function readPngSize(bytes: Uint8Array): { width: number; height: number } | null {
  if (bytes.length < 33) return null;
  for (let i = 0; i < PNG_SIGNATURE.length; i++) {
    if (bytes[i] !== PNG_SIGNATURE[i]) return null;
  }
  // First chunk must be IHDR: length(4) "IHDR"(4) width(4) height(4)
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16);
  const height = view.getUint32(20);
  if (width === 0 || height === 0) return null;
  return { width, height };
}

/** Control, zero-width, bidi-override and markup characters that must never reach a public name. */
function isUnsafeNameChar(ch: string): boolean {
  const code = ch.codePointAt(0) ?? 0;
  return (
    code <= 0x1f ||
    (code >= 0x7f && code <= 0x9f) ||
    (code >= 0x200b && code <= 0x200f) ||
    (code >= 0x2028 && code <= 0x202f) ||
    (code >= 0x2060 && code <= 0x206f) ||
    code === 0xfeff ||
    ch === '<' ||
    ch === '>'
  );
}

/** Trims, collapses whitespace and strips control / markup characters. Null when nothing usable is left. */
export function sanitizeAccessoryName(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const cleaned = Array.from(raw.normalize('NFKC'), (ch) => (isUnsafeNameChar(ch) ? ' ' : ch))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
  const chars = Array.from(cleaned);
  if (chars.length === 0 || chars.length > ACCESSORY_LIMITS.maxNameLength) return null;
  return cleaned;
}

export function parseAccessoryAnchor(raw: unknown): AccessoryAnchor | null {
  return ACCESSORY_ANCHORS.includes(raw as AccessoryAnchor) ? (raw as AccessoryAnchor) : null;
}

function clampNumber(raw: unknown, min: number, max: number, fallback: number): number {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return fallback;
  return Math.min(max, Math.max(min, raw));
}

export function normalizePlacement(raw: unknown): AccessoryPlacement {
  const src = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {};
  const round = (v: number) => Math.round(v * 1_000) / 1_000;
  return {
    x: round(clampNumber(src.x, -PLACEMENT_RANGE.offset, PLACEMENT_RANGE.offset, 0)),
    y: round(clampNumber(src.y, -PLACEMENT_RANGE.offset, PLACEMENT_RANGE.offset, 0)),
    size: round(clampNumber(src.size, PLACEMENT_RANGE.minSize, PLACEMENT_RANGE.maxSize, PLACEMENT_RANGE.defaultSize)),
  };
}
