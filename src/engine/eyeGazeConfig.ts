import type { EyeGazeConfig } from '../characters/types.ts';

export const DEFAULT_EYE_GAZE_LEGACY: Readonly<EyeGazeConfig> = {
  irisX: 9.5,
  irisUpY: 6.5,
  irisDownY: 6.5,
  pupilX: 9.5,
  pupilUpY: 6.5,
  pupilDownY: 6.5,
  highlightMainX: 10.0,
  highlightMainY: 6.8,
  highlightSubX: 9.0,
  highlightSubY: 6.0,
};

export const DEFAULT_EYE_GAZE_LAYERED: Readonly<EyeGazeConfig> = {
  irisX: 4.4,
  irisUpY: 2.4,
  irisDownY: 3.2,
  pupilX: 10.4,
  pupilUpY: 6.6,
  pupilDownY: 5.4,
  highlightMainX: 9.2,
  highlightMainY: 5.8,
  highlightSubX: 5.0,
  highlightSubY: 3.2,
};

export const LEGACY_STARRY_GAZE_X = 9.6;
export const LEGACY_STARRY_GAZE_Y = 6.5;

/**
 * Selects the active per-eye gaze travel config: explicit `pack.json` `render.eyeGaze` override
 * wins, otherwise layered-pupil eyes use `DEFAULT_EYE_GAZE_LAYERED` and single-iris eyes use
 * `DEFAULT_EYE_GAZE_LEGACY`.
 */
export function resolveEyeGazeConfig(
  customEyeGaze: EyeGazeConfig | undefined,
  hasIndependentPupil: boolean
): Readonly<EyeGazeConfig> {
  if (customEyeGaze) return customEyeGaze;
  return hasIndependentPupil ? DEFAULT_EYE_GAZE_LAYERED : DEFAULT_EYE_GAZE_LEGACY;
}

/**
 * Resolves starry-eye overlay gaze travel. Legacy single-iris rigs without a custom `render.eyeGaze`
 * keep their original `9.6 / 6.5` travel, while layered-pupil rigs and custom configs follow
 * `highlightMainX / highlightMainY`.
 */
export function resolveStarryEyeGazeX(
  customEyeGaze: EyeGazeConfig | undefined,
  hasIndependentPupil: boolean
): number {
  if (!customEyeGaze && !hasIndependentPupil) return LEGACY_STARRY_GAZE_X;
  return resolveEyeGazeConfig(customEyeGaze, hasIndependentPupil).highlightMainX;
}

export function resolveStarryEyeGazeY(
  customEyeGaze: EyeGazeConfig | undefined,
  hasIndependentPupil: boolean
): number {
  if (!customEyeGaze && !hasIndependentPupil) return LEGACY_STARRY_GAZE_Y;
  return resolveEyeGazeConfig(customEyeGaze, hasIndependentPupil).highlightMainY;
}

/**
 * Resolves a single eye's normalized gaze component in [-1, 1] from the binocular base
 * (`ParamEyeBallX` / `ParamEyeBallY`) and its zero-default differential (`ParamEyeBallDiffX` / `DiffY`).
 * Avatar `_L` (screen-right) receives `base + diff`; `_R` (screen-left) receives `base - diff`.
 */
export function resolveSideEyeGaze(
  base: number,
  diff: number,
  isLeftPart: boolean
): number {
  const safeBase = Number.isFinite(base) ? base : 0;
  const safeDiff = Number.isFinite(diff) ? diff : 0;
  const raw = isLeftPart ? safeBase + safeDiff : safeBase - safeDiff;
  const clamped = raw < -1 ? -1 : raw > 1 ? 1 : raw;
  return clamped === 0 ? 0 : clamped;
}
