import { evalBezierPath1D } from './bezierWarp.ts';

export type VBridgerTrackingSource = 'iphone' | 'webcam';

export interface VBridgerFineMouthInput {
  source: VBridgerTrackingSource;
  mouthSensitivity: number;
  /** +1 when user's screen-right motion maps to +ParamMouthX, -1 when mirror is disabled. */
  screenRightSign: 1 | -1;
}

export interface VBridgerFineMouthResult {
  mouthPress: number;
  mouthShrug: number;
  mouthUpperUp: number;
  mouthLowerDown: number;
  noseSneer: number;
  /** Subtle asymmetric lip/sneer horizontal skew contribution for ParamMouthX. */
  asymmetricMouthX: number;
}

function clamp01(v: number): number {
  if (!Number.isFinite(v) || v <= 0) return 0;
  return v >= 1 ? 1 : v;
}

function readBs(bs: Record<string, number>, key: string): number {
  const v = bs[key];
  return typeof v === 'number' ? clamp01(v) : 0;
}

function applyDeadzone(raw: number, deadzone: number, gain: number): number {
  if (raw <= deadzone) return 0;
  return clamp01(((raw - deadzone) / (1 - deadzone)) * gain);
}

/**
 * Maps the 13 VBridger fine mouth & nose-sneer ARKit blendshapes into 5 compact,
 * zero-default Live2D parameters with source-aware deadzones and cross-talk suppression:
 * - Lip press & inward roll (4): mouthPressLeft/Right, mouthRollUpper/Lower -> ParamMouthPress
 * - Lip shrug & chin push   (3): mouthShrugUpper/Lower, jawForward          -> ParamMouthShrug
 * - Upper / lower reveal    (4): mouthUpperUpLeft/Right, mouthLowerDownL/R  -> ParamMouthUpperUp / LowerDown
 * - Nose sneer              (2): noseSneerLeft/Right                        -> ParamNoseSneer
 */
export function mapVBridgerFineMouthAndNose(
  bs: Record<string, number>,
  input: VBridgerFineMouthInput
): VBridgerFineMouthResult {
  const isWebcam = input.source === 'webcam';
  const mouthSens = Number.isFinite(input.mouthSensitivity) ? Math.max(0, input.mouthSensitivity) : 1;

  const pressL = readBs(bs, 'mouthPressLeft');
  const pressR = readBs(bs, 'mouthPressRight');
  const rollUpper = readBs(bs, 'mouthRollUpper');
  const rollLower = readBs(bs, 'mouthRollLower');

  const shrugUpper = readBs(bs, 'mouthShrugUpper');
  const shrugLower = readBs(bs, 'mouthShrugLower');
  const jawForward = readBs(bs, 'jawForward');

  const upperUpL = readBs(bs, 'mouthUpperUpLeft');
  const upperUpR = readBs(bs, 'mouthUpperUpRight');
  const lowerDownL = readBs(bs, 'mouthLowerDownLeft');
  const lowerDownR = readBs(bs, 'mouthLowerDownRight');

  const sneerL = readBs(bs, 'noseSneerLeft');
  const sneerR = readBs(bs, 'noseSneerRight');

  const pressAvg = (pressL + pressR) * 0.5;
  const rollAvg = (rollUpper + rollLower) * 0.5;
  const rawPress = Math.min(1, Math.max(pressAvg, rollAvg) + Math.min(pressAvg, rollAvg) * 0.35);

  const shrugSecondary = Math.max(shrugUpper * 0.85, jawForward * 0.75);
  const rawShrug = Math.min(
    1,
    Math.max(shrugLower, shrugSecondary) + Math.min(shrugLower, shrugSecondary) * 0.3
  );

  const rawUpperUp = (upperUpL + upperUpR) * 0.5;
  const rawLowerDown = (lowerDownL + lowerDownR) * 0.5;
  const rawSneer = (sneerL + sneerR) * 0.5;

  let mouthPress: number;
  let mouthShrug: number;
  let mouthUpperUp: number;
  let mouthLowerDown: number;
  let noseSneer: number;

  if (isWebcam) {
    // 2D MediaPipe RGB inference has resting noise and open/pucker bleed on depth-ambiguous
    // lip press/roll/shrug/jawForward channels, so apply tighter deadzones & cross-talk damping.
    const jawOpen = readBs(bs, 'jawOpen');
    const puckerRaw = readBs(bs, 'mouthPucker');
    const openDamp = 1 - Math.min(0.65, jawOpen * 0.85);
    const effectiveShrug = Math.max(0, rawShrug - puckerRaw * 0.25);

    mouthPress = applyDeadzone(rawPress * openDamp, 0.16, 1.05 * mouthSens);
    mouthShrug = applyDeadzone(effectiveShrug, 0.18, 1.0 * mouthSens);
    mouthUpperUp = applyDeadzone(rawUpperUp, 0.08, 1.25 * mouthSens);
    mouthLowerDown = applyDeadzone(rawLowerDown, 0.08, 1.2 * mouthSens);
    noseSneer = applyDeadzone(rawSneer, 0.1, 1.22 * mouthSens);
  } else {
    // Apple TrueDepth ARKit 52 provides clean depth-resolved separation across all 13 channels.
    mouthPress = applyDeadzone(rawPress, 0.04, 1.25 * mouthSens);
    mouthShrug = applyDeadzone(rawShrug, 0.05, 1.22 * mouthSens);
    mouthUpperUp = applyDeadzone(rawUpperUp, 0.04, 1.35 * mouthSens);
    mouthLowerDown = applyDeadzone(rawLowerDown, 0.04, 1.3 * mouthSens);
    noseSneer = applyDeadzone(rawSneer, 0.05, 1.35 * mouthSens);
  }

  // Respect wire handedness: VTS iOS swaps *Left/*Right relative to user anatomy (screen-right -> *Left),
  // whereas MediaPipe emits anatomical names (screen-right -> *Right).
  const rawAsym = isWebcam
    ? (upperUpR - upperUpL) * 0.65 + (sneerR - sneerL) * 0.35
    : (upperUpL - upperUpR) * 0.65 + (sneerL - sneerR) * 0.35;
  const asymDeadzone = isWebcam ? 0.12 : 0.06;
  const asymMag = applyDeadzone(Math.abs(rawAsym), asymDeadzone, 0.32 * mouthSens);
  const asymmetricMouthX =
    asymMag === 0 ? 0 : Math.sign(rawAsym) * Math.min(0.28, asymMag) * input.screenRightSign;

  return {
    mouthPress,
    mouthShrug,
    mouthUpperUp,
    mouthLowerDown,
    noseSneer,
    asymmetricMouthX,
  };
}

