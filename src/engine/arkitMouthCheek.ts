export type ArkitTrackerProfile = 'webcam' | 'iphone';

export interface ArkitMouthCheekInput {
  profile: ArkitTrackerProfile;
  blendShapes: Readonly<Record<string, number>>;
  calibratedJawOpen: number;
  mouthSensitivity: number;
  mirror: boolean;
}

export interface ArkitMouthCheekOutput {
  mouthOpenY: number;
  mouthForm: number;
  mouthFunnel: number;
  mouthPucker: number;
  mouthX: number;
  cheekPuff: number;
  cheek: number;
  eyeLSmile: number;
  eyeRSmile: number;
}

interface MouthCheekProfileConfig {
  /** VTube Studio iOS swaps *Left/*Right names relative to user anatomy; MediaPipe uses anatomical sides. */
  swappedSides: boolean;
  jawCalWeight: number;
  mouthCloseWeight: number;
  jawDeadzone: number;
  jawGain: number;
  puckerGain: number;
  funnelGain: number;
  mouthLateralGain: number;
  jawLateralDeadzone: number;
  jawLateralGain: number;
  mouthFormBias: number;
  mouthFormSmileGain: number;
  mouthFormFrownGain: number;
  mouthFormPuckerPenalty: number;
  stretchDeadzone: number;
  stretchGain: number;
  dimpleDeadzone: number;
  dimpleGain: number;
  cheekPuffGain: number;
  cheekSmileGain: number;
  cheekPuffBlushGain: number;
  cheekSquintBlushGain: number;
  cheekMax: number;
  eyeSmileMouthGain: number;
  eyeSmileEyeSquintGain: number;
  eyeSmileCheekSquintGain: number;
  eyeSmileScale: number;
  eyeSmileMax: number;
}

const WEBCAM_PROFILE: Readonly<MouthCheekProfileConfig> = {
  swappedSides: false,
  jawCalWeight: 0.5,
  mouthCloseWeight: 0.45,
  jawDeadzone: 0.04,
  jawGain: 1.85,
  puckerGain: 1.45,
  funnelGain: 1.55,
  mouthLateralGain: 1.5,
  jawLateralDeadzone: 0.04,
  jawLateralGain: 0.65,
  mouthFormBias: 0,
  mouthFormSmileGain: 1.4,
  mouthFormFrownGain: 1.15,
  mouthFormPuckerPenalty: 0.55,
  stretchDeadzone: 0.06,
  stretchGain: 0.32,
  dimpleDeadzone: 0.12,
  dimpleGain: 0.16,
  cheekPuffGain: 1.5,
  cheekSmileGain: 0.72,
  cheekPuffBlushGain: 0.35,
  cheekSquintBlushGain: 0.28,
  cheekMax: 1,
  eyeSmileMouthGain: 0.72,
  eyeSmileEyeSquintGain: 0.65,
  eyeSmileCheekSquintGain: 0.18,
  eyeSmileScale: 1,
  eyeSmileMax: 1,
};

const IPHONE_PROFILE: Readonly<MouthCheekProfileConfig> = {
  swappedSides: true,
  jawCalWeight: 0.6,
  mouthCloseWeight: 0.45,
  jawDeadzone: 0.055,
  jawGain: 1.65,
  puckerGain: 1.35,
  funnelGain: 1.4,
  mouthLateralGain: 1.1,
  jawLateralDeadzone: 0.02,
  jawLateralGain: 0.55,
  mouthFormBias: 0.12,
  mouthFormSmileGain: 1.25,
  mouthFormFrownGain: 1.05,
  mouthFormPuckerPenalty: 0.5,
  stretchDeadzone: 0.03,
  stretchGain: 0.38,
  dimpleDeadzone: 0.04,
  dimpleGain: 0.24,
  cheekPuffGain: 1.4,
  cheekSmileGain: 0.45,
  cheekPuffBlushGain: 0.35,
  cheekSquintBlushGain: 0.28,
  cheekMax: 0.85,
  eyeSmileMouthGain: 0.45,
  eyeSmileEyeSquintGain: 0.4,
  eyeSmileCheekSquintGain: 0.22,
  eyeSmileScale: 0.85,
  eyeSmileMax: 0.65,
};

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function readShape(bs: Readonly<Record<string, number>>, key: string): number {
  const v = bs[key];
  return typeof v === 'number' && Number.isFinite(v) ? clamp(v, 0, 1) : 0;
}

function applyDeadzone(value: number, floor: number): number {
  if (value <= floor) return 0;
  return clamp((value - floor) / (1 - floor), 0, 1);
}

function normalizeZero(v: number): number {
  return v === 0 ? 0 : v;
}

/**
 * Shared ARKit mouth, jaw, cheek, and eye-smile blendshape mapper for both
 * MediaPipe (`webcam`) and VTube Studio iOS (`iphone`) face trackers.
 *
 * Aligns `mouthClose` closed-smile suppression and bilateral `cheekSquintLeft`/`cheekSquintRight`
 * across both sources while wiring `jawLeft`/`jawRight`, `mouthStretchLeft`/`mouthStretchRight`,
 * and `mouthDimpleLeft`/`mouthDimpleRight` into existing Live2D mouth/cheek parameters.
 */
