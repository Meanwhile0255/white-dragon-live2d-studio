import fs from 'fs';
import path from 'path';
import { PNG } from 'pngjs';

export function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v;
}

export function smoothstep(e0, e1, x) {
  const t = clamp((x - e0) / (e1 - e0 || 1e-6), 0, 1);
  return t * t * (3 - 2 * t);
}

export function interpPiecewise(y, pts) {
  if (y <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (y <= pts[i][0]) {
      const t = (y - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0]);
      return pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t;
    }
  }
  return pts[pts.length - 1][1];
}

export function createEmpty(w, h) {
  const p = new PNG({ width: w, height: h });
  p.data.fill(0);
  return p;
}

const JPEG_SIGNATURE = [0xff, 0xd8, 0xff];

/** True when the buffer is JPEG data, whatever its file extension says. */
export function isJpegBuffer(buf) {
  return buf.length >= 3 && JPEG_SIGNATURE.every((b, i) => buf[i] === b);
}

export function loadRequiredPng(dir, filename, expectedW, expectedH) {
  const full = path.join(dir, filename);
  if (!fs.existsSync(full)) {
    throw new Error(`Missing required source sheet: ${full}`);
  }
  const buf = fs.readFileSync(full);
  if (isJpegBuffer(buf)) {
    throw new Error(
      `${filename} is JPEG data (no alpha channel, 4:2:0 chroma smear). Regenerate it with the Nano Banana 3 ` +
        'transparent-PNG prompt (see nb3-part-decomposition.md), or convert a #00FF00 sheet to PNG before keying.'
    );
  }
  const png = PNG.sync.read(buf);
  if (expectedW && expectedH && (png.width !== expectedW || png.height !== expectedH)) {
    throw new Error(`Expected ${expectedW}x${expectedH} for ${filename}, got ${png.width}x${png.height}`);
  }
  return png;
}

/**
 * Validate all required source files BEFORE touching any output directory.
 * Guarantees idempotent, non-destructive runs (P0 fix: never delete published parts on missing input).
 */
export function assertSourcesExist(srcDir, requiredFiles) {
  const missing = requiredFiles.filter((f) => !fs.existsSync(path.join(srcDir, f)));
  if (missing.length > 0) {
    throw new Error(
      `Source directory "${srcDir}" is missing ${missing.length} required sheet(s): ${missing.join(', ')}. Existing published assets were NOT modified.`
    );
  }
}

/**
 * Tight bounding box of pixels whose alpha is above `threshold`, or null when the sheet is empty.
 * Use it to compare a layer sheet against the master sheet before rigging.
 */
