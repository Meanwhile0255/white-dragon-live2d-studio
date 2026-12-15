/**
 * Automated Live2D Rig Extraction Script for White Dragon Girl (白龙娘)
 * Pure Node.js + pngjs pipeline:
 *   1. Loads all raw chroma-green (#00FF00) sheets from raw_nb3/
 *   2. Applies anti-aliased chroma-keying, green despill & edge decontamination (rigkit)
 *   3. Scrubs any isolated bottom-right watermark clusters
 *   4. Verifies & auto-corrects scale/offset registration against 00_master_front.png
 *   5. Segments eyes (amethyst/lilac-purple iris heuristics — never hardcoded blue),
 *      eyebrows, closed eyes, 6-layer AIUEO mouth kit, horns, ahoge, wings, dragon tail,
 *      arms, waist tassels, and clothing into 49 pixel-aligned RGBA PNG parts + schema:2 rig.json
 */

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { PNG } from 'pngjs';
import {
  alphaBounds,
  assertSourcesExist,
  chromaKeyGreen,
  clamp,
  createAtomicPackWriter,
  createEmpty,
  loadRequiredPng,
  smoothstep,
} from './rigkit/index.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const RAW_DIR = path.join(PROJECT_ROOT, 'raw_nb3');
const TARGET_DIR = path.join(PROJECT_ROOT, 'public', 'characters', 'white-dragon');
const QA_DIR = path.join(PROJECT_ROOT, 'qa_output');

const W = 864;
const H = 1152;
const PACK_ID = 'white-dragon';

const REQUIRED_SHEETS = [
  '00_master_front.png',
  '01_back_hair.png',
  '02_coat_tails_back.png',
  '03_arms_sleeves.png',
  '04_body_inner.png',
  '05_face_earless.png',
  '06_jacket_torso.png',
  '07_skirt_or_bottom.png',
  '08_waist_accessories.png',
  '09_ears_and_ahoge.png',
  '10_hair_sides.png',
  '11_hair_bangs.png',
  '12_top_hat.png',
  '12_eyes_and_mouth.png',
  '12_mouth_closed_eyes.png',
];

// ---------------------------------------------------------------------------
// Image Helpers (pure JS + pngjs)
// ---------------------------------------------------------------------------

/** Area-averaging (box/bilinear) premultiplied RGBA resize to target (tw, th). */
function resizeRgba(src, tw, th) {
  if (src.width === tw && src.height === th) {
    const copy = new PNG({ width: tw, height: th });
    src.data.copy(copy.data);
    return copy;
  }
  const out = createEmpty(tw, th);
  const sw = src.width;
  const sh = src.height;
  const scaleX = sw / tw;
  const scaleY = sh / th;

  for (let y = 0; y < th; y++) {
    const sy0 = y * scaleY;
    const sy1 = (y + 1) * scaleY;
    const iy0 = Math.max(0, Math.floor(sy0));
    const iy1 = Math.min(sh - 1, Math.ceil(sy1) - 1);
    for (let x = 0; x < tw; x++) {
      const sx0 = x * scaleX;
      const sx1 = (x + 1) * scaleX;
      const ix0 = Math.max(0, Math.floor(sx0));
      const ix1 = Math.min(sw - 1, Math.ceil(sx1) - 1);

      let pr = 0, pg = 0, pb = 0, pa = 0, wSum = 0;
      for (let sy = iy0; sy <= iy1; sy++) {
        const wy = Math.min(sy + 1, sy1) - Math.max(sy, sy0);
        if (wy <= 0) continue;
        for (let sx = ix0; sx <= ix1; sx++) {
          const wx = Math.min(sx + 1, sx1) - Math.max(sx, sx0);
          if (wx <= 0) continue;
          const wt = wx * wy;
          const si = (sy * sw + sx) * 4;
          const a = src.data[si + 3] / 255;
          pr += src.data[si] * a * wt;
          pg += src.data[si + 1] * a * wt;
          pb += src.data[si + 2] * a * wt;
          pa += a * wt;
          wSum += wt;
        }
      }
      if (wSum > 0 && pa > 1e-5) {
        const di = (y * tw + x) * 4;
        out.data[di] = clamp(Math.round(pr / pa), 0, 255);
        out.data[di + 1] = clamp(Math.round(pg / pa), 0, 255);
        out.data[di + 2] = clamp(Math.round(pb / pa), 0, 255);
        out.data[di + 3] = clamp(Math.round((pa / wSum) * 255), 0, 255);
      }
    }
  }
  return out;
}

/** Extra gentle green-despill pass specifically for pale white/lavender anime edges. */
function cleanWhiteDespill(png) {
  const { width, height, data } = png;
  for (let i = 0; i < width * height * 4; i += 4) {
    const a = data[i + 3];
    if (a === 0) continue;
    const r = data[i];
    const g = data[i + 1];
    const b = data[i + 2];
    const maxRB = r > b ? r : b;
    if (g > maxRB + 3) {
      // Character has zero green anywhere — safely clamp residual green fringe
      data[i + 1] = Math.round(maxRB + (g - maxRB) * 0.15);
    }
    if (a < 10) {
      data[i + 3] = 0;
    }
  }
  return png;
}

/** Remove any isolated small watermark blobs in the bottom-right corner (e.g. AI sparkle mark). */
function scrubBottomRightWatermark(png) {
  const { width, height, data } = png;
  const rx0 = Math.floor(width * 0.87);
  const ry0 = Math.floor(height * 0.87);
  const visited = new Uint8Array(width * height);
  let removed = 0;

  for (let y = ry0; y < height; y++) {
    for (let x = rx0; x < width; x++) {
      const idx = y * width + x;
      if (visited[idx] || data[idx * 4 + 3] < 12) continue;
      // BFS connected component
      const q = [idx];
      visited[idx] = 1;
      let touchesOutsideCorner = false;
      let head = 0;
      while (head < q.length) {
        const cur = q[head++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        if (cx < rx0 - 4 || cy < ry0 - 4) {
          touchesOutsideCorner = true;
        }
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (!visited[nIdx] && data[nIdx * 4 + 3] >= 12) {
              visited[nIdx] = 1;
              q.push(nIdx);
            }
          }
        }
      }
      // Erase only if completely isolated inside bottom-right corner & small (< 4500 px)
      if (!touchesOutsideCorner && q.length < 4500) {
        for (const p of q) {
          data[p * 4] = 0;
          data[p * 4 + 1] = 0;
          data[p * 4 + 2] = 0;
          data[p * 4 + 3] = 0;
        }
        removed += q.length;
      }
    }
  }
  return removed;
}

/**
 * Verify overlap against master foreground and auto-correct small translation drift if overlap < 92%.
 * (Returns { png, dx, dy, overlap }).
 */
function autoAlignToMaster(png, masterPng, label, allowShift = true) {
  const overlapAt = (dx, dy) => {
    let fg = 0, hit = 0;
    for (let y = 0; y < H; y += 2) {
      const my = y + dy;
      if (my < 0 || my >= H) continue;
      for (let x = 0; x < W; x += 2) {
        const mx = x + dx;
        if (mx < 0 || mx >= W) continue;
        if (png.data[(y * W + x) * 4 + 3] > 32) {
          fg++;
          if (masterPng.data[(my * W + mx) * 4 + 3] > 32) hit++;
        }
      }
    }
    return fg > 0 ? hit / fg : 1;
  };

  const baseOv = overlapAt(0, 0);
  if (!allowShift || baseOv >= 0.94) {
    return { png, dx: 0, dy: 0, overlap: baseOv };
  }
  let bestDx = 0, bestDy = 0, bestOv = baseOv;
  for (let dy = -12; dy <= 12; dy += 2) {
    for (let dx = -12; dx <= 12; dx += 2) {
      const ov = overlapAt(dx, dy);
      if (ov > bestOv + 0.005) {
        bestOv = ov;
        bestDx = dx;
        bestDy = dy;
      }
    }
  }
  if (bestDx === 0 && bestDy === 0) return { png, dx: 0, dy: 0, overlap: baseOv };
  const shifted = createEmpty(W, H);
  for (let y = 0; y < H; y++) {
    const ty = y + bestDy;
    if (ty < 0 || ty >= H) continue;
    for (let x = 0; x < W; x++) {
      const tx = x + bestDx;
      if (tx < 0 || tx >= W) continue;
      const si = (y * W + x) * 4;
      const di = (ty * W + tx) * 4;
      shifted.data[di] = png.data[si];
      shifted.data[di + 1] = png.data[si + 1];
      shifted.data[di + 2] = png.data[si + 2];
      shifted.data[di + 3] = png.data[si + 3];
    }
  }
  console.log(`  [align] ${label}: shifted (${bestDx}, ${bestDy}) overlap ${(baseOv * 100).toFixed(1)}% -> ${(bestOv * 100).toFixed(1)}%`);
  return { png: shifted, dx: bestDx, dy: bestDy, overlap: bestOv };
}

