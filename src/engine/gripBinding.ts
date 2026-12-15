/**
 * Grip binding: keep a point of one part (e.g. a hand holding up a skirt) locked onto the live,
 * deformed position of the same canvas point on another part.
 *
 * Pure helpers over the renderer's regular (optionally refined) vertex grids so they can be unit
 * tested without WebGL. Positions are interleaved [x0, y0, x1, y1, ...] in canvas pixels, laid out
 * row-major with (cols + 1) * (rows + 1) vertices.
 */

export interface GripGridMesh {
  readonly positions: Float32Array;
  readonly cols: number;
  readonly rows: number;
  /** Normalized [0, 1] column breaks when the grid was locally refined; null for a uniform grid. */
  readonly uBreaks: readonly number[] | null;
  readonly vBreaks: readonly number[] | null;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

/** Places the shoulder axis and grip point on grid vertices so interpolation neither weakens the grip offset nor drags the shoulder axis. */
export function gripAxisBreaks(
  breaks: readonly number[] | null,
  count: number,
  start: number,
  length: number,
  pivot: number,
  grip: number
): number[] {
  const points = new Set(breaks ?? Array.from({ length: count + 1 }, (_, i) => i / count));
  points.add(clamp01((pivot - start) / length));
  points.add(clamp01((grip - start) / length));
  return [...points].sort((a, b) => a - b);
}

/** Cell index and in-cell fraction for a normalized coordinate. */
function locate(t: number, n: number, breaks: readonly number[] | null, out: Float64Array, slot: number): void {
  if (!breaks) {
    const s = t * n;
    const i = Math.min(n - 1, Math.max(0, Math.floor(s)));
    out[slot] = i;
    out[slot + 1] = s - i;
    return;
  }
  let i = 0;
  while (i < n - 1 && breaks[i + 1] < t) i++;
  const span = breaks[i + 1] - breaks[i];
  out[slot] = i;
  out[slot + 1] = span > 1e-9 ? clamp01((t - breaks[i]) / span) : 0;
}

const cell = new Float64Array(4);

/**
 * Writes the deformed position of rest-pose canvas point (px, py) into out[0], out[1]
 * using the same two triangles as the WebGL index buffer (top right to bottom left).
 */
export function sampleGridInto(mesh: GripGridMesh, px: number, py: number, out: Float32Array): void {
  const u = clamp01((px - mesh.x) / Math.max(1e-6, mesh.w));
  const v = clamp01((py - mesh.y) / Math.max(1e-6, mesh.h));
  locate(u, mesh.cols, mesh.uBreaks, cell, 0);
  locate(v, mesh.rows, mesh.vBreaks, cell, 2);
  const c = cell[0];
  const fu = cell[1];
  const r = cell[2];
  const fv = cell[3];
  const stride = mesh.cols + 1;
  const p = mesh.positions;
  const i00 = (r * stride + c) * 2;
  const i10 = i00 + 2;
  const i01 = i00 + stride * 2;
  const i11 = i01 + 2;
  const w11 = Math.max(0, fu + fv - 1);
  const w00 = Math.max(0, 1 - fu - fv);
  const w10 = fu - w11;
  const w01 = fv - w11;
  out[0] = p[i00] * w00 + p[i10] * w10 + p[i01] * w01 + p[i11] * w11;
  out[1] = p[i00 + 1] * w00 + p[i10 + 1] * w10 + p[i01 + 1] * w01 + p[i11 + 1] * w11;
}

/**
 * Smooth 0..1 weight of a rest-pose point along the root -> grip axis: 0 at (and behind) the root
 * pivot, 1 at (and beyond) the grip point, so the shoulder stays put while the hand follows.
 */
export function gripWeight(px: number, py: number, rootX: number, rootY: number, gripX: number, gripY: number): number {
  const ax = gripX - rootX;
  const ay = gripY - rootY;
  const len2 = ax * ax + ay * ay;
  if (len2 < 1e-6) return 1;
  const t = clamp01(((px - rootX) * ax + (py - rootY) * ay) / len2);
  return t * t * (3 - 2 * t);
}

/** Adds (dx, dy) to every deformed vertex, weighted by its rest-pose position along root -> grip. */
export function applyGripOffsetInPlace(
  deformed: Float32Array,
  base: Float32Array,
  rootX: number,
  rootY: number,
  gripX: number,
  gripY: number,
  dx: number,
  dy: number
): void {
  if (Math.abs(dx) < 1e-4 && Math.abs(dy) < 1e-4) return;
  for (let i = 0; i < base.length; i += 2) {
    const w = gripWeight(base[i], base[i + 1], rootX, rootY, gripX, gripY);
    if (w <= 0) continue;
    deformed[i] += dx * w;
    deformed[i + 1] += dy * w;
  }
}