export function alphaBounds(png, threshold = 6) {
  const { width: W, height: H, data } = png;
  let minX = W, minY = H, maxX = -1, maxY = -1;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      if (data[(y * W + x) * 4 + 3] > threshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  return maxX < minX ? null : { minX, minY, maxX, maxY };
}

/**
 * True when the sheet carries real transparency: at least `minTransparentRatio` of its pixels
 * have alpha 0. pngjs decodes RGB PNGs with alpha 255 everywhere, so those return false.
 */
export function hasNativeAlpha(src, { minTransparentRatio = 0.01 } = {}) {
  const NPX = src.width * src.height;
  if (!NPX) return false;
  let transparent = 0;
  for (let i = 3; i < src.data.length; i += 4) {
    if (src.data[i] === 0) transparent++;
  }
  return transparent / NPX >= minTransparentRatio;
}

/**
 * True when an opaque sheet has a painted grey/white checkerboard instead of real alpha,
 * the usual failure when a prompt says "transparent" and the model draws the editor grid.
 * Looks at the outer border: it must be almost all light neutral pixels in two distinct tones.
 */
export function detectFakeCheckerboard(src) {
  const { width: W, height: H, data } = src;
  if (W < 8 || H < 8) return false;
  let total = 0, neutral = 0, light = 0, mid = 0, transitions = 0;
  let prevTone = -1;
  const visit = (x, y) => {
    const i = (y * W + x) * 4;
    if (data[i + 3] < 250) return;
    total++;
    const r = data[i], g = data[i + 1], b = data[i + 2];
    const hi = Math.max(r, g, b), lo = Math.min(r, g, b);
    if (hi - lo > 12 || lo < 150) { prevTone = -1; return; }
    neutral++;
    const tone = lo >= 244 ? 1 : 0;
    if (tone) light++; else mid++;
    if (prevTone !== -1 && tone !== prevTone) transitions++;
    prevTone = tone;
  };
  for (let x = 0; x < W; x++) visit(x, 0);
  prevTone = -1;
  for (let x = 0; x < W; x++) visit(x, H - 1);
  prevTone = -1;
  for (let y = 0; y < H; y++) visit(0, y);
  prevTone = -1;
  for (let y = 0; y < H; y++) visit(W - 1, y);
  if (total === 0) return false;
  return (
    neutral / total >= 0.9 &&
    light / total >= 0.2 &&
    mid / total >= 0.2 &&
    transitions >= 8
  );
}

/**
 * Pure Chroma-Green Key (#00FF00) with smooth anti-aliased alpha, green despill, and
 * edge decontamination for JPEG 4:2:0 sheets.
 *
 * Pass 1 keys clear background and gives anti-aliased pixels a soft alpha.
 * Pass 2 measures the distance (up to 3px) from the keyed background, so it also reaches
 * the pixels that JPEG 4:2:0 chroma subsampling smears into lineart (dark olive, dark teal).
 * Pass 3 estimates the local foreground color from pixels further inside, unmixes each edge
 * pixel against it and the measured key color (green share becomes transparency, green removed),
 * then despills whatever green tint is left, strongest next to the background.
 */
export function chromaKeyGreen(src) {
  const W = src.width;
  const H = src.height;
  const NPX = W * H;
  const out = createEmpty(W, H);
  const keyMask = new Uint8Array(NPX);
  let keyR = 0, keyG = 0, keyB = 0, keyN = 0;

  for (let p = 0; p < NPX; p++) {
    const i = p * 4;
    let r = src.data[i];
    let g = src.data[i + 1];
    let b = src.data[i + 2];
    const maxRB = r > b ? r : b;
    const greenness = g - maxRB;
    if (greenness >= 58 && g >= 135) {
      keyMask[p] = 1;
      keyR += r; keyG += g; keyB += b; keyN++;
      continue;
    }
    let a = 255;
    if (greenness > 14 && g > 70) {
      const k = smoothstep(14, 58, greenness);
      a = Math.round(255 * (1 - k));
      if (a <= 4) {
        keyMask[p] = 1;
        continue;
      }
      const limitG = Math.min(g, Math.round(maxRB * 0.98 + 4));
      g = Math.round(g * (1 - k * 0.92) + limitG * (k * 0.92));
      if (a < 235) {
        const af = a / 255;
        g = clamp(Math.round((g - 255 * (1 - af) * 0.55) / Math.max(0.25, af)), 0, maxRB + 6);
      }
    }
    out.data[i] = r;
    out.data[i + 1] = g;
    out.data[i + 2] = b;
    out.data[i + 3] = a;
  }

  // Chebyshev distance from keyed background, capped at EDGE_RING (0 = background, 255 = far).
  const EDGE_RING = 3;
  const dist = new Uint8Array(NPX).fill(255);
  let frontier = [];
  for (let p = 0; p < NPX; p++) {
    if (keyMask[p]) {
      dist[p] = 0;
      frontier.push(p);
    }
  }
  for (let d = 1; d <= EDGE_RING && frontier.length; d++) {
    const next = [];
    for (const p of frontier) {
      const x = p % W;
      const y = (p - x) / W;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx;
          if (dist[q] === 255) {
            dist[q] = d;
            next.push(q);
          }
        }
      }
    }
    frontier = next;
  }

  const kR = keyN ? keyR / keyN : 0;
  const kG = keyN ? keyG / keyN : 255;
  const kB = keyN ? keyB / keyN : 0;
  const DESPILL_KEEP = [0, 0.25, 0.5, 0.75];
  const FG_RADIUS = EDGE_RING + 2;

  for (let p = 0; p < NPX; p++) {
    const d = dist[p];
    if (d === 0 || d > EDGE_RING) continue;
    const i = p * 4;
    let a = out.data[i + 3];
    if (a === 0) continue;
    let r = out.data[i];
    let g = out.data[i + 1];
    let b = out.data[i + 2];

    // JPEG fringe: the edge pixel is a mix of the local foreground F and the key K.
    // Estimate F from untouched pixels further inside, project C onto the K→F line to get
    // the green share, and turn that share into transparency. This catches mixes the
    // greenness test misses, such as blue lineart + green = dark teal (g < b).
    if (d <= 2) {
      const x = p % W;
      const y = (p - x) / W;
      let fr = 0, fg = 0, fb = 0, fn = 0;
      for (let dy = -FG_RADIUS; dy <= FG_RADIUS; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= H) continue;
        for (let dx = -FG_RADIUS; dx <= FG_RADIUS; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= W) continue;
          const q = yy * W + xx;
          if (dist[q] !== 255 || out.data[q * 4 + 3] !== 255) continue;
          fr += out.data[q * 4];
          fg += out.data[q * 4 + 1];
          fb += out.data[q * 4 + 2];
          fn++;
        }
      }
      if (fn) {
        fr /= fn; fg /= fn; fb /= fn;
        const vr = fr - kR, vg = fg - kG, vb = fb - kB;
        const len2 = vr * vr + vg * vg + vb * vb;
        if (len2 > 60 * 60) {
          const cr = r - kR, cg = g - kG, cb = b - kB;
          const t = (cr * vr + cg * vg + cb * vb) / len2;
          const er = cr - t * vr, eg = cg - t * vg, eb = cb - t * vb;
          const residual = Math.sqrt(er * er + eg * eg + eb * eb);
          // Only trust the projection when C really lies near the K→F line.
          if (t < 0.97 && residual < 0.35 * Math.sqrt(len2) + 12) {
            const af = clamp(t, 0, 1);
            const na = Math.round(255 * af);
            if (na < a) {
              a = na;
              if (af > 0.02) {
                r = clamp(Math.round((r - (1 - af) * kR) / af), 0, 255);
                g = clamp(Math.round((g - (1 - af) * kG) / af), 0, 255);
                b = clamp(Math.round((b - (1 - af) * kB) / af), 0, 255);
              }
            }
          }
        }
      }
    }

    const maxRB = r > b ? r : b;
    if (g > maxRB + 4) {
      g = Math.round(maxRB + (g - maxRB) * DESPILL_KEEP[d]);
    }
    out.data[i] = r;
    out.data[i + 1] = g;
    out.data[i + 2] = b;
    out.data[i + 3] = a;
  }
  return out;
}