/** Load, chroma-key, despill, scrub watermark, and resize a raw_nb3 sheet to canonical W×H. */
function loadKeyedCanonical(filename, masterRgba = null, { keepNativeRes = false } = {}) {
  const raw = loadRequiredPng(RAW_DIR, filename);
  const keyed = cleanWhiteDespill(chromaKeyGreen(raw));
  const wmPx = scrubBottomRightWatermark(keyed);
  if (wmPx > 0) {
    console.log(`  [watermark] ${filename}: scrubbed ${wmPx}px in bottom-right corner`);
  }
  if (keepNativeRes) {
    return keyed;
  }
  const resized = resizeRgba(keyed, W, H);
  if (masterRgba) {
    return autoAlignToMaster(resized, masterRgba, filename).png;
  }
  return resized;
}

/** Extract pixels passing predicate(x, y, r, g, b, a) into a new PNG. */
function filterPixels(src, pred) {
  const out = createEmpty(src.width, src.height);
  const { width, height, data } = src;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const i = (y * width + x) * 4;
      const a = data[i + 3];
      if (a === 0) continue;
      if (pred(x, y, data[i], data[i + 1], data[i + 2], a)) {
        out.data[i] = data[i];
        out.data[i + 1] = data[i + 1];
        out.data[i + 2] = data[i + 2];
        out.data[i + 3] = a;
      }
    }
  }
  return out;
}

/** Find 8-connected components above alphaThreshold; returns sorted array (largest first). */
function connectedComponents(png, alphaThreshold = 16, minArea = 15) {
  const { width, height, data } = png;
  const visited = new Uint8Array(width * height);
  const comps = [];
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      if (visited[idx] || data[idx * 4 + 3] < alphaThreshold) continue;
      const pixels = [idx];
      visited[idx] = 1;
      let head = 0;
      let minX = x, maxX = x, minY = y, maxY = y;
      let sumX = 0, sumY = 0;
      while (head < pixels.length) {
        const cur = pixels[head++];
        const cx = cur % width;
        const cy = (cur - cx) / width;
        sumX += cx;
        sumY += cy;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cy < minY) minY = cy;
        if (cy > maxY) maxY = cy;
        for (let dy = -1; dy <= 1; dy++) {
          const ny = cy + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const nx = cx + dx;
            if (nx < 0 || nx >= width) continue;
            const nIdx = ny * width + nx;
            if (!visited[nIdx] && data[nIdx * 4 + 3] >= alphaThreshold) {
              visited[nIdx] = 1;
              pixels.push(nIdx);
            }
          }
        }
      }
      if (pixels.length >= minArea) {
        comps.push({
          area: pixels.length,
          minX, maxX, minY, maxY,
          cx: sumX / pixels.length,
          cy: sumY / pixels.length,
          pixels,
        });
      }
    }
  }
  comps.sort((a, b) => b.area - a.area);
  return comps;
}

/** Build a PNG containing pixels from selected connected components (+ 2px halo to preserve anti-aliased fringes). */
function pngFromComponents(src, selectedComps, haloRadius = 2) {
  const { width, height, data } = src;
  const mask = new Uint8Array(width * height);
  for (const c of selectedComps) {
    for (const p of c.pixels) mask[p] = 1;
  }
  const out = createEmpty(width, height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const idx = y * width + x;
      const a = data[idx * 4 + 3];
      if (a === 0) continue;
      let keep = mask[idx] === 1;
      if (!keep && haloRadius > 0) {
        outer: for (let dy = -haloRadius; dy <= haloRadius; dy++) {
          const ny = y + dy;
          if (ny < 0 || ny >= height) continue;
          for (let dx = -haloRadius; dx <= haloRadius; dx++) {
            const nx = x + dx;
            if (nx < 0 || nx >= width) continue;
            if (mask[ny * width + nx]) { keep = true; break outer; }
          }
        }
      }
      if (keep) {
        const i = idx * 4;
        out.data[i] = data[i];
        out.data[i + 1] = data[i + 1];
        out.data[i + 2] = data[i + 2];
        out.data[i + 3] = a;
      }
    }
  }
  return out;
}

/** Alpha-composite `src` onto `dst` in-place. */
function compositeOver(dst, src, opacity = 1) {
  const len = dst.width * dst.height * 4;
  for (let i = 0; i < len; i += 4) {
    const sa = (src.data[i + 3] / 255) * opacity;
    if (sa <= 0.001) continue;
    const da = dst.data[i + 3] / 255;
    const oa = sa + da * (1 - sa);
    dst.data[i] = clamp(Math.round((src.data[i] * sa + dst.data[i] * da * (1 - sa)) / oa), 0, 255);
    dst.data[i + 1] = clamp(Math.round((src.data[i + 1] * sa + dst.data[i + 1] * da * (1 - sa)) / oa), 0, 255);
    dst.data[i + 2] = clamp(Math.round((src.data[i + 2] * sa + dst.data[i + 2] * da * (1 - sa)) / oa), 0, 255);
    dst.data[i + 3] = clamp(Math.round(oa * 255), 0, 255);
  }
}

// ---------------------------------------------------------------------------
// High-Resolution (2K) Facial Micro-Layer Segmentation
// ---------------------------------------------------------------------------

/**
 * Segment one eye (side: 'R' = viewer left, 'L' = viewer right) at native 2K resolution!
 * Uses amethyst/lilac-purple iris detection (never hardcoded blue), clamps sclera below
 * the upper lash arch with 3-tap median smoothing, and inpaints iris pixels behind
 * extracted specular highlights so Eye Jelly bounce leaves zero holes.
 */
