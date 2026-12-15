/**
 * Data-driven 9-axis head deformation helpers (zero Cubism SDK, zero-GC hot path).
 *
 * Pure functions over 3x3 (ParamAngleX x ParamAngleY) 4x4 Cubic Bezier control-point delta grids,
 * angle-driven opacity ramps, and yaw-driven dynamic draw-order shifts. Kept WebGL-free so unit
 * tests exercise the exact math used by Live2DWebGLRenderer.
 */

export interface Head9AxisRect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export const HEAD_9_AXIS_POSE_KEYS = [
  'center',
  'left',
  'right',
  'up',
  'down',
  'upLeft',
  'upRight',
  'downLeft',
  'downRight',
] as const;

export type Head9AxisPoseKey = (typeof HEAD_9_AXIS_POSE_KEYS)[number];

export const HEAD_9_AXIS_GROUP_IDS = ['hair', 'head', 'face', 'accessory'] as const;

export type Head9AxisGroupId = (typeof HEAD_9_AXIS_GROUP_IDS)[number];

/** Row-major 4x4 Cubic Bezier control-point deltas (16 entries each, canvas pixels). */
export interface Head9AxisGridPose {
  readonly dx: readonly number[];
  readonly dy: readonly number[];
}

/** Optional 3x3 keyform grids over AngleX in {-30, 0, +30} x AngleY in {-30, 0, +30}. */
export interface Head9AxisGridSet {
  readonly center?: Head9AxisGridPose;
  readonly left?: Head9AxisGridPose;
  readonly right?: Head9AxisGridPose;
  readonly up?: Head9AxisGridPose;
  readonly down?: Head9AxisGridPose;
  readonly upLeft?: Head9AxisGridPose;
  readonly upRight?: Head9AxisGridPose;
  readonly downLeft?: Head9AxisGridPose;
  readonly downRight?: Head9AxisGridPose;
}

export interface Head9AxisGroupDeform extends Head9AxisGridSet {
  /**
   * Optional shared canvas-pixel reference box for evaluating this group's 4x4 Bezier UV coordinates.
   * When omitted, the renderer infers the union box strictly from the head-attached parts that bind to this group.
   */
  readonly bounds?: Head9AxisRect;
  /** Optional part IDs in this group that should skip the shared group grid. */
  readonly exclude?: readonly string[];
}

export interface RigHead9AxisConfig {
  readonly version: 1;
  /** Optional multiplier in [0, 1] for procedural head depth parallax while 9-axis is active (default 1). */
  readonly parallaxScale: number;
  readonly groups: Partial<Record<Head9AxisGroupId, Head9AxisGroupDeform>>;
  readonly parts: Record<string, Head9AxisGridSet>;
}

export interface AngleOpacityAxisRule {
  /** Minimum opacity multiplier in [0, 1] outside the plateau (default 0). */
  readonly minOpacity: number;
  /** Maximum opacity multiplier in [0, 1] inside the plateau (default 1). */
  readonly maxOpacity: number;
  /** Smoothstep ramp-in angle range in degrees (optional; if omitted, starts at maxOpacity). */
  readonly fadeInStart?: number;
  readonly fadeInEnd?: number;
  /** Smoothstep ramp-out angle range in degrees (optional; if omitted, stays at maxOpacity). */
  readonly fadeOutStart?: number;
  readonly fadeOutEnd?: number;
}

export interface PartAngleOpacity {
  readonly x?: AngleOpacityAxisRule;
  readonly y?: AngleOpacityAxisRule;
}

export interface PartZShiftByAngleX {
  /** Draw-order zIndex offset applied when ParamAngleX <= -threshold (head turned left). */
  readonly neg: number;
  /** Draw-order zIndex offset applied when ParamAngleX >= +threshold (head turned right). */
  readonly pos: number;
  /** Yaw deadband threshold in degrees [0, 30] (default 12). */
  readonly threshold: number;
}

const ZERO_GRID_16 = new Float32Array(16);

function clamp(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min <= 0 && max >= 0 ? 0 : min;
  return v < min ? min : v > max ? max : v;
}

function sanitizeAngle(v: number): number {
  return Number.isFinite(v) ? v : 0;
}

