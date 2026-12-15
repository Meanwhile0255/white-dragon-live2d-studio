import type { PartRect } from '../types/live2d.ts';
import { MAIN_PASS_MIN_OPACITY, isPartDrawnInMainPass } from './bangsPassPlan.ts';

/**
 * Pure ARKit `tongueOut` mapping and WebGL2 tongue rendering helpers.
 * Shared across `IPhoneVtsTracker`, `parseRigManifest`, and `Live2DWebGLRenderer`.
 */

export const TONGUE_OUT_DEADZONE = 0.08;
export const TONGUE_OUT_GAIN = 1.25;
export const TONGUE_PROTRUDE_MIN = 0.08;
export const TONGUE_MIN_MOUTH_OPEN = 0.30;

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

/** Dedicated optional protruding-tongue artwork part (`mouth_tongue_out*`). */
export function isTongueOutPartId(id: string): boolean {
  return id.startsWith('mouth_tongue_out');
}

/** Inner mouth tongue part (`mouth_tongue*`, excluding dedicated `mouth_tongue_out*`). */
export function isInnerTonguePartId(id: string): boolean {
  return id.startsWith('mouth_tongue') && !isTongueOutPartId(id);
}

/** Legacy cavity-nested tongue part (`mouth_cavity_tongue*`) that uses mouth-cavity bounds at rest. */
export function isCavityTonguePartId(id: string): boolean {
  return id.startsWith('mouth_cavity_tongue');
}

/**
 * Normalize legacy/authoring `opacity: 0` defaults on parameter-driven `mouth_tongue_out*`
 * overlays to `1` at manifest parse time so static compositors can keep them hidden while
 * the studio slider and WebGL2 renderer start consistently at 100%.
 */
export function normalizeTongueManifestOpacity(id: string, normalizedOpacity: number): number {
  if (isTongueOutPartId(id) && Number.isFinite(normalizedOpacity) && normalizedOpacity <= 0.001) {
    return 1;
  }
  return normalizedOpacity;
}

/**
 * Maps raw Apple ARKit `tongueOut` [0..1] to `ParamMouthTongueOut` [0..1] with a deadzone
 * that prevents micro-triggers during normal speech and scales with `mouthSensitivity`.
 */
export function mapIphoneTongueOut(rawTongueOut: number, mouthSensitivity: number): number {
  if (!Number.isFinite(rawTongueOut) || rawTongueOut <= TONGUE_OUT_DEADZONE) {
    return 0;
  }
  const sens = Number.isFinite(mouthSensitivity) ? Math.max(0, mouthSensitivity) : 1;
  const normalized = (rawTongueOut - TONGUE_OUT_DEADZONE) / (1 - TONGUE_OUT_DEADZONE);
  const mapped = clamp(normalized * TONGUE_OUT_GAIN * sens, 0, 1);
  return mapped === 0 ? 0 : mapped;
}

/**
 * Computes a gentle minimum mouth-open floor when sticking the tongue out so the lips start
 * parting before the protruding tongue fades in (never poking through a closed line mouth).
 * Strictly `0` at rest.
 */
export function computeTongueMouthOpenFloor(tongueOut: number): number {
  if (!Number.isFinite(tongueOut) || tongueOut <= 0.001) return 0;
  return smoothstep01(0.02, 0.20, clamp(tongueOut, 0, 1)) * TONGUE_MIN_MOUTH_OPEN;
}

/**
 * Multiplier applied to `fPoutBlend` so `mouth_pout` (often layered above `mouth_lip_open`)
 * fades completely to `0` as the tongue protrudes instead of ghosting over the tongue.
 * Strictly `1` when `tongueOut === 0`.
 */
export function computeTonguePoutDamping(tongueOut: number): number {
  if (!Number.isFinite(tongueOut) || tongueOut <= 0.001) return 1;
  return 1 - smoothstep01(0.06, 0.32, clamp(tongueOut, 0, 1));
}

/** Raises `mouthOpenY` to at least the subtle tongue-out mouth floor without reducing wider openings. */
export function coupleMouthOpenWithTongueOut(mouthOpenY: number, tongueOut: number): number {
  const base = Number.isFinite(mouthOpenY) ? clamp(mouthOpenY, 0, 1) : 0;
  const floor = computeTongueMouthOpenFloor(tongueOut);
  return floor > 0 ? Math.max(base, floor) : base;
}