/**
 * Turn one Nano Banana 3 layer sheet into an RGBA layer.
 *
 * mode 'auto' (default): sheets with real alpha pass through untouched (a copy, never re-keyed);
 *   opaque sheets go through chromaKeyGreen. A painted checkerboard throws, because keying it
 *   would bake the grid into the part.
 * mode 'native': require real alpha, throw otherwise.
 * mode 'chroma': always chroma-key (the previous behaviour).
 */
export function extractLayerAlpha(src, { mode = 'auto', minTransparentRatio = 0.01, label = 'sheet' } = {}) {
  if (mode === 'chroma') return chromaKeyGreen(src);
  if (hasNativeAlpha(src, { minTransparentRatio })) {
    const out = new PNG({ width: src.width, height: src.height });
    src.data.copy(out.data);
    return out;
  }
  if (detectFakeCheckerboard(src)) {
    throw new Error(
      `${label} has a painted checkerboard instead of real transparency. Regenerate it with the ` +
        '"true alpha channel, no checkerboard grid" prompt, or fall back to a #00FF00 sheet.'
    );
  }
  if (mode === 'native') {
    throw new Error(`${label} has no native alpha (fewer than ${minTransparentRatio * 100}% transparent pixels).`);
  }
  return chromaKeyGreen(src);
}

/**
 * Atomic pack writer: stages parts, avatar, and schema:2 rig.json into a temporary directory,
 * verifies every referenced PNG exists, and swaps into targetDir atomically.
 */
