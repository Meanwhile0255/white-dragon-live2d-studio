/**
 * Pure Math, Orientation Kinematics & Layer Pack Classifier for Live2D 2.5D Holo Card Mode.
 *
 * Rendering & interaction model inspired by:
 * - LerSent001/holo-card (MIT License; creative inspiration @乌托邦的香蕉)
 * - maobao-ai/banana3-25d-parallax (MIT License, Copyright (c) 2026 @maobao_ai)
 *
 * Kept strictly pure and DOM-free so every formula is unit-testable directly under Node.
 */

import type { HoloCardSettings, TrackingMode } from '../types/live2d';

export const DEFAULT_HOLO_CARD_SETTINGS: HoloCardSettings = {
  displayMode: 'flat',
  depth: 0,
  thickness: 28,
  contourGlow: 0.45,
  foilPower: 1.0,
  bgPreset: 'prism_cosmos',
  frameStyle: 'none',
  subjectMode: 'live2d',
  freezeSubject: true,
  immersive: false,
};

export interface HoloCardPose {
  /** Current smoothed X rotation in degrees (pitch tilt). */
  x: number;
  /** Current smoothed Y rotation in degrees (yaw tilt + 180*n flip base). */
  y: number;
  /** Target X rotation in degrees. */
  tx: number;
  /** Target Y rotation in degrees. */
  ty: number;
  /** Resting flip base angle (multiple of 180: 0 = front, 180 = back, ...). */
  base: number;
}

