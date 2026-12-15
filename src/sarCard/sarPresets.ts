// Data model for SAR card workshop items: card faces (artwork), effects (holo finish) and whole cards.
// Everything a user uploads lives in one JSON shape, so the same file can be saved, exported, imported,
// and published in a GitHub repo through langcore.json `sarCards` (see docs/SAR_CARD_PUBLISHING.md).
import { isAllowedGitHubCdnUrl } from '../packages/packageProtocol.ts';

export type Vec3 = readonly [number, number, number];

export const COLOR_KEYS = ['edgeSpec', 'edgeBase', 'metalTint', 'aura', 'sand1', 'sand2', 'part1', 'part2'] as const;
export type SarColorKey = (typeof COLOR_KEYS)[number];
/** Colors as #rrggbb, so a file stays readable and a color input can edit them directly. */
export type SarColors = Record<SarColorKey, string> & { sequins: [string, string, string, string] };

export interface SarEffect {
  /** holo-card-3d holo pattern 0-5: starburst, prism grid, cosmos waves, cracked ice, diagonal foil, diamond lattice */
  pattern: number;
  /** material 0-5: SAR quicksand, acrylic brick, cracked ice, etched foil, matte spot UV, clean TCG */
  material: number;
  /** lighting 0-3: gallery, dramatic rim, golden hour, moonlit prism */
  lighting: number;
  /** background motif 0-3 */
  motif: number;
  holo: number;
  glass: number;
  sand: number;
  depth: number;
  colors: SarColors;
}

export interface SarFit {
  scale: number;
  x: number;
  y: number;
}

export interface SarFace {
  title: string;
  rarity: string;
  /** data: URLs (png / jpeg / webp). Missing background = the city, missing frame = the foil frame, missing character = live LangCore. */
  background?: string;
  frame?: string;
  character?: string;
  fit: SarFit;
}

export interface SarSettings {
  back: number;
  angle: number;
  motion: number;
  speed: number;
}

export type SarItemKind = 'card' | 'face' | 'effect';

/** Where a published item came from: a GitHub repo loaded like any other LangCore package. */
export interface SarSource {
  repoSpec: string;
  repoUrl: string;
  /** repo-relative path of the .sarcard.json file */
  file: string;
}

export interface SarItem {
  id: string;
  kind: SarItemKind;
  name: string;
  author?: string;
  createdAt: number;
  cover?: string;
  face?: SarFace;
  effect?: SarEffect;
  settings?: SarSettings;
  /** Set for items read from a GitHub repo; they are read-only and never stored in this browser. */
  source?: SarSource;
}

export const FILE_FORMAT = 'langcore-sar-card';
export const FILE_VERSION = 1;
export const FILE_SUFFIX = '.sarcard.json';
export const NEWER_VERSION = 'made by a newer version';

export const DEFAULT_SETTINGS: SarSettings = { back: 0, angle: 14, motion: 80, speed: 100 };
export const DEFAULT_FIT: SarFit = { scale: 1, x: 0, y: 0 };
export const DEFAULT_FACE: SarFace = { title: '语核酱', rarity: 'SSR', fit: DEFAULT_FIT };

const BASE_COLORS: SarColors = {
  edgeSpec: '#c7f5ff',
  edgeBase: '#334d94',
  metalTint: '#b8ebff',
  aura: '#6bc7ff',
  sand1: '#8cf2ff',
  sand2: '#ffb3f2',
  part1: '#dbffff',
  part2: '#8cd1ff',
  sequins: ['#80faff', '#ffbaf0', '#f7ffa6', '#ffffff'],
};

const effect = (pattern: number, material: number, extra: Partial<SarEffect> = {}, colors: Partial<SarColors> = {}): SarEffect => ({
  pattern,
  material,
  lighting: 3,
  motif: 1,
  holo: 100,
  glass: 100,
  sand: 100,
  depth: 100,
  ...extra,
  colors: { ...BASE_COLORS, ...colors },
});

/** The five built-in finishes, in the order of SarCardCopy.crafts. */
export const BUILTIN_EFFECTS: readonly SarEffect[] = [
  effect(2, 0),
  effect(0, 0),
  effect(3, 2),
  effect(4, 3, { lighting: 2 }, { metalTint: '#ffcc75', edgeSpec: '#ffe099', edgeBase: '#806133' }),
  effect(5, 1),
];

export const LIMITS = {
  pattern: 5,
  material: 5,
  lighting: 3,
  motif: 3,
  gain: 200,
  title: 16,
  rarity: 5,
  name: 40,
  /** one embedded image, as a data URL */
  image: 12 * 1024 * 1024,
  /** one imported file */
  file: 40 * 1024 * 1024,
};