/**
 * Opacity for dedicated unclipped `mouth_tongue_out*` artwork.
 * Strictly `0` when `tongueOut <= TONGUE_PROTRUDE_MIN` or `openAlpha <= 0` so it never draws
 * over a closed mouth line.
 */
export function computeTongueOutPartOpacity(
  baseOpacity: number,
  tongueOut: number,
  openAlpha: number
): number {
  const base = Number.isFinite(baseOpacity) ? clamp(baseOpacity, 0, 1) : 0;
  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;
  const open = Number.isFinite(openAlpha) ? clamp(openAlpha, 0, 1) : 0;
  if (base <= 0 || t <= TONGUE_PROTRUDE_MIN || open <= 0) return 0;
  return base * smoothstep01(TONGUE_PROTRUDE_MIN, 0.28, t) * open;
}

/**
 * Opacity for inner `mouth_tongue` parts in the main pass.
 * - Strictly identical to `base * open * (1 - pout)` when `tongueOut === 0`.
 * - Fades smoothly out when a dedicated `mouth_tongue_out` layer takes over.
 * - In fallback mode, stays opaque when clipped to `mouth_cavity` (filling behind upper teeth)
 *   or when no over-lip fallback trigger is drawn, and crossfades out when unclipped
 *   (`isClipped === false && hasOverLipFallback === true`) so raw PNG edges do not double-draw
 *   behind `mouth_lip_open` while the `u_mode == 5` over-lip pass takes over.
 */
export function computeInnerTongueOpacity(
  baseOpacity: number,
  openAlpha: number,
  poutBlend: number,
  tongueOut: number,
  hasDedicatedTongueOut: boolean,
  isClipped = true,
  hasOverLipFallback = true
): number {
  const base = Number.isFinite(baseOpacity) ? clamp(baseOpacity, 0, 1) : 0;
  const open = Number.isFinite(openAlpha) ? clamp(openAlpha, 0, 1) : 0;
  const pout = Number.isFinite(poutBlend) ? clamp(poutBlend, 0, 1) : 0;
  const normalOpacity = base * open * (1 - pout);
  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;
  if (t <= 0.001) return normalOpacity;
  if (hasDedicatedTongueOut) {
    return normalOpacity * (1 - smoothstep01(0.12, 0.38, t));
  }
  if (!isClipped && hasOverLipFallback) {
    return normalOpacity * (1 - smoothstep01(TONGUE_PROTRUDE_MIN, 0.28, t));
  }
  return base * open * Math.max(1 - pout, smoothstep01(TONGUE_PROTRUDE_MIN, 0.28, t));
}

/**
 * Opacity for the unclipped over-lip protruding tongue fallback pass (`u_mode == 5`).
 * Strictly gated by `openAlpha` so it never appears over a closed mouth line.
 */
export function computeTongueFallbackPassOpacity(
  baseOpacity: number,
  tongueOut: number,
  openAlpha: number
): number {
  const base = Number.isFinite(baseOpacity) ? clamp(baseOpacity, 0, 1) : 0;
  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;
  const open = Number.isFinite(openAlpha) ? clamp(openAlpha, 0, 1) : 0;
  if (base <= 0 || t <= TONGUE_PROTRUDE_MIN || open <= 0) return 0;
  return base * smoothstep01(TONGUE_PROTRUDE_MIN, 0.28, t) * open;
}

export interface TonguePartLike {
  readonly meta: {
    readonly id: string;
    readonly visible: boolean;
    readonly opacity: number;
  };
  readonly liveOpacity: number;
}

export interface TonguePassPlan {
  /** True when the rig has a visible dedicated `mouth_tongue_out*` layer. */
  hasVisibleDedicatedTongueOut: boolean;
  /** True when the deferred unclipped over-lip fallback pass (`u_mode == 5`) should run. */
  useFallbackOverLipPass: boolean;
  /** ID of the last drawn `MOUTH_CAVITY` part (typically `mouth_lip_open`) that triggers the over-lip pass. */
  overLipTriggerPartId: string | null;
}

export function createTonguePassPlan(): TonguePassPlan {
  return {
    hasVisibleDedicatedTongueOut: false,
    useFallbackOverLipPass: false,
    overLipTriggerPartId: null,
  };
}

