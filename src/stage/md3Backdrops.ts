/**
 * Solid stage backdrops taken from the Material Design 3 baseline colour scheme
 * (the default scheme Material Theme Builder and material-web ship with, seed #6750A4).
 *
 * The values are the published baseline role colours, not the studio's own sapphire
 * palette in index.css, so a backdrop looks the same whichever studio theme is active.
 */
export type Md3Backdrop = typeof MD3_BACKDROPS[number];

interface BackdropSpec {
  id: string;
  /** Official MD3 colour role name. */
  role: string;
  tone: 'light' | 'dark';
  color: string;
}

export const MD3_BACKDROPS = [
  { id: 'surface-light', role: 'Surface', tone: 'light', color: '#FEF7FF' },
  { id: 'primary-container-light', role: 'Primary Container', tone: 'light', color: '#EADDFF' },
  { id: 'secondary-container-light', role: 'Secondary Container', tone: 'light', color: '#E8DEF8' },
  { id: 'tertiary-container-light', role: 'Tertiary Container', tone: 'light', color: '#FFD8E4' },
  { id: 'surface-dark', role: 'Surface', tone: 'dark', color: '#141218' },
  { id: 'primary-container-dark', role: 'Primary Container', tone: 'dark', color: '#4F378B' },
  { id: 'secondary-container-dark', role: 'Secondary Container', tone: 'dark', color: '#4A4458' },
  { id: 'tertiary-container-dark', role: 'Tertiary Container', tone: 'dark', color: '#633B48' },
] as const satisfies readonly BackdropSpec[];

export function findMd3Backdrop(id: string | null | undefined): Md3Backdrop | null {
  if (!id) return null;
  return MD3_BACKDROPS.find((backdrop) => backdrop.id === id) ?? null;
}

export function md3BackdropLabel(backdrop: Md3Backdrop): string {
  return `${backdrop.role} · ${backdrop.tone === 'light' ? 'Light' : 'Dark'}`;
}

const MD3_BG_PARAM_PREFIX = 'md3-';

/** Value for the share link's `bg` query parameter. */
export function encodeMd3BackdropParam(id: string): string {
  return `${MD3_BG_PARAM_PREFIX}${id}`;
}

/** Reads a `bg` query value back into a backdrop id; null when it is not a known MD3 backdrop. */
export function parseMd3BackdropParam(raw: string | null | undefined): string | null {
  if (!raw || !raw.startsWith(MD3_BG_PARAM_PREFIX)) return null;
  return findMd3Backdrop(raw.slice(MD3_BG_PARAM_PREFIX.length))?.id ?? null;
}
