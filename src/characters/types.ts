import type { Creator } from './creator';
import type { Live2DPartMeta } from '../types/live2d';
import type { RigHead9AxisConfig } from '../engine/head9Axis';

declare const CHARACTER_ID_BRAND: unique symbol;

/** Branded character identifier created exclusively by the pack registry boundary. */
export type CharacterId = string & { readonly [CHARACTER_ID_BRAND]: true };

export type PackLocale = 'zh-CN' | 'zh-TW' | 'en' | 'ja' | 'ko';

export interface CharacterPackCopy {
  name: string;
  studioTitle: string;
  tagline: string;
  featureHint: string;
  keywords: string;
}

export interface EyeGazeConfig {
  irisX: number;
  irisUpY: number;
  irisDownY: number;
  pupilX: number;
  pupilUpY: number;
  pupilDownY: number;
  highlightMainX: number;
  highlightMainY: number;
  highlightSubX: number;
  highlightSubY: number;
}

export interface CharacterRenderConfig {
  bangsShadow: {
    alpha: number;
    offsetY: number;
  };
  eyeGaze?: EyeGazeConfig;
  /**
   * Canvas y (0-1, like the rig's neckPivot) of the collar's top edge under the chin, for a
   * rig whose neck pivot sits inside a high collar. The neck bends only above it; the
   * collar below moves with the body.
   */
  collarTop?: number;
  /**
   * Upper lashes ride the eye white's closing lid and thin out, so the shut eye is the lash
   * itself; the closed-eye layer is then only used for smile-closed eyes. Lower lashes ride
   * the white's bottom edge the same way, so none of the face shows under a narrowed eye.
   */
  lashBend?: boolean;
  /**
   * Mouth outlines keep their drawn width as the mouth stretches: the open mouth's layers and
   * the rounded mouth get a vertex every pixel, and those near the outline keep their rest
   * distance to it, so A, I, E, O and U all show the same line.
   */
  mouthLine?: boolean;
}

export interface CharacterAvatarConfig {
  candidates: readonly string[];
  badgeStyle: 'icon' | 'portrait';
}

export type PropAttachAnchor = 'head' | 'head_float' | 'hand_R' | 'hand_L' | 'shoulder_R' | 'shoulder_L';

export interface CharacterPropSpec {
  readonly id: string;
  readonly icon: string;
  readonly attach: PropAttachAnchor;
  readonly label: Partial<Record<PackLocale, string>> & {
    readonly 'zh-CN': string;
    readonly en: string;
  };
  readonly keywords: string;
}

export interface CharacterRemoteSource {
  readonly repoSpec: string;
  readonly repoUrl: string;
  readonly author: string;
  readonly assetBaseUrl: string;
  readonly fallbackAssetBaseUrl?: string;
  /** Alternate CDN URL for `rig.json` paired with `fallbackAssetBaseUrl` so fallback stays same-origin. */
  readonly fallbackRigUrl?: string;
  /** True when loaded from a floating git ref (e.g. `main`) rather than an immutable tag or commit SHA. */
  readonly isFloatingRef?: boolean;
  /** Original floating branch/ref from the package spec (e.g. `main`), used to rebind same-repo absolute part URLs. */
  readonly floatingSourceRef?: string;
  /** Repo-root CDN base URL paired with `assetBaseUrl` (e.g. `https://cdn.jsdelivr.net/gh/owner/repo@<sha>`). */
  readonly repoBaseUrl?: string;
  /** Repo-root CDN base URL paired with `fallbackAssetBaseUrl`. */
  readonly fallbackRepoBaseUrl?: string;
}

export interface CharacterPack {
  readonly schema: 1;
  readonly creator?: Creator;
  readonly id: CharacterId;
  readonly order: number;
  readonly disabled?: boolean;
  /** Optional picker collection (e.g. `ai-girls`); packs without one are top-bar capsules. */
  readonly collection?: string;
  readonly accent: string;
  readonly assetBase: string;
  readonly rigUrl: string;
  readonly avatar: CharacterAvatarConfig;
  readonly render: CharacterRenderConfig;
  readonly props: readonly CharacterPropSpec[];
  readonly license: string;
  readonly i18n: Partial<Record<PackLocale, CharacterPackCopy>> & {
    readonly 'zh-CN': CharacterPackCopy;
    readonly en: CharacterPackCopy;
  };
  readonly remoteSource?: CharacterRemoteSource;
}

/** Capabilities derived purely from a loaded rig's parts — never hardcoded per character. */
export interface RigCapabilities {
  readonly ledGlow: boolean;
  readonly whaleTail: boolean;
  readonly headFins: boolean;
  readonly catEars: boolean;
  readonly starryEyes: boolean;
  /** Torso layers carry a chest region that the local bust mesh-deform field can drive. */
  readonly bust: boolean;
  /** Rig declares opt-in 9-axis head data (3x3 Bezier grids, angleOpacity, or zShiftByAngleX). */
  readonly head9Axis: boolean;
}

/**
 * Resolved bust (chest) region in canvas pixels for the local mesh-deformation field.
 * `left` / `right` follow the character's own sides (same convention as eyeLCenter / eyeRCenter).
 */
export interface RigBustConfig {
  readonly left: readonly [number, number];
  readonly right: readonly [number, number];
  /** Elliptical influence radius [rx, ry] in pixels; the field falls to exactly zero at the rim. */
  readonly radius: readonly [number, number];
  /** Per-rig motion multiplier (flat chest ≈ 0.4, full ≈ 1.0). */
  readonly amount: number;
  /** True when the rig author placed the anchors; false when estimated from face landmarks. */
  readonly explicit: boolean;
}

/** Normalized schema-2 RigManifest with guaranteed pixel-space anchors and part pivots. */
export interface ParsedRigManifest {
  readonly faceTurn?: {
    readonly chinHeight: number;
    readonly neckJoin?: readonly [number, number];
  };
  readonly schema: 2;
  readonly packId: CharacterId;
  readonly contentHash: string;
  readonly modelName: string;
  readonly version: string;
  readonly canvasWidth: number;
  readonly canvasHeight: number;
  readonly headPivot: readonly [number, number];
  readonly neckPivot: readonly [number, number];
  readonly eyeLCenter: readonly [number, number];
  readonly eyeRCenter: readonly [number, number];
  readonly mouthCenter: readonly [number, number];
  readonly parts: Live2DPartMeta[];
  readonly bust: RigBustConfig | null;
  readonly head9Axis: RigHead9AxisConfig | null;
  readonly capabilities: RigCapabilities;
}

export type { RigHead9AxisConfig } from '../engine/head9Axis';