/**
 * Single authoritative check for whether a rig has a drawable dedicated `mouth_tongue_out*` part.
 * Uses `MAIN_PASS_MIN_OPACITY` so `prepareFrameKinematics`, `resolveTonguePassPlanInto`, and
 * the main-pass draw filter never disagree in the `(0.001, 0.004]` opacity band.
 */
export function hasVisibleDedicatedTongueOutPart(
  mouthTongueOutParts: readonly TonguePartLike[]
): boolean {
  for (let i = 0; i < mouthTongueOutParts.length; i++) {
    const p = mouthTongueOutParts[i];
    if (p.meta.visible && Number.isFinite(p.meta.opacity) && p.meta.opacity > MAIN_PASS_MIN_OPACITY) {
      return true;
    }
  }
  return false;
}

/**
 * Predicts whether at least one non-tongue `MOUTH_CAVITY` part will be drawn in the main pass
 * (and therefore can trigger the deferred `u_mode == 5` over-lip fallback pass).
 */
export function hasDrawnMouthCavityPart(
  mouthCavityParts: readonly TonguePartLike[],
  openAlpha: number,
  poutBlend: number
): boolean {
  const open = Number.isFinite(openAlpha) ? clamp(openAlpha, 0, 1) : 0;
  const pout = Number.isFinite(poutBlend) ? clamp(poutBlend, 0, 1) : 0;
  const scale = open * (1 - pout);
  if (scale <= 0) return false;
  for (let i = 0; i < mouthCavityParts.length; i++) {
    const p = mouthCavityParts[i];
    if (
      Number.isFinite(p.meta.opacity) &&
      isPartDrawnInMainPass(p.meta.visible, p.meta.opacity * scale)
    ) {
      return true;
    }
  }
  return false;
}

/**
 * Resolves the per-frame tongue rendering plan in-place (zero allocations).
 * Picks the last drawn `MOUTH_CAVITY` layer (e.g. `mouth_lip_open`, falling back to `mouth_cavity`)
 * so the protruding tongue fallback renders cleanly above the lower lip on both stencil and soft-clip rigs.
 */
export function resolveTonguePassPlanInto(
  mouthCavityParts: readonly TonguePartLike[],
  mouthTongueParts: readonly TonguePartLike[],
  mouthTongueOutParts: readonly TonguePartLike[],
  tongueOut: number,
  out: TonguePassPlan
): TonguePassPlan {
  const hasVisibleDedicatedTongueOut = hasVisibleDedicatedTongueOutPart(mouthTongueOutParts);

  let hasVisibleInnerTongue = false;
  for (let i = 0; i < mouthTongueParts.length; i++) {
    const p = mouthTongueParts[i];
    if (p.meta.visible && Number.isFinite(p.meta.opacity) && p.meta.opacity > MAIN_PASS_MIN_OPACITY) {
      hasVisibleInnerTongue = true;
      break;
    }
  }

  let lastDrawnCavityId: string | null = null;
  for (let i = 0; i < mouthCavityParts.length; i++) {
    const p = mouthCavityParts[i];
    if (isPartDrawnInMainPass(p.meta.visible, p.liveOpacity)) {
      lastDrawnCavityId = p.meta.id;
    }
  }

  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;
  const useFallbackOverLipPass =
    !hasVisibleDedicatedTongueOut &&
    hasVisibleInnerTongue &&
    t > TONGUE_PROTRUDE_MIN &&
    lastDrawnCavityId !== null;

  out.hasVisibleDedicatedTongueOut = hasVisibleDedicatedTongueOut;
  out.useFallbackOverLipPass = useFallbackOverLipPass;
  out.overLipTriggerPartId = useFallbackOverLipPass ? lastDrawnCavityId : null;
  return out;
}

export function resolveTonguePassPlan(
  mouthCavityParts: readonly TonguePartLike[],
  mouthTongueParts: readonly TonguePartLike[],
  mouthTongueOutParts: readonly TonguePartLike[],
  tongueOut: number
): TonguePassPlan {
  return resolveTonguePassPlanInto(
    mouthCavityParts,
    mouthTongueParts,
    mouthTongueOutParts,
    tongueOut,
    createTonguePassPlan()
  );
}