/** Cavity/tongue opacity multiplier under tucked/pressed lips (strictly 1 when mouthPress === 0). */
export function computeMouthPressOpacityScale(mouthPress: number): number {
  const press = clamp01(mouthPress);
  return 1 - press * 0.35;
}

/**
 * Teeth opacity multiplier combining legacy pucker/funnel attenuation with fine upper-lip reveal
 * and tucked-lip suppression. Bit-identical to legacy math when mouthPress === 0 and mouthUpperUp === 0.
 */
export function computeMouthTeethOpacityFactor(
  mouthPucker: number,
  mouthFunnel: number,
  mouthPress: number,
  mouthUpperUp: number
): number {
  const pucker = clamp01(mouthPucker);
  const funnel = clamp01(mouthFunnel);
  const legacy = Math.max(0.18, 1 - pucker * 0.65 - funnel * 0.35);
  const press = clamp01(mouthPress);
  const upperUp = clamp01(mouthUpperUp);
  if (press === 0 && upperUp === 0) return legacy;
  const revealed = Math.min(1, legacy + upperUp * 0.45);
  return Math.max(0.08, revealed * (1 - press * 0.55));
}

/**
 * Strictly positive vertical scale for open mouth cavity combining legacy open/funnel/pucker
 * with upper/lower lip parting and multiplicative lip-press compression (never inverts triangles
 * regardless of mouth bounding-box height, and bit-identical to legacy math at 0).
 */
export function computeFineMouthScaleY(
  mouthOpen: number,
  mouthFunnel: number,
  mouthPucker: number,
  mouthPress: number,
  mouthUpperUp: number,
  mouthLowerDown: number
): number {
  const open = clamp01(mouthOpen);
  const funnel = clamp01(mouthFunnel);
  const pucker = clamp01(mouthPucker);
  const baseScaleY = 0.24 + open * 0.92 + funnel * 0.24 - pucker * 0.16;
  const press = clamp01(mouthPress);
  const upperUp = clamp01(mouthUpperUp);
  const lowerDown = clamp01(mouthLowerDown);
  if (press === 0 && upperUp === 0 && lowerDown === 0) return baseScaleY;
  return (baseScaleY + upperUp * 0.12 + lowerDown * 0.16) * (1 - press * 0.28);
}

/**
 * Vertical offset delta for open mouth cavity vertices driven by lip shrug and upper/lower parting.
 * Every v-dependent term has non-negative derivative (dy/dv >= 0) so meshes and outline normals
 * can never invert; strictly 0 when all fine mouth parameters are 0.
 */
export function computeFineMouthCavityDeltaY(
  u: number,
  v: number,
  mouthShrug: number,
  mouthUpperUp: number,
  mouthLowerDown: number
): number {
  if (!Number.isFinite(u) || !Number.isFinite(v)) return 0;
  const shrug = clamp01(mouthShrug);
  const upperUp = clamp01(mouthUpperUp);
  const lowerDown = clamp01(mouthLowerDown);
  if (shrug === 0 && upperUp === 0 && lowerDown === 0) {
    return 0;
  }
  const centerDome = evalBezierPath1D(u, 0.15, 1.0, 1.0, 0.15);
  return (
    -upperUp * 4.6 * centerDome * (1 - v) +
    lowerDown * 5.0 * centerDome * v -
    shrug * 3.2 * (0.4 + 0.6 * centerDome)
  );
}

/**
 * Local rest-space transform for PartRole.NOSE under ParamNoseSneer (writes out[0], out[1]).
 * Strictly identity when noseSneer === 0.
 */
export function computeNoseSneerLocalInPlace(
  x: number,
  y: number,
  boxCx: number,
  boxCy: number,
  noseSneer: number,
  out: Float32Array
): void {
  const sneer = clamp01(noseSneer);
  if (sneer <= 0) {
    out[0] = x;
    out[1] = y;
    return;
  }
  const stretchX = 1 + sneer * 0.1;
  const squishY = 1 - sneer * 0.18;
  out[0] = boxCx + (x - boxCx) * stretchX;
  out[1] = boxCy + (y - boxCy) * squishY - sneer * 3.2;
}

/** Vertical lift (px, negative = up) of the nose tip under ParamNoseSneer for shader alignment. */
export function computeNoseSneerTipLiftY(noseSneer: number): number {
  const sneer = clamp01(noseSneer);
  return sneer <= 0 ? 0 : -sneer * 3.2;
}