function segmentEye2K(eyes2K, side) {
  const W2 = eyes2K.width;
  const H2 = eyes2K.height;
  const sx = W2 / W;
  const sy = H2 / H;

  // Eye search boxes in canonical 864x1152 space:
  // R (viewer left): x in [250..405], y in [415..512]
  // L (viewer right): x in [435..595], y in [390..490]
  const bx0 = Math.floor((side === 'R' ? 255 : 438) * sx);
  const bx1 = Math.ceil((side === 'R' ? 400 : 585) * sx);
  const by0 = Math.floor((side === 'R' ? 418 : 395) * sy);
  const by1 = Math.ceil((side === 'R' ? 508 : 486) * sy);

  const bw = bx1 - bx0 + 1;
  const bh = by1 - by0 + 1;

  // Isolate the single eye + its double eyelid crease from the 2K sheet
  const eyeCrop = createEmpty(W2, H2);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = (y * W2 + x) * 4;
      if (eyes2K.data[i + 3] > 6) {
        eyeCrop.data[i] = eyes2K.data[i];
        eyeCrop.data[i + 1] = eyes2K.data[i + 1];
        eyeCrop.data[i + 2] = eyes2K.data[i + 2];
        eyeCrop.data[i + 3] = eyes2K.data[i + 3];
      }
    }
  }

  // Separate crease (small thin arc above the main eye connected component)
  const comps = connectedComponents(eyeCrop, 14, 15);
  const mainEyeComp = comps[0];
  const creaseComps = comps.slice(1).filter((c) => c.cy < mainEyeComp.minY + (mainEyeComp.maxY - mainEyeComp.minY) * 0.25);

  const creasePng = pngFromComponents(eyeCrop, creaseComps, 2);
  const mainPng = pngFromComponents(eyeCrop, [mainEyeComp], 1);

  const mMinX = mainEyeComp.minX;
  const mMaxX = mainEyeComp.maxX;
  const mMinY = mainEyeComp.minY;
  const mMaxY = mainEyeComp.maxY;
  const mW = mMaxX - mMinX + 1;
  const mH = mMaxY - mMinY + 1;

  // Classify every opaque pixel of mainEye into:
  //   1 = dark lash (upper or lower)
  //   2 = strong amethyst/lilac purple iris (never catches pale sclera!)
  //   3 = white/bright/pale-lavender (sclera, lash sheen, or specular highlight)
  const cls = new Uint8Array(bw * bh);
  const lumArr = new Float32Array(bw * bh);
  const purpArr = new Float32Array(bw * bh);
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      const i = (y * W2 + x) * 4;
      const a = mainPng.data[i + 3];
      if (a < 18) continue;
      const r = mainPng.data[i];
      const g = mainPng.data[i + 1];
      const b = mainPng.data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const li = (y - by0) * bw + (x - bx0);
      lumArr[li] = lum;

      const purpleTint = b - g;
      const chromaPurp = (b - g) + Math.max(0, r - g) * 0.6;
      purpArr[li] = chromaPurp;

      const isDarkLash = (lum < 122 && purpleTint < 24) || (lum < 92 && (r - b) > -14);
      // Rich amethyst/violet iris (excludes soft pale-lavender sclera shading where lum > 205 & b-g < 36)
      const isStrongIris = !isDarkLash && (
        (purpleTint >= 36 && chromaPurp >= 50) ||
        (purpleTint >= 24 && lum < 200)
      );

      if (isDarkLash) {
        cls[li] = 1;
      } else if (isStrongIris) {
        cls[li] = 2;
      } else {
        cls[li] = 3;
      }
    }
  }

  // Find true iris circle strictly from high-chroma amethyst pixels (never catches sclera!)
  let irMinX = W2, irMaxX = 0, irMinY = H2, irMaxY = 0, irSumX = 0, irSumY = 0, irN = 0;
  for (let y = by0; y <= by1; y++) {
    for (let x = bx0; x <= bx1; x++) {
      if (cls[(y - by0) * bw + (x - bx0)] === 2) {
        if (x < irMinX) irMinX = x;
        if (x > irMaxX) irMaxX = x;
        if (y < irMinY) irMinY = y;
        if (y > irMaxY) irMaxY = y;
        irSumX += x;
        irSumY += y;
        irN++;
      }
    }
  }
  const irisCx = irN > 0 ? (irMinX + irMaxX) * 0.5 : (mMinX + mMaxX) * 0.5;
  const irisCy = irN > 0 ? (irMinY + irMaxY) * 0.5 : (mMinY + mMaxY) * 0.5;
  const irisRx = Math.max(20, (irMaxX - irMinX) * 0.50);
  const irisRy = Math.max(20, (irMaxY - irMinY) * 0.52);

  // Per-column scan FROM THE EYE VERTICAL MIDLINE UPWARD to find the TRUE bottom edge of
  // the dark upper lash arch! This keeps any bright specular sheen painted *inside* the dark
  // upper lash strictly inside upperLashPng instead of leaking into sclera/iris.
  const upperLashBottom = new Int32Array(bw).fill(-1);
  const eyeInteriorBottom = new Int32Array(bw).fill(-1);
  const midLy = clamp(Math.round(irisCy - by0), 0, bh - 1);

  for (let lx = 0; lx < bw; lx++) {
    // Find lowest interior (non-dark) pixel in lower half of eye
    let lastInterior = -1;
    let lowestDarkAboveMid = -1;
    // Check if this column even has interior eye pixels near midLy
    let seedLy = -1;
    for (let off = 0; off < bh * 0.48; off++) {
      const yDown = midLy + off;
      if (yDown < bh && (cls[yDown * bw + lx] === 2 || cls[yDown * bw + lx] === 3)) { seedLy = yDown; break; }
      const yUp = midLy - off;
      if (yUp >= 0 && (cls[yUp * bw + lx] === 2 || cls[yUp * bw + lx] === 3)) { seedLy = yUp; break; }
    }
    if (seedLy >= 0) {
      // Walk upward from seedLy until we hit dark lash (cls === 1) or background (cls === 0)
      let topInt = seedLy;
      for (let ly = seedLy; ly >= 0; ly--) {
        const c = cls[ly * bw + lx];
        if (c === 1) {
          lowestDarkAboveMid = ly;
          break;
        }
        if (c === 0) break;
        topInt = ly;
      }
      // Walk downward from seedLy until we hit dark lower lash or background
      lastInterior = seedLy;
      for (let ly = seedLy; ly < bh; ly++) {
        const c = cls[ly * bw + lx];
        if (c === 0 || c === 1) break;
        lastInterior = ly;
      }
      // Require meaningful interior span (>= 8px at 2K) so outer wing lash tips stay pure lash
      if (lastInterior - topInt >= 8) {
        upperLashBottom[lx] = lowestDarkAboveMid >= 0 ? lowestDarkAboveMid + 1 : topInt;
        eyeInteriorBottom[lx] = lastInterior;
      }
    }
  }

  // 5-tap median smoothing on upperLashBottom for a silky-smooth sclera top contour
  const smoothTop = new Int32Array(bw).fill(-1);
  for (let lx = 0; lx < bw; lx++) {
    if (upperLashBottom[lx] < 0) continue;
    const vals = [];
    for (let dx = -2; dx <= 2; dx++) {
      const nx = lx + dx;
      if (nx >= 0 && nx < bw && upperLashBottom[nx] >= 0) vals.push(upperLashBottom[nx]);
    }
    vals.sort((a, b) => a - b);
    smoothTop[lx] = vals[Math.floor(vals.length / 2)];
  }

  const scleraPng = createEmpty(W2, H2);
  const irisPng = createEmpty(W2, H2);
  const hlMainPng = createEmpty(W2, H2);
  const hlSubPng = createEmpty(W2, H2);
  const upperLashPng = createEmpty(W2, H2);
  const lowerLashPng = createEmpty(W2, H2);

  // Track highlight mask inside iris so we can cleanly inpaint iris color behind highlights!
  const hlMask = new Uint8Array(bw * bh);

  for (let ly = 0; ly < bh; ly++) {
    const y = by0 + ly;
    for (let lx = 0; lx < bw; lx++) {
      const x = bx0 + lx;
      const li = ly * bw + lx;
      const c = cls[li];
      if (c === 0) continue;
      const i = (y * W2 + x) * 4;
      const r = mainPng.data[i], g = mainPng.data[i + 1], b = mainPng.data[i + 2], a = mainPng.data[i + 3];

      const topEdge = smoothTop[lx];
      const botEdge = eyeInteriorBottom[lx];

      // Anything in columns with no eye interior (outer lash wing), OR strictly above smoothTop:
      // belongs to upperLashPng — EXCEPT dark vertical iris rim pixels lower than the upper lash arch!
      const nx = (x - irisCx) / (irisRx * 1.04);
      const ny = (y - irisCy) / (irisRy * 1.06);
      const dist2 = nx * nx + ny * ny;
      const inIrisRim = dist2 <= 1.12 && ly >= Math.max(0, midLy - Math.round(irisRy * 0.55));

      if ((topEdge < 0 || ly < topEdge) && !(c === 1 && inIrisRim && ly > midLy - Math.round(irisRy * 0.35))) {
        upperLashPng.data[i] = r; upperLashPng.data[i + 1] = g; upperLashPng.data[i + 2] = b; upperLashPng.data[i + 3] = a;
        if (topEdge >= 0 && ly >= topEdge - 3) {
          scleraPng.data[i] = 240; scleraPng.data[i + 1] = 236; scleraPng.data[i + 2] = 248; scleraPng.data[i + 3] = 255;
        }
        continue;
      }

      if (c === 1 && !inIrisRim) {
        // Genuine dark lower lash along bottom rim of eye (not vertical iris outline!)
        if (botEdge >= 0 && ly >= botEdge - 3) {
          lowerLashPng.data[i] = r; lowerLashPng.data[i + 1] = g; lowerLashPng.data[i + 2] = b; lowerLashPng.data[i + 3] = a;
        }
        continue;
      }

      if (botEdge >= 0 && ly > botEdge && !inIrisRim) {
        lowerLashPng.data[i] = r; lowerLashPng.data[i + 1] = g; lowerLashPng.data[i + 2] = b; lowerLashPng.data[i + 3] = a;
        continue;
      }

      // Every valid eye-interior pixel belongs to the solid unbroken sclera Stencil base!
      const topDist = topEdge >= 0 ? Math.max(0, ly - topEdge) : 14;
      const topShade = smoothstep(0, 14, topDist);
      scleraPng.data[i] = Math.round(226 + 29 * topShade);
      scleraPng.data[i + 1] = Math.round(222 + 33 * topShade);
      scleraPng.data[i + 2] = Math.round(238 + 17 * topShade);
      scleraPng.data[i + 3] = 255;

      const inIrisEllipse = dist2 <= 1.0;

      if (inIrisRim && c === 1) {
        // Dark amethyst iris rim outline moves with iris!
        irisPng.data[i] = r; irisPng.data[i + 1] = g; irisPng.data[i + 2] = b; irisPng.data[i + 3] = a;
      } else if (inIrisEllipse && (c === 2 || (purpArr[li] >= 24 && lumArr[li] < 242))) {
        irisPng.data[i] = r; irisPng.data[i + 1] = g; irisPng.data[i + 2] = b; irisPng.data[i + 3] = a;
      } else if (inIrisEllipse) {
        const isBrightWhite = lumArr[li] > 238 && (b - g) < 18;
        if (isBrightWhite) {
          hlMask[li] = 1;
          const isMain = y < irisCy + irisRy * 0.02 && Math.abs(x - irisCx) < irisRx * 0.55;
          const dst = isMain ? hlMainPng : hlSubPng;
          dst.data[i] = 255; dst.data[i + 1] = 253; dst.data[i + 2] = 255; dst.data[i + 3] = 255;
        } else {
          irisPng.data[i] = r; irisPng.data[i + 1] = g; irisPng.data[i + 2] = b; irisPng.data[i + 3] = a;
        }
      } else {
        scleraPng.data[i] = r; scleraPng.data[i + 1] = g; scleraPng.data[i + 2] = b; scleraPng.data[i + 3] = a;
      }
    }
  }

  // Seal any remaining 1-2px horizontal gaps inside scleraPng (solid unbroken Stencil mask!)
  for (let ly = 0; ly < bh; ly++) {
    const y = by0 + ly;
    let firstX = -1, lastX = -1;
    for (let lx = 0; lx < bw; lx++) {
      if (scleraPng.data[(y * W2 + (bx0 + lx)) * 4 + 3] > 180) {
        if (firstX === -1) firstX = lx;
        lastX = lx;
      }
    }
    if (firstX >= 0 && lastX > firstX + 4) {
      for (let lx = firstX; lx <= lastX; lx++) {
        const i = (y * W2 + (bx0 + lx)) * 4;
        if (scleraPng.data[i + 3] < 240) {
          scleraPng.data[i] = 248;
          scleraPng.data[i + 1] = 245;
          scleraPng.data[i + 2] = 252;
          scleraPng.data[i + 3] = 255;
        }
      }
    }
  }

  // Inpaint iris color cleanly behind extracted specular highlights (so Eye Jelly bounce leaves ZERO holes!)
  for (let pass = 0; pass < 14; pass++) {
    let filledAny = false;
    const nextR = [], nextG = [], nextB = [], nextIdx = [];
    for (let ly = 1; ly < bh - 1; ly++) {
      const y = by0 + ly;
      for (let lx = 1; lx < bw - 1; lx++) {
        const x = bx0 + lx;
        const li = ly * bw + lx;
        if (!hlMask[li]) continue;
        const i = (y * W2 + x) * 4;
        if (irisPng.data[i + 3] > 200) continue;
        let sr = 0, sg = 0, sb = 0, sn = 0;
        for (let dy = -2; dy <= 2; dy++) {
          for (let dx = -2; dx <= 2; dx++) {
            const ni = ((y + dy) * W2 + (x + dx)) * 4;
            if (irisPng.data[ni + 3] > 200) {
              sr += irisPng.data[ni];
              sg += irisPng.data[ni + 1];
              sb += irisPng.data[ni + 2];
              sn++;
            }
          }
        }
        if (sn > 0) {
          nextIdx.push(i);
          nextR.push(Math.round(sr / sn));
          nextG.push(Math.round(sg / sn));
          nextB.push(Math.round(sb / sn));
          filledAny = true;
        }
      }
    }
    for (let k = 0; k < nextIdx.length; k++) {
      const i = nextIdx[k];
      irisPng.data[i] = nextR[k];
      irisPng.data[i + 1] = nextG[k];
      irisPng.data[i + 2] = nextB[k];
      irisPng.data[i + 3] = 255;
    }
    if (!filledAny) break;
  }

  // Generate crisp anime 4-point starry highlight overlay centered in the iris (pale gold + lilac glow)
  const starryPng = createEmpty(W2, H2);
  const starR = irisRx * 0.56;
  for (let y = Math.floor(irisCy - starR * 1.4); y <= Math.ceil(irisCy + starR * 1.4); y++) {
    for (let x = Math.floor(irisCx - starR * 1.4); x <= Math.ceil(irisCx + starR * 1.4); x++) {
      if (x < 0 || x >= W2 || y < 0 || y >= H2) continue;
      const dx = Math.abs(x - irisCx) / starR;
      const dy = Math.abs(y - irisCy) / starR;
      // Classic anime 4-point astroid star (x^0.55 + y^0.55 <= 1) + soft halo
      const ast = Math.pow(dx, 0.58) + Math.pow(dy, 0.58);
      const dist = Math.hypot(dx, dy);
      let alpha = 0;
      if (ast < 1.0) {
        alpha = clamp((1.0 - ast) * 2.4, 0, 1);
      } else if (dist < 1.15) {
        alpha = Math.max(0, (1.15 - dist) * 0.25);
      }
      if (alpha > 0.02) {
        const i = (y * W2 + x) * 4;
        const core = clamp((0.62 - ast) * 3, 0, 1);
        starryPng.data[i] = 255;
        starryPng.data[i + 1] = Math.round(238 + 17 * core);
        starryPng.data[i + 2] = Math.round(188 + 67 * core);
        starryPng.data[i + 3] = clamp(Math.round(alpha * 245), 0, 255);
      }
    }
  }

  // Downsample all 8 micro-layers cleanly from 2K to canonical 864x1152
  return {
    center: [irisCx / sx, irisCy / sy],
    sclera: resizeRgba(scleraPng, W, H),
    iris: resizeRgba(irisPng, W, H),
    highlight_main: resizeRgba(hlMainPng, W, H),
    highlight_sub: resizeRgba(hlSubPng, W, H),
    starry: resizeRgba(starryPng, W, H),
    lashes_upper: resizeRgba(upperLashPng, W, H),
    lashes_lower: resizeRgba(lowerLashPng, W, H),
    crease: resizeRgba(creasePng, W, H),
  };
}

