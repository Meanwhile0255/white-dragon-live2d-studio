/**
 * Per-frame render plan for multi-layer bangs passes (forehead cast shadow & translucent
 * over-bangs brows/lashes). Kept pure and allocation-free for the WebGL2 render loop.
 */

export const MAIN_PASS_MIN_OPACITY = 0.004;
export const BANGS_EFFECT_MIN_OPACITY = 0.02;

export interface BangsPartLike {
  readonly meta: {
    readonly id: string;
    readonly visible: boolean;
  };
  readonly liveOpacity: number;
}

export interface BangsPassPlan {
  /** True when at least one bangs layer is opaque enough (> 0.02) to drive cast shadow & over-bangs. */
  hasVisibleBangs: boolean;
  /** True when the base `hair_bangs` layer itself is visible and should cast forehead shadow alone to avoid alpha stacking. */
  useExactBangsForShadow: boolean;
  /** ID of the last bangs layer drawn in the main pass (`> 0.004`), triggering the over-bangs pass once after all drawn bangs. */
  overBangsTriggerPartId: string | null;
}

export function createBangsPassPlan(): BangsPassPlan {
  return {
    hasVisibleBangs: false,
    useExactBangsForShadow: false,
    overBangsTriggerPartId: null,
  };
}

export function isPartDrawnInMainPass(visible: boolean, liveOpacity: number): boolean {
  return visible && Number.isFinite(liveOpacity) && liveOpacity > MAIN_PASS_MIN_OPACITY;
}

export function isBangsEffectActive(visible: boolean, liveOpacity: number): boolean {
  return visible && Number.isFinite(liveOpacity) && liveOpacity > BANGS_EFFECT_MIN_OPACITY;
}

/**
 * Scales the forehead cast-shadow alpha by the casting bangs layer's effective live opacity
 * (including any angle-driven fade), clamped to `[0, 1]`.
 */
export function computeBangsShadowOpacity(
  shadowAlpha: number,
  casterLiveOpacity: number
): number {
  if (!Number.isFinite(shadowAlpha) || !Number.isFinite(casterLiveOpacity)) return 0;
  return Math.max(0, Math.min(1, shadowAlpha * casterLiveOpacity));
}

/**
 * Resolves the per-frame bangs pass plan in-place from all `HAIR_BANGS` parts (ordered by zIndex).
 *
 * - Picks the last *currently drawn* bangs layer as `overBangsTriggerPartId` so hiding or zeroing
 *   the highest-zIndex bangs layer never skips the translucent over-bangs pass for remaining layers.
 * - Keeps the exact `hair_bangs` base layer as the sole forehead cast-shadow caster while visible
 *   (avoiding multi-strand shadow alpha stacking), falling back to visible sub-strands if hidden.
 */
export function resolveBangsPassPlanInto(
  allBangsParts: readonly BangsPartLike[],
  out: BangsPassPlan
): BangsPassPlan {
  let hasVisibleBangs = false;
  let useExactBangsForShadow = false;
  let lastDrawnBangsId: string | null = null;

  for (let i = 0; i < allBangsParts.length; i++) {
    const part = allBangsParts[i];
    if (!isPartDrawnInMainPass(part.meta.visible, part.liveOpacity)) continue;
    lastDrawnBangsId = part.meta.id;
    if (isBangsEffectActive(part.meta.visible, part.liveOpacity)) {
      hasVisibleBangs = true;
      if (part.meta.id === 'hair_bangs') {
        useExactBangsForShadow = true;
      }
    }
  }

  out.hasVisibleBangs = hasVisibleBangs;
  out.useExactBangsForShadow = useExactBangsForShadow;
  out.overBangsTriggerPartId = hasVisibleBangs ? lastDrawnBangsId : null;
  return out;
}

export function resolveBangsPassPlan(allBangsParts: readonly BangsPartLike[]): BangsPassPlan {
  return resolveBangsPassPlanInto(allBangsParts, createBangsPassPlan());
}