function smoothstep01(edge0: number, edge1: number, x: number): number {
  const safeX = sanitizeAngle(x);
  const t = clamp((safeX - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Runtime activation check: 9-axis only runs when BOTH the Studio toggle is enabled (default true)
 * and the loaded rig actually declares 9-axis data. Legacy rigs strictly fall back to 3-axis.
 */
export function isHead9AxisActive(
  enabled: boolean | undefined,
  capabilities: { readonly head9Axis: boolean } | null | undefined
): boolean {
  return (enabled ?? true) && Boolean(capabilities?.head9Axis);
}

/** Computes the tight union rectangle across a set of bound part rectangles, or null if empty/degenerate. */
export function computeHead9AxisBounds(rects: readonly Head9AxisRect[]): Head9AxisRect | null {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (let i = 0; i < rects.length; i++) {
    const r = rects[i];
    if (r.x < minX) minX = r.x;
    if (r.y < minY) minY = r.y;
    if (r.x + r.w > maxX) maxX = r.x + r.w;
    if (r.y + r.h > maxY) maxY = r.y + r.h;
  }
  if (!Number.isFinite(minX) || maxX <= minX || maxY <= minY) return null;
  return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
}

/**
 * Bilinearly interpolates a 3x3 grid set at normalized head angles (axNorm, ayNorm in [-1, 1])
 * into preallocated 16-element output buffers (zero allocations).
 *
 * When a diagonal corner (e.g. `upRight`) is omitted, it synthesizes the corner as
 * `gx + gy - g0` (additive superposition), matching Live2D Cubism's "Synthesize Corners"
 * behavior with C0 continuity across quadrant axes.
 *
 * Returns true if any output control point is non-zero (> 1e-5 px).
 */
export function interpolateHead9AxisGridInto(
  gridSet: Head9AxisGridSet,
  axNorm: number,
  ayNorm: number,
  outDx: Float32Array,
  outDy: Float32Array
): boolean {
  const ax = clamp(axNorm, -1, 1);
  const ay = clamp(ayNorm, -1, 1);
  const tx = ax < 0 ? -ax : ax;
  const ty = ay < 0 ? -ay : ay;

  const g0 = gridSet.center;
  const gx = ax < 0 ? gridSet.left : gridSet.right;
  const gy = ay < 0 ? gridSet.down : gridSet.up;
  const gxy =
    ax < 0
      ? ay < 0
        ? gridSet.downLeft
        : gridSet.upLeft
      : ay < 0
        ? gridSet.downRight
        : gridSet.upRight;

  if (!g0 && !gx && !gy && !gxy) {
    outDx.fill(0);
    outDy.fill(0);
    return false;
  }

  const g0Dx = g0 ? g0.dx : ZERO_GRID_16;
  const g0Dy = g0 ? g0.dy : ZERO_GRID_16;
  const gxDx = gx ? gx.dx : ZERO_GRID_16;
  const gxDy = gx ? gx.dy : ZERO_GRID_16;
  const gyDx = gy ? gy.dx : ZERO_GRID_16;
  const gyDy = gy ? gy.dy : ZERO_GRID_16;

  let nonZero = false;

  if (gxy) {
    // Full bilinear interpolation on quadrant [0, 1] x [0, 1]
    const w00 = (1 - tx) * (1 - ty);
    const w10 = tx * (1 - ty);
    const w01 = (1 - tx) * ty;
    const w11 = tx * ty;
    const gxyDx = gxy.dx;
    const gxyDy = gxy.dy;

    for (let i = 0; i < 16; i++) {
      const dx = g0Dx[i] * w00 + gxDx[i] * w10 + gyDx[i] * w01 + gxyDx[i] * w11;
      const dy = g0Dy[i] * w00 + gxDy[i] * w10 + gyDy[i] * w01 + gxyDy[i] * w11;
      outDx[i] = dx;
      outDy[i] = dy;
      if (!nonZero && (Math.abs(dx) > 1e-5 || Math.abs(dy) > 1e-5)) {
        nonZero = true;
      }
    }
  } else {
    // Synthesized corner: gxy = gx + gy - g0 -> reduces identically to g0 + tx*(gx - g0) + ty*(gy - g0)
    const w0 = 1 - tx - ty;
    for (let i = 0; i < 16; i++) {
      const dx = g0Dx[i] * w0 + gxDx[i] * tx + gyDx[i] * ty;
      const dy = g0Dy[i] * w0 + gxDy[i] * tx + gyDy[i] * ty;
      outDx[i] = dx;
      outDy[i] = dy;
      if (!nonZero && (Math.abs(dx) > 1e-5 || Math.abs(dy) > 1e-5)) {
        nonZero = true;
      }
    }
  }

  return nonZero;
}

function evaluateAxisOpacity(rule: AngleOpacityAxisRule, angleDeg: number): number {
  let factor = 1;
  if (rule.fadeInStart !== undefined && rule.fadeInEnd !== undefined) {
    factor *= smoothstep01(rule.fadeInStart, rule.fadeInEnd, angleDeg);
  }
  if (rule.fadeOutStart !== undefined && rule.fadeOutEnd !== undefined) {
    factor *= 1 - smoothstep01(rule.fadeOutStart, rule.fadeOutEnd, angleDeg);
  }
  return clamp(rule.minOpacity + (rule.maxOpacity - rule.minOpacity) * factor, 0, 1);
}

/**
 * Evaluates a part's angle-driven opacity multiplier in [0, 1].
 * When `active9Axis` is false (toggle OFF), evaluates at neutral (0°, 0°) so profile-only
 * shading overlays stay cleanly hidden instead of popping onto the neutral face at 100% alpha.
 */
export function evaluateAngleOpacity(
  rule: PartAngleOpacity,
  angleXDeg: number,
  angleYDeg: number,
  active9Axis = true
): number {
  const safeX = active9Axis ? sanitizeAngle(angleXDeg) : 0;
  const safeY = active9Axis ? sanitizeAngle(angleYDeg) : 0;
  let mult = 1;
  if (rule.x) {
    mult *= evaluateAxisOpacity(rule.x, safeX);
  }
  if (rule.y) {
    mult *= evaluateAxisOpacity(rule.y, safeY);
  }
  return clamp(mult, 0, 1);
}

/** Computes a part's effective draw-order zIndex for the given yaw angle (in degrees). */
export function computeEffectivePartZIndex(
  baseZIndex: number,
  zShift: PartZShiftByAngleX | undefined,
  angleXDeg: number,
  active9Axis: boolean
): number {
  if (!active9Axis || !zShift) return baseZIndex;
  const safeX = sanitizeAngle(angleXDeg);
  if (zShift.threshold <= 0) {
    if (safeX < 0) return baseZIndex + zShift.neg;
    if (safeX > 0) return baseZIndex + zShift.pos;
    return baseZIndex;
  }
  if (safeX <= -zShift.threshold) return baseZIndex + zShift.neg;
  if (safeX >= zShift.threshold) return baseZIndex + zShift.pos;
  return baseZIndex;
}

/**
 * Builds the live draw order into `outOrder` using zero-allocation stable insertion sort.
 * Ties always break deterministically by `baseOrderIndex` (original load order).
 */
export function sortDrawOrderInPlace<T>(
  baseParts: readonly T[],
  outOrder: T[],
  scratchZ: Float64Array,
  getBaseZ: (part: T) => number,
  getZShift: (part: T) => PartZShiftByAngleX | undefined,
  getBaseOrder: (part: T) => number,
  angleXDeg: number,
  active9Axis: boolean
): void {
  const n = baseParts.length;
  outOrder.length = n;

  for (let i = 0; i < n; i++) {
    const part = baseParts[i];
    outOrder[i] = part;
    scratchZ[i] = computeEffectivePartZIndex(
      getBaseZ(part),
      getZShift(part),
      angleXDeg,
      active9Axis
    );
  }

  if (!active9Axis) return;

  // Stable insertion sort: O(N) when order is unchanged or only a few ear/hair layers swap.
  for (let i = 1; i < n; i++) {
    const curPart = outOrder[i];
    const curZ = scratchZ[i];
    const curOrder = getBaseOrder(curPart);
    let j = i - 1;
    while (j >= 0) {
      const prevZ = scratchZ[j];
      if (prevZ < curZ) break;
      if (prevZ === curZ && getBaseOrder(outOrder[j]) < curOrder) break;
      outOrder[j + 1] = outOrder[j];
      scratchZ[j + 1] = prevZ;
      j--;
    }
    outOrder[j + 1] = curPart;
    scratchZ[j + 1] = curZ;
  }
}