export interface ImportedCardFileClassification {
  kind: 'holo-pack' | 'parallax-layers' | 'single-background';
  character?: string;
  background?: string;
  ui?: string;
  structure?: string;
  back?: string;
  manifest?: string;
  sceneConfig?: string;
  parallaxLayers: string[];
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

export function clampHoloDepth(depth: number): number {
  if (!Number.isFinite(depth)) return 0;
  return clamp(depth, -3, 3);
}

export function clampContourGlow(glow: number): number {
  if (!Number.isFinite(glow)) return 0.15;
  return clamp(glow, 0, 3);
}

export function clampFoilPower(power: number): number {
  if (!Number.isFinite(power)) return 1.0;
  return clamp(power, 0, 1.5);
}

export function clampHoloThickness(thicknessMm: number): number {
  if (!Number.isFinite(thicknessMm)) return 28;
  return clamp(thicknessMm, 0, 48);
}

export interface VolumetricSlabLayout {
  volumetric: boolean;
  thicknessMm: number;
  slabPx: number;
  halfSlabPx: number;
  backPlateZ: number;
  backdropZ: number;
  frontGlassZ: number;
  characterZ: number;
  plaqueZ: number;
  extrusionStrength: number;
}

/**
 * Computes physical Z-coordinates (in CSS px) for the 6-sided 3D crystal acrylic slab
 * and internal shadowbox layers.
 *
 * - `thicknessMm === 0` degrades cleanly to a razor-thin flat holographic card.
 * - `thicknessMm > 0` creates a watertight 3D acrylic block (`-halfSlabPx .. +halfSlabPx`)
 *   with recessed backdrop, mid-chamber or pop-out Live2D subject, and front crystal glass.
 */
export function computeVolumetricSlabLayout(input: {
  thicknessMm: number;
  depth: number;
  cardWidthPx: number;
}): VolumetricSlabLayout {
  const thicknessMm = clampHoloThickness(input.thicknessMm);
  const depth = clampHoloDepth(input.depth);
  const safeW = Number.isFinite(input.cardWidthPx) ? clamp(input.cardWidthPx, 180, 480) : 340;
  const slabPx = thicknessMm <= 0.25 ? 0 : thicknessMm * (safeW / 290);
  const halfSlabPx = slabPx * 0.5;
  const volumetric = slabPx >= 1;

  if (!volumetric) {
    return {
      volumetric: false,
      thicknessMm: 0,
      slabPx: 0,
      halfSlabPx: 0,
      backPlateZ: -0.25,
      backdropZ: 0.1,
      frontGlassZ: 0.25,
      characterZ: 0.25,
      plaqueZ: 0.35,
      extrusionStrength: 0,
    };
  }

  const backPlateZ = -halfSlabPx;
  const backdropZ = -halfSlabPx + Math.min(2.2, slabPx * 0.08);
  const frontGlassZ = halfSlabPx;

  let characterZ: number;
  if (depth <= 0) {
    // Recessed inside the crystal shadowbox chamber (-halfSlabPx+3 .. 0)
    const innerSpan = Math.max(2, halfSlabPx - 3.5);
    characterZ = (depth / 3) * innerSpan;
  } else {
    // Rises from mid-chamber through front crystal glass and floats physically in front of the slab
    const t = depth / 3;
    const popOutReach = Math.max(14, slabPx * 0.72);
    characterZ = t < 0.3
      ? (t / 0.3) * (halfSlabPx + 1.5)
      : halfSlabPx + 1.5 + ((t - 0.3) / 0.7) * popOutReach;
  }

  const plaqueZ = depth > 0 ? Math.max(frontGlassZ + 1.5, characterZ + 2.5) : frontGlassZ + 0.9;

  return {
    volumetric: true,
    thicknessMm,
    slabPx,
    halfSlabPx,
    backPlateZ,
    backdropZ,
    frontGlassZ,
    characterZ,
    plaqueZ,
    extrusionStrength: clamp(thicknessMm / 48, 0, 1),
  };
}

/**
 * Distributes imported `banana3-25d-parallax` layers (`L1..LN`) across real 3D Z planes
 * inside the recessed shadowbox chamber (`-halfSlabPx + 2 .. +halfSlabPx * 0.28`).
 */
export function computeParallaxLayerZOffsets(layerCount: number, halfSlabPx: number): number[] {
  if (!Number.isFinite(layerCount) || layerCount <= 0) return [];
  const half = Number.isFinite(halfSlabPx) ? Math.max(0, halfSlabPx) : 0;
  const zMin = -half + Math.min(2, half * 0.15);
  const zMax = half * 0.28;
  if (layerCount === 1) return [zMin];
  const out: number[] = [];
  for (let i = 0; i < layerCount; i++) {
    const frac = i / (layerCount - 1);
    out.push(zMin + (zMax - zMin) * frac);
  }
  return out;
}

export interface SlabFaceLighting {
  /** Signed cosine of angle between card front normal and camera (`> 0` front facing). */
  frontDot: number;
  /** Specular sweep percentage (0..100) for front crystal glass reflection. */
  glassSheenPct: number;
  /** Dynamic side-wall light intensities (0..1) driven by studio key light. */
  leftLight: number;
  rightLight: number;
  topLight: number;
  bottomLight: number;
  /** Projected shadow offset on the recessed back wall in px. */
  shadowOffsetX: number;
  shadowOffsetY: number;
}

/**
 * Computes physically motivated lighting cues for the 6-sided crystal slab and
 * cast depth shadow from current 3D card orientation `(rotXDeg, rotYDeg)`.
 */
export function computeSlabFaceLighting(
  rotXDeg: number,
  rotYDeg: number,
  depthSeparationPx = 20
): SlabFaceLighting {
  const rx = Number.isFinite(rotXDeg) ? (rotXDeg * Math.PI) / 180 : 0;
  const ry = Number.isFinite(rotYDeg) ? (rotYDeg * Math.PI) / 180 : 0;
  const sx = Math.sin(rx);
  const cx = Math.cos(rx);
  const sy = Math.sin(ry);
  const cy = Math.cos(ry);

  const frontDot = cx * cy;
  const glassSheenPct = clamp(50 + sy * 44 - sx * 28, 4, 96);

  // Key light from upper-left-front; side brightness intensifies as that edge catches light
  const rightLight = clamp(0.32 + Math.max(0, -sy) * 0.58 + Math.max(0, -sx) * 0.15, 0.18, 1);
  const leftLight = clamp(0.36 + Math.max(0, sy) * 0.56 + Math.max(0, -sx) * 0.18, 0.18, 1);
  const topLight = clamp(0.45 + Math.max(0, -sx) * 0.52, 0.2, 1);
  const bottomLight = clamp(0.28 + Math.max(0, sx) * 0.56, 0.16, 1);

  const sep = clamp(Number.isFinite(depthSeparationPx) ? depthSeparationPx : 20, 4, 72);
  const shadowOffsetX = clamp(6 - sy * sep * 0.55, -26, 26);
  const shadowOffsetY = clamp(8 + sx * sep * 0.55, -24, 28);

  return {
    frontDot,
    glassSheenPct,
    leftLight,
    rightLight,
    topLight,
    bottomLight,
    shadowOffsetX,
    shadowOffsetY,
  };
}

/**
 * Converts card CSS rotation angles (`rotXDeg`, `rotYDeg`) into the shader's
 * view parallax vector `(viewX, viewY)` matching `LerSent001/holo-card/renderer.js`.
 */
export function computeHoloViewVector(
  rotXDeg: number,
  rotYDeg: number
): { viewX: number; viewY: number } {
  const vx = Number.isFinite(rotYDeg) ? Math.sin((rotYDeg * Math.PI) / 180) * 0.65 : 0;
  const vy = Number.isFinite(rotXDeg) ? Math.sin((rotXDeg * Math.PI) / 180) * 0.65 : 0;
  return { viewX: vx, viewY: vy };
}

/**
 * Determines whether the front holographic face is facing the viewer (backside isolation).
 * Mirrors `Math.cos(y * pi/180) * Math.cos(x * pi/180) > 0.001` from `holo-card/viewer.js`.
 */
export function isHoloCardFrontVisible(rotXDeg: number, rotYDeg: number): boolean {
  if (!Number.isFinite(rotXDeg) || !Number.isFinite(rotYDeg)) return true;
  return Math.cos((rotYDeg * Math.PI) / 180) * Math.cos((rotXDeg * Math.PI) / 180) > 0.001;
}

/**
 * Snaps an arbitrary dragged Y rotation angle to the nearest 180° flip face (`0, 180, -180, 360...`).
 */
export function snapCardFlipBase(rotYDeg: number): number {
  if (!Number.isFinite(rotYDeg)) return 0;
  return Math.round(rotYDeg / 180) * 180;
}

/**
 * Computes isotropic aspect-correction UV scale so a source texture `(srcW, srcH)` maps cleanly
 * onto a card of aspect `cardAspect = cardH / cardW` without horizontal or vertical stretching.
 */
export function computeArtAspectScale(
  srcW: number,
  srcH: number,
  cardAspect: number
): { scaleX: number; scaleY: number } {
  if (
    !Number.isFinite(srcW) ||
    !Number.isFinite(srcH) ||
    !Number.isFinite(cardAspect) ||
    srcW <= 0 ||
    srcH <= 0 ||
    cardAspect <= 0
  ) {
    return { scaleX: 1, scaleY: 1 };
  }
  const srcAspect = srcH / srcW;
  if (Math.abs(srcAspect - cardAspect) < 0.005) {
    return { scaleX: 1, scaleY: 1 };
  }
  if (srcAspect < cardAspect) {
    // Wider source (e.g. desktop 16:10 canvas) -> crop left/right cleanly
    return { scaleX: srcAspect / cardAspect, scaleY: 1 };
  }
  // Taller source (e.g. tall mobile portrait canvas) -> crop top/bottom cleanly
  return { scaleX: 1, scaleY: cardAspect / srcAspect };
}

/**
 * Computes target card tilt `(tiltX, tiltY)` in degrees from Studio's active tracking mode.
 *
 * - `gyro`: couples directly to Live2D head tilt driven by phone gyroscope/gravity
 * - `webcam`: head-coupled 3D card perspective driven by MediaPipe / iPhone ARKit 52 pose
 * - `demo`: smooth figure-8 showcase tilt demonstrating foil sweep & pop-out depth
 * - `cursor` / `manual`: pointer hover tilt across the showcase viewport
 */
export function computeCardTiltFromTracking(input: {
  mode: TrackingMode;
  timeSec: number;
  pointerNormX: number;
  pointerNormY: number;
  headYawDeg: number;
  headPitchDeg: number;
}): { tiltX: number; tiltY: number } {
  if (input.mode === 'demo') {
    const t = input.timeSec;
    return {
      tiltX: Math.sin(t * 0.92) * 16,
      tiltY: Math.cos(t * 0.65) * 30,
    };
  }
  if (input.mode === 'gyro') {
    return {
      tiltX: clamp(-input.headPitchDeg * 1.2, -30, 30),
      tiltY: clamp(input.headYawDeg * 1.25, -34, 34),
    };
  }
  if (input.mode === 'webcam') {
    return {
      tiltX: clamp(input.headPitchDeg * 0.85, -26, 26),
      tiltY: clamp(input.headYawDeg * 1.05, -32, 32),
    };
  }
  const px = clamp(Number.isFinite(input.pointerNormX) ? input.pointerNormX : 0, -1, 1);
  const py = clamp(Number.isFinite(input.pointerNormY) ? input.pointerNormY : 0, -1, 1);
  return {
    tiltX: py * 20,
    tiltY: px * 30,
  };
}

/**
 * Advances the card's damped 3D spring orientation frame-rate independently.
 */
export function stepCardOrientation(pose: HoloCardPose, dtSec: number): HoloCardPose {
  const dt = clamp(Number.isFinite(dtSec) ? dtSec : 0.016, 0.001, 0.05);
  // Matches holo-card's ~0.115/frame @ 60fps exponential damping
  const alpha = 1 - Math.exp(-7.4 * dt);
  return {
    ...pose,
    x: pose.x + (pose.tx - pose.x) * alpha,
    y: pose.y + (pose.ty - pose.y) * alpha,
  };
}

export interface AlphaBBox {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  srcW: number;
  srcH: number;
}

export interface SubjectAutoFitRect {
  sx: number;
  sy: number;
  sw: number;
  sh: number;
  dx: number;
  dy: number;
  dw: number;
  dh: number;
  bottomGrounded: boolean;
}

/**
 * Computes isotropic optical framing so ANY Live2D character (bust-up, knee-up, full-body,
 * chibi, wide-winged, or panned/zoomed) fits cleanly inside a standardized card / acrylic brick
 * canvas without distortion or cropped hands/ears.
 */
export function computeSubjectAutoFitRect(
  bbox: AlphaBBox,
  outW: number,
  outH: number
): SubjectAutoFitRect {
  const safeSrcW = Math.max(1, bbox.srcW);
  const safeSrcH = Math.max(1, bbox.srcH);
  const sx = clamp(Math.floor(bbox.minX), 0, safeSrcW - 1);
  const sy = clamp(Math.floor(bbox.minY), 0, safeSrcH - 1);
  const maxX = clamp(Math.ceil(bbox.maxX), sx, safeSrcW - 1);
  const maxY = clamp(Math.ceil(bbox.maxY), sy, safeSrcH - 1);
  const sw = Math.max(1, maxX - sx + 1);
  const sh = Math.max(1, maxY - sy + 1);

  const bottomMarginPx = Math.max(6, Math.round(safeSrcH * 0.045));
  const bottomGrounded = maxY >= safeSrcH - 1 - bottomMarginPx;

  const padX = outW * 0.06;
  const padTop = outH * 0.06;
  const padBottom = outH * (bottomGrounded ? 0.025 : 0.06);
  const availW = Math.max(1, outW - padX * 2);
  const availH = Math.max(1, outH - padTop - padBottom);

  const scale = Math.min(availW / sw, availH / sh);
  const dw = sw * scale;
  const dh = sh * scale;
  const dx = (outW - dw) * 0.5;
  const dy = bottomGrounded ? outH - padBottom - dh : padTop + (availH - dh) * 0.5;

  return { sx, sy, sw, sh, dx, dy, dw, dh, bottomGrounded };
}

export function normalizeAssetFilename(rawPath: string): string {
  const norm = rawPath.replace(/\\/g, '/').trim();
  const idx = norm.lastIndexOf('/');
  return idx >= 0 ? norm.slice(idx + 1) : norm;
}

/**
 * Natural numeric sort matching `banana3-25d-parallax` (`L1.png`, `L2.png`, ..., `L10.png`).
 */
export function sortParallaxLayerFiles(names: readonly string[]): string[] {
  const key = (name: string): [number, string] => {
    const base = normalizeAssetFilename(name);
    const m = base.match(/(\d+)/);
    return [m ? parseInt(m[1], 10) : 999, base.toLowerCase()];
  };
  return [...names].sort((a, b) => {
    const [na, sa] = key(a);
    const [nb, sb] = key(b);
    return na !== nb ? na - nb : sa.localeCompare(sb);
  });
}

/**
 * Classifies a list of user-dropped/selected filenames from either:
 * - `LerSent001/holo-card` (`character.png`, `background.png`, `ui.png`, `structure.png`, `back.png`, `manifest.json`)
 * - `maobao-ai/banana3-25d-parallax` (`scene_config.json` + `L1.png..LN.png`)
 * - Or a single custom card background image.
 */
export function classifyImportedCardFiles(rawPaths: readonly string[]): ImportedCardFileClassification {
  const result: ImportedCardFileClassification = {
    kind: 'single-background',
    parallaxLayers: [],
  };

  const imagePaths: string[] = [];

  for (const raw of rawPaths) {
    const norm = raw.replace(/\\/g, '/').trim();
    const lower = norm.toLowerCase();
    const base = normalizeAssetFilename(norm).toLowerCase();

    // Ignore QA sheets and raw backups inside task directories
    if (lower.includes('/qa/') || lower.startsWith('qa/')) continue;
    if (base.startsWith('original_raw') || base === 'original_clean.png' || base === 'recomposited.png') {
      continue;
    }

    if (base === 'manifest.json') {
      result.manifest = raw;
      continue;
    }
    if (base === 'scene_config.json') {
      result.sceneConfig = raw;
      continue;
    }

    if (!/\.(png|webp|jpe?g)$/i.test(base)) continue;
    imagePaths.push(raw);

    const stem = base.replace(/\.(png|webp|jpe?g)$/i, '');
    if (stem === 'character' || stem === 'char' || stem === 'foreground' || stem === 'fg') {
      result.character = raw;
    } else if (stem === 'background' || stem === 'bg') {
      result.background = raw;
    } else if (stem === 'ui' || stem === 'frame' || stem === 'overlay') {
      result.ui = raw;
    } else if (stem === 'structure' || stem === 'contour' || stem === 'contours') {
      result.structure = raw;
    } else if (stem === 'back' || stem === 'card_back' || stem === 'card-back') {
      result.back = raw;
    }
  }

  const hasHoloRole = Boolean(
    result.manifest || result.character || result.ui || result.structure || (result.background && imagePaths.length > 1)
  );
  if (hasHoloRole) {
    result.kind = 'holo-pack';
    return result;
  }

  if (result.sceneConfig || imagePaths.length >= 2) {
    result.kind = 'parallax-layers';
    result.parallaxLayers = sortParallaxLayerFiles(imagePaths);
    return result;
  }

  if (imagePaths.length === 1) {
    result.kind = 'single-background';
    result.background = imagePaths[0];
  }

  return result;
}