export function hexToVec(hex: string): Vec3 {
  const n = parseInt(hex.slice(1), 16);
  return [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
}

/** File name for publishing: repo paths only allow [A-Za-z0-9._-]. */
export function itemFileName(item: SarItem): string {
  const tail = item.id.replace(/[^A-Za-z0-9]/g, '').slice(-8).toLowerCase() || 'item';
  return `${item.kind}-${tail}${FILE_SUFFIX}`;
}

/** The `sar` link parameter that opens a published card: its file name without folder and suffix. */
export function itemSlug(file: string): string {
  const base = file.slice(file.lastIndexOf('/') + 1);
  return base.endsWith(FILE_SUFFIX) ? base.slice(0, -FILE_SUFFIX.length) : base.replace(/\.json$/i, '');
}

export function newId(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

// ---------- validation (imported files are untrusted) ----------

const HEX = /^#[0-9a-f]{6}$/i;
const DATA_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => typeof v === 'object' && v !== null && !Array.isArray(v);
const num = (v: unknown, lo: number, hi: number, dflt: number, int = false) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : dflt;
  const c = Math.min(hi, Math.max(lo, n));
  return int ? Math.round(c) : c;
};
const str = (v: unknown, max: number, dflt: string) => (typeof v === 'string' ? v.trim().slice(0, max) : dflt);
const color = (v: unknown, dflt: string) => (typeof v === 'string' && HEX.test(v) ? v.toLowerCase() : dflt);
const IMAGE_EXTS = ['.png', '.jpg', '.jpeg', '.webp'] as const;
/** Turns a repo-relative picture path into a checked GitHub CDN URL, or returns undefined. */
export type ImageResolver = (path: string) => string | undefined;
/**
 * A picture is a data: URL (exported files), an HTTPS URL on raw.githubusercontent.com / jsDelivr (published
 * repos), or, with a resolver, a path relative to the .sarcard.json inside its repo. Anything else is refused.
 */
const image = (v: unknown, resolve?: ImageResolver): string | undefined => {
  if (v === undefined || v === null || v === '') return undefined;
  if (typeof v !== 'string' || v.length > LIMITS.image) throw new Error('bad image');
  if (DATA_URL.test(v)) return v;
  if (/^https:\/\//i.test(v)) {
    // Normalized so quotes and spaces arrive percent-encoded wherever the URL is used.
    if (isAllowedGitHubCdnUrl(v, IMAGE_EXTS) && !/[()'"\s]/.test(v)) return new URL(v).href;
    throw new Error('bad image');
  }
  const url = resolve?.(v);
  if (url && isAllowedGitHubCdnUrl(url, IMAGE_EXTS)) return url;
  throw new Error('bad image');
};

export function cleanEffect(v: unknown): SarEffect {
  if (!isRec(v)) throw new Error('missing effect');
  const c = isRec(v.colors) ? v.colors : {};
  const seq = Array.isArray(c.sequins) ? c.sequins : [];
  const colors = Object.fromEntries(COLOR_KEYS.map((k) => [k, color(c[k], BASE_COLORS[k])])) as Record<SarColorKey, string>;
  return {
    pattern: num(v.pattern, 0, LIMITS.pattern, 0, true),
    material: num(v.material, 0, LIMITS.material, 0, true),
    lighting: num(v.lighting, 0, LIMITS.lighting, 3, true),
    motif: num(v.motif, 0, LIMITS.motif, 1, true),
    holo: num(v.holo, 0, LIMITS.gain, 100),
    glass: num(v.glass, 0, LIMITS.gain, 100),
    sand: num(v.sand, 0, LIMITS.gain, 100),
    depth: num(v.depth, 0, LIMITS.gain, 100),
    colors: { ...colors, sequins: [0, 1, 2, 3].map((i) => color(seq[i], BASE_COLORS.sequins[i])) as SarColors['sequins'] },
  };
}

export function cleanFace(v: unknown, resolve?: ImageResolver): SarFace {
  if (!isRec(v)) throw new Error('missing face');
  const f = isRec(v.fit) ? v.fit : {};
  return {
    title: str(v.title, LIMITS.title, ''),
    rarity: str(v.rarity, LIMITS.rarity, ''),
    background: image(v.background, resolve),
    frame: image(v.frame, resolve),
    character: image(v.character, resolve),
    fit: { scale: num(f.scale, 0.3, 2, 1), x: num(f.x, -500, 500, 0), y: num(f.y, -700, 500, 0) },
  };
}

export function cleanSettings(v: unknown): SarSettings {
  const s = isRec(v) ? v : {};
  return {
    back: num(s.back, 0, 2, DEFAULT_SETTINGS.back, true),
    angle: num(s.angle, 0, 30, DEFAULT_SETTINGS.angle),
    motion: num(s.motion, 0, 100, DEFAULT_SETTINGS.motion),
    speed: num(s.speed, 50, 200, DEFAULT_SETTINGS.speed),
  };
}

/** Parses one exported or published file (already JSON-decoded) into a fresh item, or throws. */
export function itemFromFile(raw: unknown, resolve?: ImageResolver): SarItem {
  if (!isRec(raw) || raw.format !== FILE_FORMAT) throw new Error('not a SAR card file');
  if (typeof raw.version !== 'number' || raw.version > FILE_VERSION) throw new Error(NEWER_VERSION);
  const kind = raw.kind;
  if (kind !== 'card' && kind !== 'face' && kind !== 'effect') throw new Error('unknown kind');
  const item: SarItem = {
    id: newId(),
    kind,
    name: str(raw.name, LIMITS.name, '') || kind,
    author: str(raw.author, LIMITS.name, '') || undefined,
    createdAt: Date.now(),
    cover: image(raw.cover, resolve),
  };
  if (kind !== 'effect') item.face = cleanFace(raw.face, resolve);
  if (kind !== 'face') item.effect = cleanEffect(raw.effect);
  if (kind === 'card') item.settings = cleanSettings(raw.settings);
  return item;
}

export function itemToFile(item: SarItem): string {
  const { id: _id, createdAt: _at, source: _src, ...rest } = item;
  void _id;
  void _at;
  void _src;
  return JSON.stringify({ format: FILE_FORMAT, version: FILE_VERSION, ...rest });
}