export function computeArkitMouthCheekParams(input: ArkitMouthCheekInput): ArkitMouthCheekOutput {
  const cfg = input.profile === 'iphone' ? IPHONE_PROFILE : WEBCAM_PROFILE;
  const bs = input.blendShapes;
  const mouthSens = Number.isFinite(input.mouthSensitivity) ? Math.max(0, input.mouthSensitivity) : 1;
  const calJaw = Number.isFinite(input.calibratedJawOpen) ? clamp(input.calibratedJawOpen, 0, 1) : 0;
  const screenRightSign = input.mirror ? 1 : -1;

  // Mouth open with closed-smile lip-seal suppression & deadzone
  const rawJaw = readShape(bs, 'jawOpen');
  const mouthClose = readShape(bs, 'mouthClose');
  const effectiveJaw = Math.max(0, rawJaw - calJaw * cfg.jawCalWeight - mouthClose * cfg.mouthCloseWeight);
  const mouthOpenY =
    effectiveJaw <= cfg.jawDeadzone
      ? 0
      : clamp((effectiveJaw - cfg.jawDeadzone) * cfg.jawGain * mouthSens, 0, 1);

  // Smile, frown, pucker, funnel, stretch & dimple
  const smileL = readShape(bs, 'mouthSmileLeft');
  const smileR = readShape(bs, 'mouthSmileRight');
  const smileAvg = (smileL + smileR) * 0.5;
  const frownAvg = (readShape(bs, 'mouthFrownLeft') + readShape(bs, 'mouthFrownRight')) * 0.5;
  const pucker = clamp(readShape(bs, 'mouthPucker') * cfg.puckerGain * mouthSens, 0, 1);
  const funnel = clamp(readShape(bs, 'mouthFunnel') * cfg.funnelGain * mouthSens, 0, 1);

  const stretchAvg =
    (applyDeadzone(readShape(bs, 'mouthStretchLeft'), cfg.stretchDeadzone) +
      applyDeadzone(readShape(bs, 'mouthStretchRight'), cfg.stretchDeadzone)) *
    0.5;
  const dimpleAvg =
    (applyDeadzone(readShape(bs, 'mouthDimpleLeft'), cfg.dimpleDeadzone) +
      applyDeadzone(readShape(bs, 'mouthDimpleRight'), cfg.dimpleDeadzone)) *
    0.5;
  // Prevent co-activated mouthStretch/mouthDimple from weakening a frown or tight pout.
  const formPositiveGate = 1 - clamp(frownAvg * 1.4 + pucker * 0.6, 0, 1);

  const mouthForm = normalizeZero(
    clamp(
      cfg.mouthFormBias +
        smileAvg * cfg.mouthFormSmileGain +
        (stretchAvg * cfg.stretchGain + dimpleAvg * cfg.dimpleGain) * formPositiveGate -
        frownAvg * cfg.mouthFormFrownGain -
        pucker * cfg.mouthFormPuckerPenalty,
      -1,
      1
    )
  );

  // Lateral mouth + lateral jaw shift (respecting MediaPipe anatomical vs VTS iOS image-side L/R)
  const mouthL = readShape(bs, 'mouthLeft');
  const mouthR = readShape(bs, 'mouthRight');
  const jawL = applyDeadzone(readShape(bs, 'jawLeft'), cfg.jawLateralDeadzone);
  const jawR = applyDeadzone(readShape(bs, 'jawRight'), cfg.jawLateralDeadzone);
  const mouthDelta = cfg.swappedSides ? mouthL - mouthR : mouthR - mouthL;
  const jawDelta = cfg.swappedSides ? jawL - jawR : jawR - jawL;
  const mouthX = normalizeZero(
    clamp((mouthDelta * cfg.mouthLateralGain + jawDelta * cfg.jawLateralGain) * screenRightSign, -1, 1)
  );

  // Bilateral cheek squint & puff -> ParamCheek + per-side eye smile
  const cheekSquintL = readShape(bs, 'cheekSquintLeft');
  const cheekSquintR = readShape(bs, 'cheekSquintRight');
  const cheekSquintAvg = (cheekSquintL + cheekSquintR) * 0.5;
  const cheekPuff = clamp(readShape(bs, 'cheekPuff') * cfg.cheekPuffGain, 0, 1);
  const cheek = clamp(
    0.2 +
      smileAvg * cfg.cheekSmileGain +
      cheekPuff * cfg.cheekPuffBlushGain +
      cheekSquintAvg * cfg.cheekSquintBlushGain,
    0,
    cfg.cheekMax
  );

  const eyeSquintL = readShape(bs, 'eyeSquintLeft');
  const eyeSquintR = readShape(bs, 'eyeSquintRight');
  const smileScoreL = clamp(
    (smileL * cfg.eyeSmileMouthGain +
      eyeSquintL * cfg.eyeSmileEyeSquintGain +
      cheekSquintL * cfg.eyeSmileCheekSquintGain) *
      cfg.eyeSmileScale,
    0,
    cfg.eyeSmileMax
  );
  const smileScoreR = clamp(
    (smileR * cfg.eyeSmileMouthGain +
      eyeSquintR * cfg.eyeSmileEyeSquintGain +
      cheekSquintR * cfg.eyeSmileCheekSquintGain) *
      cfg.eyeSmileScale,
    0,
    cfg.eyeSmileMax
  );

  // Studio rigs place _L on screen-right and _R on screen-left:
  // - Anatomical sources (MediaPipe): mirror=true swaps R -> EyeL and L -> EyeR.
  // - Swapped image-side sources (VTS iOS): mirror=true maps L -> EyeL and R -> EyeR directly.
  const mapLToEyeL = cfg.swappedSides ? input.mirror : !input.mirror;
  const eyeLSmile = mapLToEyeL ? smileScoreL : smileScoreR;
  const eyeRSmile = mapLToEyeL ? smileScoreR : smileScoreL;

  return {
    mouthOpenY,
    mouthForm,
    mouthFunnel: funnel,
    mouthPucker: pucker,
    mouthX,
    cheekPuff,
    cheek,
    eyeLSmile,
    eyeRSmile,
  };
}
