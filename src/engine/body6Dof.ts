/**
 * Pure 2.5D 6DoF body translation and perspective lean projection in rig canvas space.
 *
 * All connected anatomy passes through the same C1-smooth spatial field F(x, y), so shared
 * vertices across face/neck/collar/chest/arm/skirt/clip-mask seams always map to identical
 * coordinates (0.00px crack) while upper body & head scale/lean more strongly than the waist.
 */

export interface Body6DofFrame {
  active: boolean;
  posX: number;
  posY: number;
  posZ: number;
  canvasW: number;
  canvasH: number;
  pivotX: number;
  pivotY: number;
  focusY: number;
  upperSpan: number;
}

function clampUnit(v: number): number {
  if (!Number.isFinite(v)) return 0;
  if (v > 1) return 1;
  if (v < -1) return -1;
  return v === 0 ? 0 : v;
}

export function createBody6DofFrame(): Body6DofFrame {
  return {
    active: false,
    posX: 0,
    posY: 0,
    posZ: 0,
    canvasW: 1,
    canvasH: 1,
    pivotX: 0.5,
    pivotY: 0.88,
    focusY: 0.4,
    upperSpan: 1,
  };
}

export function prepareBody6DofFrame(
  out: Body6DofFrame,
  posX: number,
  posY: number,
  posZ: number,
  canvasW: number,
  canvasH: number,
  bodyPivotX: number,
  bodyPivotY: number,
  neckBaseY: number,
  upperSpan: number
): void {
  const px = clampUnit(posX);
  const py = clampUnit(posY);
  const pz = clampUnit(posZ);
  out.posX = px;
  out.posY = py;
  out.posZ = pz;
  out.active = Math.abs(px) > 1e-5 || Math.abs(py) > 1e-5 || Math.abs(pz) > 1e-5;
  const safeW = Number.isFinite(canvasW) && canvasW > 1 ? canvasW : 1;
  const safeH = Number.isFinite(canvasH) && canvasH > 1 ? canvasH : 1;
  const safeUpper = Number.isFinite(upperSpan) && upperSpan > 1 ? upperSpan : 1;
  out.canvasW = safeW;
  out.canvasH = safeH;
  out.pivotX = Number.isFinite(bodyPivotX) ? bodyPivotX : safeW * 0.5;
  out.pivotY = Number.isFinite(bodyPivotY) ? bodyPivotY : safeH * 0.88;
  out.upperSpan = safeUpper;
  // Perspective center sits near upper chest/collarbone so forward lean enlarges the head
  // without pushing the crown/ears off the top edge of the canvas.
  const safeNeckY = Number.isFinite(neckBaseY) ? neckBaseY : out.pivotY - safeUpper * 0.85;
  out.focusY = safeNeckY + safeUpper * 0.12;
}

/**
 * Projects a deformed rig-canvas point (x, y) through the 6DoF 2.5D lean/translation field.
 * Writes `[x', y']` into `out` and returns the local isotropic scale factor (for shader uniforms).
 */
export function projectBody6DofPoint(
  frame: Readonly<Body6DofFrame>,
  x: number,
  y: number,
  out: Float32Array | number[],
  weight = 1
): number {
  const w = Number.isFinite(weight) ? (weight <= 0 ? 0 : weight >= 1 ? 1 : weight) : 0;
  if (!frame.active || w === 0) {
    out[0] = x;
    out[1] = y;
    return 1;
  }

  const px = frame.posX * w;
  const py = frame.posY * w;
  const pz = frame.posZ * w;

  const tRaw = (frame.pivotY - y) / (frame.upperSpan * 1.15);
  const t = tRaw <= 0 ? 0 : tRaw >= 1 ? 1 : tRaw;
  const s = t * t * (3 - 2 * t);

  // Height-graded 2.5D perspective: head/shoulders loom more than waist on forward lean (+Z)
  // and recede more on lean back (-Z), keeping partial derivative dy'/dy strictly positive.
  const scaleX = 1 + pz * (0.055 + 0.085 * s);
  const scaleY = 1 + pz * (0.055 + 0.075 * s);

  const dx = px * frame.canvasW * (0.032 + 0.058 * s);
  // Bound vertical travel to upperSpan so even tiny-span / chibi rigs never fold over vertically.
  const vertRef = Math.min(frame.canvasH, frame.upperSpan * 2.2);
  // Asymmetric vertical budget preserves top headroom when rising (+Y) while allowing deeper crouch (-Y).
  const dyPos = (py >= 0 ? -py * 0.042 : -py * 0.068) * vertRef * (0.45 + 0.55 * s);
  // Subtle forward-lean bow keeps tall crowns/ears inside frame and enhances closer-to-lens posture.
  const dyLean = pz * 0.022 * vertRef * s;

  out[0] = frame.pivotX + (x - frame.pivotX) * scaleX + dx;
  out[1] = frame.focusY + (y - frame.focusY) * scaleY + dyPos + dyLean;
  return (scaleX + scaleY) * 0.5;
}