/**
 * Applies protruding tongue fallback displacement on top of an already-deformed mouth point
 * (used for cavity-nested `mouth_cavity_tongue*` layers so their rest pose stays bit-identical
 * to `mouthShapeInPlace` when `tongueOut === 0`).
 */
export function applyTongueProtrusionDeltaInto(
  x: number,
  y: number,
  v: number,
  bounds: PartRect,
  mouthShiftX: number,
  mouthX: number,
  tongueOut: number,
  out: Float32Array | [number, number]
): void {
  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;
  if (t <= 0) {
    out[0] = x;
    out[1] = y;
    return;
  }
  const centerX = bounds.x + bounds.w * 0.5 + mouthShiftX;
  const vClamped = clamp(v, 0, 1);
  const vPow = Math.pow(vClamped, 1.35);
  const taper = 1 - t * (0.14 + 0.16 * vPow);
  const tipSwayX = mouthX * 4.5 * t * vPow;
  const rootDropY = t * bounds.h * 0.12 * (1 - vClamped);
  const droopY = t * (bounds.h * 0.52 + 8.0) * vPow;
  out[0] = centerX + (x - centerX) * taper + tipSwayX;
  out[1] = y + rootDropY + droopY;
}

/**
 * Pure local-space tongue vertex deformation (before `applyHeadTransformInPlace`), written into `out`.
 *
 * - For inner `mouth_tongue` (`isDedicatedOut === false`), when `tongueOut === 0`, the result is
 *   bit-identical to the legacy mouth-tongue deformation.
 * - When `tongueOut > 0` in fallback mode, lowers the root gently beneath upper teeth while
 *   extending and tapering the lower tip downward past the lower lip.
 * - For dedicated `mouth_tongue_out*` artwork (`isDedicatedOut === true`), scales smoothly out
 *   from its upper anchor with subtle `mouthX` lateral sway.
 */
export function deformTongueVertexInto(
  x: number,
  y: number,
  u: number,
  v: number,
  bounds: PartRect,
  mouthScaleX: number,
  mouthShiftX: number,
  mouthOpen: number,
  mouthPucker: number,
  mouthX: number,
  tongueOut: number,
  isDedicatedOut: boolean,
  out: Float32Array | [number, number]
): void {
  const boxCx = bounds.x + bounds.w * 0.5;
  const t = Number.isFinite(tongueOut) ? clamp(tongueOut, 0, 1) : 0;

  if (isDedicatedOut) {
    const topY = bounds.y + bounds.h * 0.12;
    const vClamped = clamp(v, 0, 1);
    const scaleX = Math.max(0.55, mouthScaleX * 0.96) * (0.76 + t * 0.24);
    const scaleY = 0.32 + t * 0.72;
    const swayX = mouthX * 4.5 * t * vClamped * vClamped;
    out[0] = boxCx + (x - boxCx) * scaleX + mouthShiftX * 0.96 + swayX;
    out[1] = topY + (y - topY) * scaleY + t * 3.0 * vClamped - mouthX * (u - 0.5) * 2.4;
    return;
  }

  const topY = bounds.y + bounds.h * 0.15;
  const baseScaleX = Math.max(0.5, mouthScaleX * 0.95);
  const baseY =
    topY +
    (y - topY) * (0.38 + mouthOpen * 0.8) +
    mouthOpen * 3.2 +
    mouthPucker * 2.2 -
    mouthX * (u - 0.5) * 3.6;

  if (t <= 0) {
    out[0] = boxCx + (x - boxCx) * baseScaleX + mouthShiftX * 0.96;
    out[1] = baseY;
    return;
  }

  const vClamped = clamp(v, 0, 1);
  const vPow = Math.pow(vClamped, 1.35);
  const widthScale = baseScaleX * (1 - t * (0.14 + 0.16 * vPow));
  const tipSwayX = mouthX * 4.5 * t * vPow;
  const rootDropY = t * bounds.h * 0.12 * (1 - vClamped);
  const droopY = t * (bounds.h * 0.52 + 8.0) * vPow;

  out[0] = boxCx + (x - boxCx) * widthScale + mouthShiftX * 0.96 + tipSwayX;
  out[1] = baseY + rootDropY + droopY;
}