/**
 * Segment open "A" mouth from 12_mouth_closed_eyes.png at 2K into:
 *   - mouth_cavity (solid filled deep berry-rose Stencil mask)
 *   - mouth_teeth (bright white upper teeth strip)
 *   - mouth_tongue (soft coral-pink lower tongue)
 *   - mouth_lip_open (dark-lavender outer lip contour)
 *   - mouth_pout (palette-matched cute small rounded O/U pout mouth)
 */
function segmentMouth2K(expr2K) {
  const W2 = expr2K.width;
  const H2 = expr2K.height;
  const sx = W2 / W;
  const sy = H2 / H;

  const mx0 = Math.floor(375 * sx);
  const mx1 = Math.ceil(470 * sx);
  const my0 = Math.floor(482 * sy);
  const my1 = Math.ceil(545 * sy);

  const cavityPng = createEmpty(W2, H2);
  const teethPng = createEmpty(W2, H2);
  const tonguePng = createEmpty(W2, H2);
  const lipPng = createEmpty(W2, H2);

  let sumX = 0, sumY = 0, cnt = 0;
  let cavR = 0, cavG = 0, cavB = 0, cavN = 0;
  let lipR = 0, lipG = 0, lipB = 0, lipN = 0;

  // First pass: measure average berry cavity color & dark lip color
  for (let y = my0; y <= my1; y++) {
    for (let x = mx0; x <= mx1; x++) {
      const i = (y * W2 + x) * 4;
      const a = expr2K.data[i + 3];
      if (a < 24) continue;
      const r = expr2K.data[i], g = expr2K.data[i + 1], b = expr2K.data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      sumX += x; sumY += y; cnt++;
      if (lum < 125) {
        lipR += r; lipG += g; lipB += b; lipN++;
      } else if (r - g > 24 && lum < 178) {
        cavR += r; cavG += g; cavB += b; cavN++;
      }
    }
  }
  const mcx = cnt > 0 ? sumX / cnt : 423 * sx;
  const mcy = cnt > 0 ? sumY / cnt : 511 * sy;
  const avgCavR = cavN > 0 ? Math.round(cavR / cavN) : 178;
  const avgCavG = cavN > 0 ? Math.round(cavG / cavN) : 92;
  const avgCavB = cavN > 0 ? Math.round(cavB / cavN) : 102;
  const avgLipR = lipN > 0 ? Math.round(lipR / lipN) : 95;
  const avgLipG = lipN > 0 ? Math.round(lipG / lipN) : 64;
  const avgLipB = lipN > 0 ? Math.round(lipB / lipN) : 76;

  for (let y = my0; y <= my1; y++) {
    for (let x = mx0; x <= mx1; x++) {
      const i = (y * W2 + x) * 4;
      const a = expr2K.data[i + 3];
      if (a < 18) continue;
      const r = expr2K.data[i], g = expr2K.data[i + 1], b = expr2K.data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // Dark outer lip contour
      if (lum < 130 && a > 40) {
        lipPng.data[i] = r; lipPng.data[i + 1] = g; lipPng.data[i + 2] = b; lipPng.data[i + 3] = a;
        // Also fill slight inner rim of cavity so Stencil covers up to the lip line
        cavityPng.data[i] = avgCavR; cavityPng.data[i + 1] = avgCavG; cavityPng.data[i + 2] = avgCavB; cavityPng.data[i + 3] = a;
        continue;
      }

      // Every interior pixel fills mouth_cavity cleanly
      const isTeeth = lum > 224 && (r - b) < 25 && y < mcy + 4 * sy;
      const isTongue = !isTeeth && lum > 174 && (r - g) > 18 && y > mcy - 5 * sy;

      if (isTeeth) {
        teethPng.data[i] = r; teethPng.data[i + 1] = g; teethPng.data[i + 2] = b; teethPng.data[i + 3] = a;
        cavityPng.data[i] = avgCavR; cavityPng.data[i + 1] = avgCavG; cavityPng.data[i + 2] = avgCavB; cavityPng.data[i + 3] = 255;
      } else if (isTongue) {
        tonguePng.data[i] = r; tonguePng.data[i + 1] = g; tonguePng.data[i + 2] = b; tonguePng.data[i + 3] = a;
        cavityPng.data[i] = avgCavR; cavityPng.data[i + 1] = avgCavG; cavityPng.data[i + 2] = avgCavB; cavityPng.data[i + 3] = 255;
      } else {
        cavityPng.data[i] = r; cavityPng.data[i + 1] = g; cavityPng.data[i + 2] = b; cavityPng.data[i + 3] = a;
      }
    }
  }

  // Synthesize palette-matched cute small rounded O/U mouth_pout centered at (mcx, mcy)
  const poutPng = createEmpty(W2, H2);
  const pRx = 11.5 * sx;
  const pRy = 9.5 * sy;
  for (let y = Math.floor(mcy - pRy - 6); y <= Math.ceil(mcy + pRy + 6); y++) {
    for (let x = Math.floor(mcx - pRx - 6); x <= Math.ceil(mcx + pRx + 6); x++) {
      const dx = (x - mcx) / pRx;
      const dy = (y - mcy) / pRy;
      const d = Math.hypot(dx, dy);
      const i = (y * W2 + x) * 4;
      if (d <= 0.84) {
        const gY = clamp((dy + 0.84) / 1.68, 0, 1);
        poutPng.data[i] = Math.round(avgCavR + (242 - avgCavR) * gY * 0.62);
        poutPng.data[i + 1] = Math.round(avgCavG + (164 - avgCavG) * gY * 0.62);
        poutPng.data[i + 2] = Math.round(avgCavB + (168 - avgCavB) * gY * 0.62);
        poutPng.data[i + 3] = 255;
      } else if (d <= 1.12) {
        const edgeA = d < 0.96 ? 1 : clamp(1 - (d - 0.96) / 0.16, 0, 1);
        poutPng.data[i] = avgLipR;
        poutPng.data[i + 1] = avgLipG;
        poutPng.data[i + 2] = avgLipB;
        poutPng.data[i + 3] = Math.round(edgeA * 255);
      }
    }
  }

  return {
    center: [mcx / sx, mcy / sy],
    cavity: resizeRgba(cavityPng, W, H),
    teeth: resizeRgba(teethPng, W, H),
    tongue: resizeRgba(tonguePng, W, H),
    lip_open: resizeRgba(lipPng, W, H),
    pout: resizeRgba(poutPng, W, H),
  };
}

