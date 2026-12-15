import { encodeMd3BackdropParam, findMd3Backdrop } from '../stage/md3Backdrops.ts';
import type { CharacterId } from '../characters/types.ts';
import type { HoloCardSettings, RenderOptions, TrackingMode } from '../types/live2d.ts';

export interface StudioShareUrlInput {
  baseHref: string;
  characterId: CharacterId;
  trackingMode: TrackingMode;
  zoom: number;
  panX: number;
  panY: number;
  backgroundStyle: RenderOptions['backgroundStyle'];
  backgroundColorId?: string | null;
  stageThemeKey?: string | null;
  encodedCast?: string | null;
  loadedPackageSpecs?: readonly string[];
  activeAccessoryRepo?: string | null;
  holoCardOpen?: boolean;
  holoCardSettings?: HoloCardSettings;
}

/**
 * Builds the Studio share URL from the current stage, cast, package, and showcase state.
 * Strips existing query parameters and hash fragments so stale URL state never leaks forward.
 */
export function buildStudioShareUrl(input: StudioShareUrlInput): string {
  const url = new URL(input.baseHref);
  url.search = '';
  url.hash = '';
  url.searchParams.set('char', input.characterId);
  url.searchParams.set('mode', input.trackingMode);
  url.searchParams.set('zoom', input.zoom.toFixed(2));
  url.searchParams.set('panX', input.panX.toFixed(2));
  url.searchParams.set('panY', input.panY.toFixed(2));
  if (input.backgroundStyle === 'md3') {
    const backdrop = findMd3Backdrop(input.backgroundColorId);
    if (backdrop) url.searchParams.set('bg', encodeMd3BackdropParam(backdrop.id));
  } else if (input.stageThemeKey) {
    url.searchParams.set('stageTheme', input.stageThemeKey);
  } else if (input.backgroundStyle !== 'studio' && input.backgroundStyle !== 'image') {
    url.searchParams.set('bg', input.backgroundStyle);
  }
  if (input.encodedCast) {
    url.searchParams.set('cast', input.encodedCast);
  }

  const packageSpecs: string[] = [];
  if (input.loadedPackageSpecs) {
    for (const rawSpec of input.loadedPackageSpecs) {
      const trimmed = rawSpec.trim();
      if (trimmed && !packageSpecs.includes(trimmed)) {
        packageSpecs.push(trimmed);
      }
    }
  }

  if (packageSpecs.length > 0) {
    url.searchParams.set('pkg', packageSpecs.join(','));
  } else {
    const legacyRepo = input.activeAccessoryRepo?.trim();
    if (legacyRepo) {
      url.searchParams.set('accessories', legacyRepo);
    }
  }

  if (input.holoCardOpen) {
    url.searchParams.set('card', '1');
    const card = input.holoCardSettings;
    if (card) {
      url.searchParams.set('display', card.displayMode);
      url.searchParams.set('depth', String(card.depth));
      url.searchParams.set('thickness', String(card.thickness));
      url.searchParams.set('glow', String(card.contourGlow));
      url.searchParams.set('foil', String(card.foilPower));
      if (card.bgPreset !== 'custom') url.searchParams.set('cardBg', card.bgPreset);
      url.searchParams.set('frame', card.frameStyle);
      url.searchParams.set('live', card.freezeSubject ? '0' : '1');
    }
  }
  return url.toString();
}

/**
 * Clears the legacy `activeAccessoryRepo` pointer if it matches a repository the user just unloaded,
 * so unloading the last package does not resurrect it as `?accessories=` in the share link.
 */
export function resolveAccessoryRepoAfterUnload(
  activeAccessoryRepo: string,
  unloadedRepoSpec: string
): string {
  return activeAccessoryRepo === unloadedRepoSpec ? '' : activeAccessoryRepo;
}

export interface MinimalKeyValueStorage {
  getItem(key: string): string | null;
  removeItem(key: string): void;
}

export type StorageSource =
  | MinimalKeyValueStorage
  | (() => MinimalKeyValueStorage | null | undefined)
  | null
  | undefined;

/**
 * Removes a legacy persisted accessory repo from storage when it matches the repository being
 * unloaded, preventing a reload from resurrecting an explicitly unloaded repo in `?accessories=`.
 * Accepts a lazy getter so reading `window.localStorage` itself stays inside the `try/catch`.
 */
export function clearStoredAccessoryRepoOnUnload(
  storageSource: StorageSource,
  storageKey: string,
  unloadedRepoSpec: string,
  normalizeSpec: (raw: string | null) => string | null = (raw) => raw?.trim() || null
): boolean {
  try {
    const storage = typeof storageSource === 'function' ? storageSource() : storageSource;
    if (!storage) return false;
    const saved = normalizeSpec(storage.getItem(storageKey));
    if (saved === unloadedRepoSpec) {
      storage.removeItem(storageKey);
      return true;
    }
  } catch {
    // Ignore storage access errors (e.g. restricted private contexts or throwing getters)
  }
  return false;
}


/** A shared card includes built-in styles only. Device files and immersive state stay local. */
export function readCardSettings(search = new URLSearchParams()): HoloCardSettings {
  const number = (key: string, min: number, max: number, fallback: number) => {
    const raw = search.get(key)?.trim();
    const value = raw ? Number(raw) : NaN;
    return Number.isFinite(value) ? Math.min(max, Math.max(min, value)) : fallback;
  };
  const bg = search.get('cardBg');
  const frame = search.get('frame');
  return {
    displayMode: search.get('display') === 'slab' ? 'slab' : 'flat',
    depth: number('depth', -3, 3, 0),
    thickness: number('thickness', 8, 48, 28),
    contourGlow: number('glow', 0, 3, 0.45),
    foilPower: number('foil', 0, 1.5, 1),
    bgPreset: bg === 'sakura_shrine' || bg === 'cyber_holo' || bg === 'crystal_clear' ? bg : 'prism_cosmos',
    frameStyle: frame === 'ssr' || frame === 'cyber' || frame === 'minimal' ? frame : 'none',
    subjectMode: 'live2d',
    freezeSubject: search.get('live') !== '1',
    immersive: false,
  };
}