export function createAtomicPackWriter(targetDir, packId, width, height) {
  const parentDir = path.dirname(targetDir);
  fs.mkdirSync(parentDir, { recursive: true });
  const stageDir = path.join(parentDir, `.${packId}.staging.${process.pid}.${Date.now()}`);
  const stagePartsDir = path.join(stageDir, 'parts');
  fs.mkdirSync(stagePartsDir, { recursive: true });

  const partsMeta = [];
  const compositePng = createEmpty(width, height);
  let nextZ = 0;

  function cropAndSave(png, id, pad = 2) {
    let { minX, minY, maxX, maxY } = alphaBounds(png, 6) ?? { minX: 0, minY: 0, maxX: -1, maxY: -1 };
    if (maxX < minX || maxY < minY) {
      minX = Math.floor(width / 2) - 1;
      minY = Math.floor(height / 4) - 1;
      maxX = minX + 3;
      maxY = minY + 3;
    }
    const x0 = Math.max(0, minX - pad);
    const y0 = Math.max(0, minY - pad);
    const x1 = Math.min(width - 1, maxX + pad);
    const y1 = Math.min(height - 1, maxY + pad);
    const cw = Math.max(2, x1 - x0 + 1);
    const ch = Math.max(2, y1 - y0 + 1);
    const cropped = new PNG({ width: cw, height: ch });
    for (let y = 0; y < ch; y++) {
      for (let x = 0; x < cw; x++) {
        const si = ((y0 + y) * width + (x0 + x)) * 4;
        const di = (y * cw + x) * 4;
        cropped.data[di] = png.data[si];
        cropped.data[di + 1] = png.data[si + 1];
        cropped.data[di + 2] = png.data[si + 2];
        cropped.data[di + 3] = png.data[si + 3];
      }
    }
    fs.writeFileSync(path.join(stagePartsDir, `${id}.png`), PNG.sync.write(cropped));
    return { x: x0, y: y0, w: cw, h: ch };
  }

  function registerPart({
    id, name, nameZh, group, png, pivotPx, meshCols = 8, meshRows = 8,
    clipBy, grip, opacity = 1, visible = true, includeInSanity = true,
  }) {
    const bounds = cropAndSave(png, id, 2);
    const meta = {
      id,
      name,
      nameZh,
      group,
      zIndex: nextZ++,
      pivot: [Number(pivotPx[0].toFixed(2)), Number(pivotPx[1].toFixed(2))],
      meshCols,
      meshRows,
      src: `./characters/${packId}/parts/${id}.png`,
      bounds,
      visible,
      opacity,
    };
    if (clipBy) meta.clipBy = clipBy;
    if (grip) meta.grip = { part: grip.part, at: [Number(grip.at[0].toFixed(2)), Number(grip.at[1].toFixed(2))] };
    partsMeta.push(meta);
    if (includeInSanity && visible && opacity > 0) {
      for (let i = 0; i < width * height * 4; i += 4) {
        const sa = (png.data[i + 3] / 255) * opacity;
        if (sa <= 0.001) continue;
        const da = compositePng.data[i + 3] / 255;
        const oa = sa + da * (1 - sa);
        compositePng.data[i] = Math.round((png.data[i] * sa + compositePng.data[i] * da * (1 - sa)) / oa);
        compositePng.data[i + 1] = Math.round((png.data[i + 1] * sa + compositePng.data[i + 1] * da * (1 - sa)) / oa);
        compositePng.data[i + 2] = Math.round((png.data[i + 2] * sa + compositePng.data[i + 2] * da * (1 - sa)) / oa);
        compositePng.data[i + 3] = Math.round(oa * 255);
      }
    }
  }

  function writeAvatar(avatarPng) {
    fs.writeFileSync(path.join(stageDir, 'avatar.png'), PNG.sync.write(avatarPng));
  }

  function commit(manifestHeader, sanityOutPath = null) {
    const sortedParts = [...partsMeta].sort((a, b) => a.zIndex - b.zIndex);
    const rig = {
      schema: 2,
      ...manifestHeader,
      canvasWidth: width,
      canvasHeight: height,
      parts: sortedParts,
    };
    fs.writeFileSync(path.join(stageDir, 'rig.json'), JSON.stringify(rig, null, 2));

    // Verify all parts exist before swapping
    for (const p of sortedParts) {
      const f = path.join(stagePartsDir, `${p.id}.png`);
      if (!fs.existsSync(f)) throw new Error(`Staging verification failed: missing ${f}`);
    }

    if (fs.existsSync(targetDir)) {
      const backupDir = path.join(parentDir, `.${packId}.backup.${process.pid}.${Date.now()}`);
      fs.renameSync(targetDir, backupDir);
      try {
        fs.renameSync(stageDir, targetDir);
      } catch (err) {
        fs.renameSync(backupDir, targetDir);
        throw err;
      }
      fs.rmSync(backupDir, { recursive: true, force: true });
    } else {
      fs.renameSync(stageDir, targetDir);
    }

    if (sanityOutPath) {
      fs.writeFileSync(sanityOutPath, PNG.sync.write(compositePng));
    }
    return rig;
  }

  function abort() {
    if (fs.existsSync(stageDir)) {
      fs.rmSync(stageDir, { recursive: true, force: true });
    }
  }

  return { registerPart, writeAvatar, commit, abort };
}