/** Synthesize a soft cool-lavender under-chin neck shadow clipped onto body_inner. */
function generateNeckShadow(chinX, chinY) {
  const png = createEmpty(W, H);
  const rx = 38;
  const ry = 22;
  const cy = chinY + 6;
  for (let y = Math.floor(cy - ry - 4); y <= Math.ceil(cy + ry + 4); y++) {
    for (let x = Math.floor(chinX - rx - 4); x <= Math.ceil(chinX + rx + 4); x++) {
      if (x < 0 || x >= W || y < 0 || y >= H) continue;
      const d = Math.hypot((x - chinX) / rx, (y - cy) / ry);
      if (d < 1) {
        const a = smoothstep(1, 0.15, d) * 0.42;
        const i = (y * W + x) * 4;
        png.data[i] = 158;
        png.data[i + 1] = 138;
        png.data[i + 2] = 186;
        png.data[i + 3] = Math.round(a * 255);
      }
    }
  }
  return png;
}

/** Synthesize a soft rosy-peach cheek blush booster centered under both eyes. */
function generateBlush(eyeRCenter, eyeLCenter) {
  const png = createEmpty(W, H);
  const cheeks = [
    [eyeRCenter[0] - 10, eyeRCenter[1] + 29],
    [eyeLCenter[0] + 10, eyeLCenter[1] + 29],
  ];
  const rx = 28;
  const ry = 13;
  for (const [cx, cy] of cheeks) {
    for (let y = Math.floor(cy - ry - 2); y <= Math.ceil(cy + ry + 2); y++) {
      for (let x = Math.floor(cx - rx - 2); x <= Math.ceil(cx + rx + 2); x++) {
        if (x < 0 || x >= W || y < 0 || y >= H) continue;
        const d = Math.hypot((x - cx) / rx, (y - cy) / ry);
        if (d < 1) {
          const a = Math.pow(1 - d, 1.8) * 0.42;
          const i = (y * W + x) * 4;
          png.data[i] = 248;
          png.data[i + 1] = 152;
          png.data[i + 2] = 164;
          png.data[i + 3] = Math.min(255, png.data[i + 3] + Math.round(a * 255));
        }
      }
    }
  }
  return png;
}

/** Synthesize an ultra-subtle chibi nose dot anchor for 2.5D head parallax. */
function generateChibiNose(nx, ny) {
  const png = createEmpty(W, H);
  for (let y = Math.floor(ny - 4); y <= Math.ceil(ny + 4); y++) {
    for (let x = Math.floor(nx - 4); x <= Math.ceil(nx + 4); x++) {
      const d = Math.hypot((x - nx) / 2.2, (y - ny) / 1.6);
      if (d < 1) {
        const i = (y * W + x) * 4;
        png.data[i] = 198;
        png.data[i + 1] = 166;
        png.data[i + 2] = 178;
        png.data[i + 3] = Math.round(Math.pow(1 - d, 1.4) * 95);
      }
    }
  }
  return png;
}

/** Crop a 256×256 square portrait avatar centered on the character's head & horns. */
function buildAvatar(compositePng) {
  const size = 256;
  const cx = 416;
  const cy = 365;
  const half = 270;
  const crop = createEmpty(half * 2, half * 2);
  // Soft pastel lavender-white studio backdrop for crisp avatar contrast
  for (let y = 0; y < half * 2; y++) {
    const t = y / (half * 2);
    const bgR = Math.round(244 - 14 * t);
    const bgG = Math.round(240 - 14 * t);
    const bgB = Math.round(255 - 6 * t);
    for (let x = 0; x < half * 2; x++) {
      const di = (y * half * 2 + x) * 4;
      const sx = cx - half + x;
      const sy = cy - half + y;
      let r = bgR, g = bgG, b = bgB;
      if (sx >= 0 && sx < W && sy >= 0 && sy < H) {
        const si = (sy * W + sx) * 4;
        const sa = compositePng.data[si + 3] / 255;
        r = Math.round(compositePng.data[si] * sa + bgR * (1 - sa));
        g = Math.round(compositePng.data[si + 1] * sa + bgG * (1 - sa));
        b = Math.round(compositePng.data[si + 2] * sa + bgB * (1 - sa));
      }
      crop.data[di] = r;
      crop.data[di + 1] = g;
      crop.data[di + 2] = b;
      crop.data[di + 3] = 255;
    }
  }
  return resizeRgba(crop, size, size);
}

// ---------------------------------------------------------------------------
// Main Pipeline
// ---------------------------------------------------------------------------

function main() {
  console.log('=== White Dragon Girl Live2D Rig Builder ===');
  assertSourcesExist(RAW_DIR, REQUIRED_SHEETS);
  fs.mkdirSync(QA_DIR, { recursive: true });

  // 1. Master reference
  const masterRgba = loadKeyedCanonical('00_master_front.png');
  console.log('Loaded canonical 00_master_front.png -> 864x1152');

  // 2. Load & key body/hair/clothing sheets
  const backHair = loadKeyedCanonical('01_back_hair.png', masterRgba);
  const wingsTail = loadKeyedCanonical('02_coat_tails_back.png', masterRgba);
  const armsSleeves = loadKeyedCanonical('03_arms_sleeves.png', masterRgba);
  const bodyInner = loadKeyedCanonical('04_body_inner.png', masterRgba);
  const faceBase = loadKeyedCanonical('05_face_earless.png', masterRgba);
  const jacketTorso = loadKeyedCanonical('06_jacket_torso.png', masterRgba);
  const skirtOuter = loadKeyedCanonical('07_skirt_or_bottom.png', masterRgba);
  const waistAcc = loadKeyedCanonical('08_waist_accessories.png', masterRgba);
  const hornsAhoge = loadKeyedCanonical('09_ears_and_ahoge.png', masterRgba);
  const hairSides = loadKeyedCanonical('10_hair_sides.png', masterRgba);
  const hairBangs = loadKeyedCanonical('11_hair_bangs.png', masterRgba);
  const topHat = loadKeyedCanonical('12_top_hat.png', masterRgba);

  // 3. Load 2K facial feature sheets at native resolution for razor-sharp micro-layer splitting
  const eyesRaw2K = loadRequiredPng(RAW_DIR, '12_eyes_and_mouth.png');
  const eyes2K = cleanWhiteDespill(chromaKeyGreen(eyesRaw2K));
  const expr2K = loadKeyedCanonical('12_mouth_closed_eyes.png', null, { keepNativeRes: true });

  // Trim excess center-bottom lavender underskirt on skirtOuter so cute white shoes stay 100% visible!
  for (let y = 982; y < H; y++) {
    for (let x = 336; x <= 514; x++) {
      const i = (y * W + x) * 4;
      const a = skirtOuter.data[i + 3];
      if (a === 0) continue;
      // Preserve the crisp white scalloped front hem above y=990, fade out the rear lavender lining over shoes
      const r = skirtOuter.data[i], g = skirtOuter.data[i + 1], b = skirtOuter.data[i + 2];
      const isLavenderLining = (b - r >= 6 && y >= 984) || y >= 992;
      if (isLavenderLining) {
        const edgeFade = smoothstep(984, 991, y);
        skirtOuter.data[i + 3] = Math.round(a * (1 - edgeFade));
      }
    }
  }

  // 4. Split multi-part sheets cleanly by connected components
  const wtComps = connectedComponents(wingsTail, 16, 200);
  const wingR = pngFromComponents(wingsTail, wtComps.filter((c) => c.cx < 420), 2);
  const wingL = pngFromComponents(wingsTail, wtComps.filter((c) => c.cx >= 420 && c.cy < 720), 2);
  const whaleTail = pngFromComponents(wingsTail, wtComps.filter((c) => c.cx >= 420 && c.cy >= 720), 2);

  const armComps = connectedComponents(armsSleeves, 16, 200);
  const armR = pngFromComponents(armsSleeves, armComps.filter((c) => c.cx < 430), 2);
  const armL = pngFromComponents(armsSleeves, armComps.filter((c) => c.cx >= 430), 2);

  const waistComps = connectedComponents(waistAcc, 16, 80);
  const strapR = pngFromComponents(waistAcc, waistComps.filter((c) => c.cx < 425), 2);
  const strapL = pngFromComponents(waistAcc, waistComps.filter((c) => c.cx >= 425), 2);

  const hornComps = connectedComponents(hornsAhoge, 16, 80);
  const headFinR = pngFromComponents(hornsAhoge, hornComps.filter((c) => c.cx < 320), 2);
  const ahoge = pngFromComponents(hornsAhoge, hornComps.filter((c) => c.cx >= 320 && c.cx <= 490), 2);
  const headFinL = pngFromComponents(hornsAhoge, hornComps.filter((c) => c.cx > 490), 2);

  const sideComps = connectedComponents(hairSides, 16, 200);
  const hairSideR = pngFromComponents(hairSides, sideComps.filter((c) => c.cx < 420), 2);
  const hairSideL = pngFromComponents(hairSides, sideComps.filter((c) => c.cx >= 420), 2);

  const hatComps = connectedComponents(topHat, 16, 40);
  const headdressR = pngFromComponents(topHat, hatComps.filter((c) => c.cx < 380), 2);
  const headdressLFull = pngFromComponents(topHat, hatComps.filter((c) => c.cx >= 380), 2);
  // Split left head hairpin/knot (rigidly attached to head) vs lower hanging tassels (y >= 342)
  const headdressL = filterPixels(headdressLFull, (_x, y) => y < 346);
  const ribbonHeadL = filterPixels(headdressLFull, (_x, y) => y >= 340);

  // 5. Segment 2K eyes, brows, closed mouth, closed eyes, open mouth kit
  const eyeR = segmentEye2K(eyes2K, 'R');
  const eyeL = segmentEye2K(eyes2K, 'L');
  const mouthKit = segmentMouth2K(expr2K);

  const sx2 = eyes2K.width / W;
  const sy2 = eyes2K.height / H;

  const browR = resizeRgba(
    filterPixels(eyes2K, (x, y) => x < 415 * sx2 && y < 412 * sy2),
    W, H
  );
  const browL = resizeRgba(
    filterPixels(eyes2K, (x, y) => x >= 415 * sx2 && y < 395 * sy2),
    W, H
  );
  // Extract crisp unbroken closed smile directly from 2K eyesRaw2K with gentle thin-line keying
  const mouthClosed2K = createEmpty(eyesRaw2K.width, eyesRaw2K.height);
  for (let y = Math.floor(492 * sy2); y <= Math.ceil(534 * sy2); y++) {
    for (let x = Math.floor(392 * sx2); x <= Math.ceil(458 * sx2); x++) {
      const i = (y * eyesRaw2K.width + x) * 4;
      const r = eyesRaw2K.data[i], g = eyesRaw2K.data[i + 1], b = eyesRaw2K.data[i + 2];
      const greenness = g - Math.max(r, b);
      if (greenness < 140) {
        const a = clamp(Math.round(smoothstep(140, 45, greenness) * 255), 0, 255);
        if (a > 12) {
          mouthClosed2K.data[i] = 104;
          mouthClosed2K.data[i + 1] = 74;
          mouthClosed2K.data[i + 2] = 86;
          mouthClosed2K.data[i + 3] = clamp(Math.round(a * 1.15), 0, 255);
        }
      }
    }
  }
  const mouthClosed = resizeRgba(mouthClosed2K, W, H);
  // Boost thin closed smile alpha slightly after 2K->864 downsample so it reads crisply
  for (let i = 3; i < mouthClosed.data.length; i += 4) {
    if (mouthClosed.data[i] > 10) {
      mouthClosed.data[i] = clamp(Math.round(mouthClosed.data[i] * 1.45), 0, 255);
    }
  }
  const eyeRClosed = resizeRgba(
    filterPixels(expr2K, (x, y) => x < 415 * sx2 && y < 488 * sy2),
    W, H
  );
  const eyeLClosed = resizeRgba(
    filterPixels(expr2K, (x, y) => x >= 415 * sx2 && y < 470 * sy2),
    W, H
  );

  // Key anatomical anchors in canonical 864x1152 space
  const headPivot = [424.0, 548.0];
  const neckPivot = [424.0, 566.0];
  const eyeRCenter = eyeR.center;
  const eyeLCenter = eyeL.center;
  const mouthCenter = mouthKit.center;

  const neckShadow = generateNeckShadow(headPivot[0], headPivot[1] + 2);
  const blush = generateBlush(eyeRCenter, eyeLCenter);
  const nose = generateChibiNose((eyeRCenter[0] + eyeLCenter[0]) * 0.5, (eyeRCenter[1] + eyeLCenter[1]) * 0.5 + 24);

  // 6. Write atomic character pack (49 parts + avatar.png + schema:2 rig.json)
  const writer = createAtomicPackWriter(TARGET_DIR, PACK_ID, W, H);

  try {
    // Back appendages & hair (wings sit IN FRONT of back_hair, matching exact Master silhouette!)
    writer.registerPart({
      id: 'whale_tail', name: 'White Dragon Tail', nameZh: '淡金菱鳞白龙尾',
      group: 'accessory', png: whaleTail, pivotPx: [535, 815], meshCols: 16, meshRows: 14,
    });
    writer.registerPart({
      id: 'back_hair', name: 'Back Hair', nameZh: '波浪长背发',
      group: 'hair', png: backHair, pivotPx: [420, 260], meshCols: 16, meshRows: 14,
    });
    writer.registerPart({
      id: 'wing_R', name: 'Right Dragon Wing', nameZh: '右白龙翼与流苏',
      group: 'accessory', png: wingR, pivotPx: [315, 625], meshCols: 12, meshRows: 10,
    });
    writer.registerPart({
      id: 'wing_L', name: 'Left Dragon Wing', nameZh: '左白龙翼与流苏',
      group: 'accessory', png: wingL, pivotPx: [538, 625], meshCols: 12, meshRows: 10,
    });

    // Arms & body
    writer.registerPart({
      id: 'arm_R', name: 'Right Arm & Bell Sleeve', nameZh: '右广袖与小手',
      group: 'body', png: armR, pivotPx: [365, 588], meshCols: 10, meshRows: 14,
    });
    writer.registerPart({
      id: 'arm_L', name: 'Left Arm & Bell Sleeve', nameZh: '左广袖与小手',
      group: 'body', png: armL, pivotPx: [488, 588], meshCols: 10, meshRows: 14,
    });
    writer.registerPart({
      id: 'body_inner', name: 'Inner Body, Neck & Shoes', nameZh: '躯干、延伸颈与双鞋',
      group: 'body', png: bodyInner, pivotPx: [425, 740], meshCols: 16, meshRows: 36,
    });
    writer.registerPart({
      id: 'neck_shadow', name: 'Neck Shadow', nameZh: '颈部动态阴影',
      group: 'body', png: neckShadow, pivotPx: [424, 554], meshCols: 6, meshRows: 4,
      clipBy: 'body_inner',
    });
    writer.registerPart({
      id: 'skirt_pleated', name: 'Layered Ruffled Skirt', nameZh: '多层白金荷叶裙摆',
      group: 'body', png: skirtOuter, pivotPx: [423, 695], meshCols: 16, meshRows: 14,
    });
    writer.registerPart({
      id: 'jacket_torso', name: 'Mandarin Collar Bodice', nameZh: '立领金绣上衣',
      group: 'body', png: jacketTorso, pivotPx: [425, 635], meshCols: 14, meshRows: 12,
    });
    writer.registerPart({
      id: 'strap_R', name: 'Right Waist Knot & Tassel', nameZh: '右腰同心结与流苏',
      group: 'accessory', png: strapR, pivotPx: [366, 718], meshCols: 6, meshRows: 12,
    });
    writer.registerPart({
      id: 'strap_L', name: 'Left Waist Knot & Tassel', nameZh: '左腰同心结与长流苏',
      group: 'accessory', png: strapL, pivotPx: [486, 718], meshCols: 6, meshRows: 12,
    });

    // Organic White Dragon Horns (head_fin_R/L -> spring bounce + smile perk, ZERO cyan LED wash!)
    writer.registerPart({
      id: 'head_fin_R', name: 'Right White Dragon Horn', nameZh: '右白龙角',
      group: 'accessory', png: headFinR, pivotPx: [262, 278], meshCols: 6, meshRows: 6,
    });
    writer.registerPart({
      id: 'head_fin_L', name: 'Left White Dragon Horn', nameZh: '左白龙角',
      group: 'accessory', png: headFinL, pivotPx: [556, 278], meshCols: 6, meshRows: 6,
    });

    // Face base, blush & subtle chibi nose
    writer.registerPart({
      id: 'face_base', name: 'Clean Face Base', nameZh: '纯脸模底',
      group: 'head', png: faceBase, pivotPx: headPivot, meshCols: 14, meshRows: 14,
    });
    writer.registerPart({
      id: 'blush', name: 'Cheek Blush', nameZh: '柔粉腮红',
      group: 'face', png: blush, pivotPx: headPivot, meshCols: 8, meshRows: 4, opacity: 0.75,
    });
    writer.registerPart({
      id: 'nose', name: 'Chibi Nose Anchor', nameZh: '鼻尖微光',
      group: 'face', png: nose, pivotPx: [(eyeRCenter[0] + eyeLCenter[0]) * 0.5, (eyeRCenter[1] + eyeLCenter[1]) * 0.5 + 24],
      meshCols: 2, meshRows: 2,
    });

    // 7-Layer Jelly Eyes (R = viewer left, L = viewer right)
    writer.registerPart({
      id: 'eye_R_sclera', name: 'Right Sclera (Mask)', nameZh: '右眼白蒙版',
      group: 'face', png: eyeR.sclera, pivotPx: eyeRCenter, meshCols: 8, meshRows: 4,
    });
    writer.registerPart({
      id: 'eye_L_sclera', name: 'Left Sclera (Mask)', nameZh: '左眼白蒙版',
      group: 'face', png: eyeL.sclera, pivotPx: eyeLCenter, meshCols: 8, meshRows: 4,
    });
    writer.registerPart({
      id: 'eye_R_iris', name: 'Right Amethyst Iris', nameZh: '右紫晶虹膜',
      group: 'face', png: eyeR.iris, pivotPx: eyeRCenter, meshCols: 6, meshRows: 6,
      clipBy: 'eye_R_sclera',
    });
    writer.registerPart({
      id: 'eye_L_iris', name: 'Left Amethyst Iris', nameZh: '左紫晶虹膜',
      group: 'face', png: eyeL.iris, pivotPx: eyeLCenter, meshCols: 6, meshRows: 6,
      clipBy: 'eye_L_sclera',
    });
    writer.registerPart({
      id: 'eye_R_highlight_sub', name: 'Right Sub Highlight', nameZh: '右眼副高光',
      group: 'face', png: eyeR.highlight_sub, pivotPx: eyeRCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_R_sclera',
    });
    writer.registerPart({
      id: 'eye_L_highlight_sub', name: 'Left Sub Highlight', nameZh: '左眼副高光',
      group: 'face', png: eyeL.highlight_sub, pivotPx: eyeLCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_L_sclera',
    });
    writer.registerPart({
      id: 'eye_R_highlight_main', name: 'Right Main Highlight', nameZh: '右眼主高光',
      group: 'face', png: eyeR.highlight_main, pivotPx: eyeRCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_R_sclera',
    });
    writer.registerPart({
      id: 'eye_L_highlight_main', name: 'Left Main Highlight', nameZh: '左眼主高光',
      group: 'face', png: eyeL.highlight_main, pivotPx: eyeLCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_L_sclera',
    });
    writer.registerPart({
      id: 'eye_R_starry', name: 'Right Starry Highlight', nameZh: '右星星眼',
      group: 'face', png: eyeR.starry, pivotPx: eyeRCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_R_sclera', includeInSanity: false,
    });
    writer.registerPart({
      id: 'eye_L_starry', name: 'Left Starry Highlight', nameZh: '左星星眼',
      group: 'face', png: eyeL.starry, pivotPx: eyeLCenter, meshCols: 4, meshRows: 4,
      clipBy: 'eye_L_sclera', includeInSanity: false,
    });
    writer.registerPart({
      id: 'eye_R_lashes_lower', name: 'Right Lower Lashes', nameZh: '右下睫毛',
      group: 'face', png: eyeR.lashes_lower, pivotPx: eyeRCenter, meshCols: 6, meshRows: 2,
    });
    writer.registerPart({
      id: 'eye_L_lashes_lower', name: 'Left Lower Lashes', nameZh: '左下睫毛',
      group: 'face', png: eyeL.lashes_lower, pivotPx: eyeLCenter, meshCols: 6, meshRows: 2,
    });
    writer.registerPart({
      id: 'eye_R_lashes_upper', name: 'Right Upper Lashes', nameZh: '右上睫毛',
      group: 'face', png: eyeR.lashes_upper, pivotPx: eyeRCenter, meshCols: 8, meshRows: 4,
    });
    writer.registerPart({
      id: 'eye_L_lashes_upper', name: 'Left Upper Lashes', nameZh: '左上睫毛',
      group: 'face', png: eyeL.lashes_upper, pivotPx: eyeLCenter, meshCols: 8, meshRows: 4,
    });
    writer.registerPart({
      id: 'eye_R_crease', name: 'Right Eyelid Crease', nameZh: '右双眼皮线',
      group: 'face', png: eyeR.crease, pivotPx: eyeRCenter, meshCols: 6, meshRows: 2,
    });
    writer.registerPart({
      id: 'eye_L_crease', name: 'Left Eyelid Crease', nameZh: '左双眼皮线',
      group: 'face', png: eyeL.crease, pivotPx: eyeLCenter, meshCols: 6, meshRows: 2,
    });
    writer.registerPart({
      id: 'eye_R_closed', name: 'Right Closed Smile Eye', nameZh: '右微笑闭眼',
      group: 'face', png: eyeRClosed, pivotPx: eyeRCenter, meshCols: 8, meshRows: 4,
      includeInSanity: false,
    });
    writer.registerPart({
      id: 'eye_L_closed', name: 'Left Closed Smile Eye', nameZh: '左微笑闭眼',
      group: 'face', png: eyeLClosed, pivotPx: eyeLCenter, meshCols: 8, meshRows: 4,
      includeInSanity: false,
    });

    // 6-Layer Masked AIUEO + VBridger Mouth Kit
    writer.registerPart({
      id: 'mouth_cavity', name: 'Mouth Cavity (Mask)', nameZh: '口腔蒙版',
      group: 'face', png: mouthKit.cavity, pivotPx: mouthCenter, meshCols: 8, meshRows: 6,
      includeInSanity: false,
    });
    writer.registerPart({
      id: 'mouth_tongue', name: 'Mouth Tongue', nameZh: '粉嫩舌头',
      group: 'face', png: mouthKit.tongue, pivotPx: mouthCenter, meshCols: 6, meshRows: 4,
      clipBy: 'mouth_cavity', includeInSanity: false,
    });
    writer.registerPart({
      id: 'mouth_teeth', name: 'Upper Teeth', nameZh: '洁白上齿',
      group: 'face', png: mouthKit.teeth, pivotPx: mouthCenter, meshCols: 6, meshRows: 2,
      clipBy: 'mouth_cavity', includeInSanity: false,
    });
    writer.registerPart({
      id: 'mouth_lip_open', name: 'Open Mouth Lip Line', nameZh: '张口唇线',
      group: 'face', png: mouthKit.lip_open, pivotPx: mouthCenter, meshCols: 8, meshRows: 6,
      includeInSanity: false,
    });
    writer.registerPart({
      id: 'mouth_pout', name: 'O/U Pout Mouth', nameZh: '嘟嘴 O/U 口型',
      group: 'face', png: mouthKit.pout, pivotPx: mouthCenter, meshCols: 6, meshRows: 4,
      includeInSanity: false,
    });
    writer.registerPart({
      id: 'mouth_closed', name: 'Closed Gentle Smile', nameZh: '闭口微笑',
      group: 'face', png: mouthClosed, pivotPx: mouthCenter, meshCols: 6, meshRows: 2,
    });

    // Brows
    writer.registerPart({
      id: 'brow_R', name: 'Right Eyebrow', nameZh: '右眉',
      group: 'face', png: browR, pivotPx: [eyeRCenter[0], eyeRCenter[1] - 62], meshCols: 8, meshRows: 2,
    });
    writer.registerPart({
      id: 'brow_L', name: 'Left Eyebrow', nameZh: '左眉',
      group: 'face', png: browL, pivotPx: [eyeLCenter[0], eyeLCenter[1] - 62], meshCols: 8, meshRows: 2,
    });

    // Side Hair, Front Bangs, Ahoge & Head Accessories
    writer.registerPart({
      id: 'hair_side_R', name: 'Right Side Hair', nameZh: '右蓬松侧发',
      group: 'hair', png: hairSideR, pivotPx: [312, 242], meshCols: 10, meshRows: 14,
    });
    writer.registerPart({
      id: 'hair_side_L', name: 'Left Side Hair', nameZh: '左蓬松侧发',
      group: 'hair', png: hairSideL, pivotPx: [518, 242], meshCols: 10, meshRows: 14,
    });
    writer.registerPart({
      id: 'hair_bangs', name: 'Front Bangs & Crown', nameZh: '前刘海与发冠',
      group: 'hair', png: hairBangs, pivotPx: [415, 195], meshCols: 14, meshRows: 12,
    });
    writer.registerPart({
      id: 'ahoge', name: 'Top Curved Ahoge', nameZh: '高弹呆毛',
      group: 'hair', png: ahoge, pivotPx: [350, 186], meshCols: 6, meshRows: 6,
    });
    writer.registerPart({
      id: 'headdress_R', name: 'Right Horn Gold Charm', nameZh: '右角金菱挂坠',
      group: 'accessory', png: headdressR, pivotPx: [232, 244], meshCols: 6, meshRows: 8,
    });
    writer.registerPart({
      id: 'headdress_L', name: 'Left Gold Hairpin & Knot', nameZh: '金叶弯钗与盘结',
      group: 'accessory', png: headdressL, pivotPx: [560, 268], meshCols: 8, meshRows: 10,
    });
    writer.registerPart({
      id: 'ribbon_head_L', name: 'Left Head Tassels', nameZh: '头侧垂坠流苏',
      group: 'accessory', png: ribbonHeadL, pivotPx: [610, 344], meshCols: 6, meshRows: 10,
    });

    // Commit & generate sanity restack
    const sanityPath = path.join(QA_DIR, 'sanity_restack.png');
    const avatarSeed = createEmpty(W, H);
    for (const layer of [backHair, bodyInner, jacketTorso, headFinR, headFinL, faceBase, eyeR.sclera, eyeL.sclera, eyeR.iris, eyeL.iris, eyeR.highlight_sub, eyeL.highlight_sub, eyeR.highlight_main, eyeL.highlight_main, eyeR.lashes_lower, eyeL.lashes_lower, eyeR.lashes_upper, eyeL.lashes_upper, eyeR.crease, eyeL.crease, mouthClosed, browR, browL, hairSideR, hairSideL, hairBangs, ahoge, headdressR, headdressL, ribbonHeadL]) {
      compositeOver(avatarSeed, layer);
    }
    writer.writeAvatar(buildAvatar(avatarSeed));

    const rig = writer.commit(
      {
        modelName: 'white-dragon-live2d-studio',
        version: '1.0.0-49parts',
        headPivot,
        neckPivot,
        eyeLCenter: [Number(eyeLCenter[0].toFixed(2)), Number(eyeLCenter[1].toFixed(2))],
        eyeRCenter: [Number(eyeRCenter[0].toFixed(2)), Number(eyeRCenter[1].toFixed(2))],
        mouthCenter: [Number(mouthCenter[0].toFixed(2)), Number(mouthCenter[1].toFixed(2))],
        bust: false,
      },
      sanityPath
    );

    // Write LICENSE.md AFTER atomic commit
    fs.writeFileSync(
      path.join(TARGET_DIR, 'LICENSE.md'),
      '# White Dragon Girl Character Assets\n\nOriginal character Live2D assets owned by the creator. Local studio build.\n',
      'utf8'
    );

    // Build side-by-side compare QA sheet (Original Master | Restacked 49 Parts)
    const compare = createEmpty(W * 2, H);
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        // Left: Master on dark checker
        const chk = ((x >> 4) + (y >> 4)) & 1 ? 36 : 48;
        const mi = (y * W + x) * 4;
        const ma = masterRgba.data[mi + 3] / 255;
        const li = (y * (W * 2) + x) * 4;
        compare.data[li] = Math.round(masterRgba.data[mi] * ma + chk * (1 - ma));
        compare.data[li + 1] = Math.round(masterRgba.data[mi + 1] * ma + chk * (1 - ma));
        compare.data[li + 2] = Math.round(masterRgba.data[mi + 2] * ma + chk * (1 - ma));
        compare.data[li + 3] = 255;
      }
    }
    const sanity = PNG.sync.read(fs.readFileSync(sanityPath));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const chk = ((x >> 4) + (y >> 4)) & 1 ? 36 : 48;
        const si = (y * W + x) * 4;
        const sa = sanity.data[si + 3] / 255;
        const ri = (y * (W * 2) + (W + x)) * 4;
        compare.data[ri] = Math.round(sanity.data[si] * sa + chk * (1 - sa));
        compare.data[ri + 1] = Math.round(sanity.data[si + 1] * sa + chk * (1 - sa));
        compare.data[ri + 2] = Math.round(sanity.data[si + 2] * sa + chk * (1 - sa));
        compare.data[ri + 3] = 255;
      }
    }
    fs.writeFileSync(path.join(QA_DIR, 'compare_master_vs_restack.png'), PNG.sync.write(compare));

    console.log(`\nSUCCESS! Packed ${rig.parts.length} pixel-aligned transparent PNG parts -> ${TARGET_DIR}`);
    console.log(`QA compare sheet saved -> ${path.join(QA_DIR, 'compare_master_vs_restack.png')}`);
  } catch (err) {
    writer.abort();
    throw err;
  }
}

main();
