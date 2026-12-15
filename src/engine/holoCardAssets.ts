/**
 * Procedural collectible Holo Card assets (backgrounds, UI frames, card back) and
 * local multi-layer card importer (compatible with LerSent001/holo-card & maobao-ai/banana3-25d-parallax).
 */

import type { HoloCardBgPreset, HoloCardFrameStyle } from '../types/live2d';
import {
  classifyImportedCardFiles,
  computeSubjectAutoFitRect,
  normalizeAssetFilename,
  sortParallaxLayerFiles,
  type AlphaBBox,
} from './holoCardMath';

export interface ImportedHoloCardBundle {
  name: string;
  kind: 'holo-pack' | 'parallax-layers' | 'single-background' | 'single-character';
  aspect: number;
  background: HTMLImageElement | HTMLCanvasElement | null;
  character: HTMLImageElement | HTMLCanvasElement | null;
  ui: HTMLImageElement | null;
  structure: HTMLImageElement | null;
  backDataUrl: string | null;
  /** Optional multi-layer parallax plates (`banana3-25d-parallax`) for depth-weighted background shifts. */
  parallaxLayers: Array<{ image: HTMLImageElement; z: number }>;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function seededRand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Scans a transparent RGBA image/canvas on a fast 256px grid to measure both its tight
 * non-transparent alpha bounding box and overall transparent pixel ratio.
 */
export function scanSubjectAlphaMetrics(
  source: HTMLCanvasElement | HTMLImageElement
): { bbox: AlphaBBox | null; transparentRatio: number } {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  if (srcW <= 0 || srcH <= 0) return { bbox: null, transparentRatio: 0 };

  const probeMax = 256;
  const scale = Math.min(1, probeMax / Math.max(srcW, srcH));
  const pw = Math.max(1, Math.round(srcW * scale));
  const ph = Math.max(1, Math.round(srcH * scale));
  const [, pctx] = makeCanvas(pw, ph);
  pctx.clearRect(0, 0, pw, ph);
  pctx.drawImage(source, 0, 0, pw, ph);
  const data = pctx.getImageData(0, 0, pw, ph).data;

  let minX = pw;
  let minY = ph;
  let maxX = -1;
  let maxY = -1;
  let transparentCount = 0;
  const total = pw * ph;

  for (let y = 0; y < ph; y++) {
    for (let x = 0; x < pw; x++) {
      const a = data[(y * pw + x) * 4 + 3];
      if (a < 200) transparentCount++;
      if (a > 18) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX < minX || maxY < minY) {
    return { bbox: null, transparentRatio: 1 };
  }

  const invX = srcW / pw;
  const invY = srcH / ph;
  return {
    transparentRatio: transparentCount / Math.max(1, total),
    bbox: {
      minX: Math.max(0, Math.floor(minX * invX)),
      minY: Math.max(0, Math.floor(minY * invY)),
      maxX: Math.min(srcW - 1, Math.ceil((maxX + 1) * invX) - 1),
      maxY: Math.min(srcH - 1, Math.ceil((maxY + 1) * invY) - 1),
      srcW,
      srcH,
    },
  };
}

/**
 * Reusable character normalization pipeline stage:
 * Takes ANY Live2D canvas render or external transparent character PNG, detects its tight alpha
 * silhouette, and outputs a standardized straight-RGBA card master (`1000 x Math.round(1000*aspect)`).
 */
export function normalizeSubjectToCardCanvas(
  source: HTMLCanvasElement | HTMLImageElement,
  aspect = 1.4,
  outW = 1000
): HTMLCanvasElement | null {
  const { bbox } = scanSubjectAlphaMetrics(source);
  if (!bbox) return null;
  const outH = Math.round(outW * Math.max(0.75, Math.min(2.0, aspect)));
  const rect = computeSubjectAutoFitRect(bbox, outW, outH);
  const [out, ctx] = makeCanvas(outW, outH);
  ctx.clearRect(0, 0, outW, outH);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(
    source,
    rect.sx,
    rect.sy,
    rect.sw,
    rect.sh,
    rect.dx,
    rect.dy,
    rect.dw,
    rect.dh
  );
  return out;
}

/**
 * Generates an oversized 2x-cropped card background (`1000x1400`) so `b = (p-.5)*.5+.5-view*.25`
 * has rich off-center stars, celestial rings, and scenery sliding smoothly as the card tilts.
 */
export function buildHoloBackgroundCanvas(preset: Exclude<HoloCardBgPreset, 'custom'>): HTMLCanvasElement {
  const W = 1000;
  const H = 1400;
  const [c, ctx] = makeCanvas(W, H);

  if (preset === 'crystal_clear') {
    const g = ctx.createLinearGradient(0, 0, W, H);
    g.addColorStop(0, 'rgba(224, 244, 255, 0.10)');
    g.addColorStop(0.5, 'rgba(186, 230, 253, 0.03)');
    g.addColorStop(1, 'rgba(240, 249, 255, 0.10)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
    return c;
  }

  if (preset === 'sakura_shrine') {
    const rand = seededRand(40412);
    const sky = ctx.createLinearGradient(0, 0, W * 0.4, H);
    sky.addColorStop(0, '#100c29');
    sky.addColorStop(0.35, '#251a4e');
    sky.addColorStop(0.68, '#3b245f');
    sky.addColorStop(1, '#121530');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Warm golden moon halo behind upper card
    const mx = W * 0.62;
    const my = H * 0.34;
    const halo = ctx.createRadialGradient(mx, my, 20, mx, my, 340);
    halo.addColorStop(0, 'rgba(255, 248, 220, 0.92)');
    halo.addColorStop(0.24, 'rgba(251, 191, 212, 0.42)');
    halo.addColorStop(0.55, 'rgba(167, 139, 250, 0.16)');
    halo.addColorStop(1, 'rgba(16, 12, 41, 0)');
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(mx, my, 340, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff9e6';
    ctx.beginPath();
    ctx.arc(mx, my, 88, 0, Math.PI * 2);
    ctx.fill();

    // Soft pink sakura clouds & petals scattered across the oversized canvas
    for (let i = 0; i < 64; i++) {
      const px = rand() * W;
      const py = rand() * H;
      const pr = 8 + rand() * 24;
      const g = ctx.createRadialGradient(px, py, 1, px, py, pr);
      g.addColorStop(0, `rgba(255, 224, 240, ${0.24 + rand() * 0.4})`);
      g.addColorStop(1, 'rgba(244, 114, 182, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, pr, 0, Math.PI * 2);
      ctx.fill();
    }

    // Distant twilight mountains + warm temple glow at lower third
    ctx.fillStyle = 'rgba(22, 16, 46, 0.85)';
    ctx.beginPath();
    ctx.moveTo(0, H);
    ctx.lineTo(0, H * 0.7);
    ctx.quadraticCurveTo(W * 0.25, H * 0.58, W * 0.52, H * 0.67);
    ctx.quadraticCurveTo(W * 0.78, H * 0.74, W, H * 0.62);
    ctx.lineTo(W, H);
    ctx.closePath();
    ctx.fill();

    // Stars
    for (let i = 0; i < 140; i++) {
      ctx.fillStyle = `rgba(255, 244, 228, ${0.25 + rand() * 0.7})`;
      ctx.beginPath();
      ctx.arc(rand() * W, rand() * H * 0.72, 1 + rand() * 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
    return c;
  }

  if (preset === 'cyber_holo') {
    const rand = seededRand(90210);
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#04091a');
    bg.addColorStop(0.45, '#0b1e42');
    bg.addColorStop(0.75, '#191445');
    bg.addColorStop(1, '#060c1f');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);

    // Dual neon atmosphere blooms
    const g1 = ctx.createRadialGradient(W * 0.3, H * 0.42, 20, W * 0.3, H * 0.42, 420);
    g1.addColorStop(0, 'rgba(56, 189, 248, 0.42)');
    g1.addColorStop(1, 'rgba(56, 189, 248, 0)');
    ctx.fillStyle = g1;
    ctx.fillRect(0, 0, W, H);

    const g2 = ctx.createRadialGradient(W * 0.72, H * 0.58, 20, W * 0.72, H * 0.58, 440);
    g2.addColorStop(0, 'rgba(232, 121, 249, 0.35)');
    g2.addColorStop(1, 'rgba(232, 121, 249, 0)');
    ctx.fillStyle = g2;
    ctx.fillRect(0, 0, W, H);

    // Perspective cyber grid lines
    ctx.strokeStyle = 'rgba(95, 211, 243, 0.16)';
    ctx.lineWidth = 1.5;
    for (let x = 0; x <= W; x += 48) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, H);
      ctx.stroke();
    }
    for (let y = 0; y <= H; y += 48) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(W, y);
      ctx.stroke();
    }

    // Concentric holographic telemetry rings behind center
    const cx = W * 0.5;
    const cy = H * 0.48;
    ctx.save();
    ctx.strokeStyle = 'rgba(95, 211, 243, 0.52)';
    ctx.lineWidth = 3;
    ctx.setLineDash([36, 16, 10, 14]);
    ctx.beginPath();
    ctx.arc(cx, cy, 240, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(232, 121, 249, 0.42)';
    ctx.lineWidth = 2;
    ctx.setLineDash([16, 20]);
    ctx.beginPath();
    ctx.arc(cx, cy, 310, 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();

    // Glowing data nodes
    for (let i = 0; i < 90; i++) {
      const nx = rand() * W;
      const ny = rand() * H;
      ctx.fillStyle = i % 2 === 0 ? 'rgba(125, 211, 252, 0.65)' : 'rgba(244, 114, 182, 0.55)';
      ctx.fillRect(nx, ny, 3 + rand() * 5, 3 + rand() * 5);
    }
    return c;
  }

  // Default: prism_cosmos (Starlit Glass / Astral Prism)
  const rand = seededRand(202612);
  const grad = ctx.createRadialGradient(W * 0.5, H * 0.44, 40, W * 0.5, H * 0.5, W * 0.95);
  grad.addColorStop(0, '#1e3570');
  grad.addColorStop(0.38, '#13204d');
  grad.addColorStop(0.72, '#0c1332');
  grad.addColorStop(1, '#060918');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);

  // Prismatic nebula clouds
  const clouds: Array<[number, number, number, string]> = [
    [W * 0.28, H * 0.34, 340, 'rgba(95, 211, 243, 0.28)'],
    [W * 0.74, H * 0.44, 360, 'rgba(167, 139, 250, 0.26)'],
    [W * 0.46, H * 0.7, 320, 'rgba(251, 191, 36, 0.16)'],
  ];
  for (const [x, y, r, col] of clouds) {
    const g = ctx.createRadialGradient(x, y, 10, x, y, r);
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }

  // Celestial astrolabe rings behind the character
  const cx = W * 0.5;
  const cy = H * 0.47;
  ctx.save();
  ctx.strokeStyle = 'rgba(246, 218, 134, 0.44)';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(cx, cy, 215, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(147, 197, 253, 0.34)';
  ctx.lineWidth = 1.6;
  ctx.setLineDash([12, 12]);
  ctx.beginPath();
  ctx.arc(cx, cy, 275, 0, Math.PI * 2);
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.strokeStyle = 'rgba(246, 218, 134, 0.26)';
  ctx.lineWidth = 1.4;
  ctx.beginPath();
  ctx.arc(cx, cy, 345, 0, Math.PI * 2);
  ctx.stroke();

  // Golden 8-point starburst behind character
  ctx.strokeStyle = 'rgba(255, 232, 163, 0.34)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 8; i++) {
    const ang = (i * Math.PI) / 4;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(ang) * 90, cy + Math.sin(ang) * 90);
    ctx.lineTo(cx + Math.cos(ang) * 345, cy + Math.sin(ang) * 345);
    ctx.stroke();
  }
  ctx.restore();

  // Starfield + crisp 4-point sparkles
  for (let i = 0; i < 180; i++) {
    const sx = rand() * W;
    const sy = rand() * H;
    const sr = 0.8 + rand() * 2.2;
    ctx.fillStyle =
      i % 4 === 0
        ? `rgba(254, 240, 138, ${0.35 + rand() * 0.65})`
        : `rgba(224, 242, 254, ${0.25 + rand() * 0.7})`;
    ctx.beginPath();
    ctx.arc(sx, sy, sr, 0, Math.PI * 2);
    ctx.fill();
  }

  return c;
}

/**
 * Generates the transparent collectible front UI plate (`uiTex`, 1000x1400) that moves
 * independently above the character at `u = p - view * 0.14 * max(depth, 0)` and occludes bloom.
 */
export function buildHoloUiFrameCanvas(
  style: HoloCardFrameStyle,
  characterName: string,
  subtitle: string,
  part: 'full' | 'border' | 'plaque' = 'full'
): HTMLCanvasElement {
  const W = 1000;
  const H = 1400;
  const [c, ctx] = makeCanvas(W, H);
  if (style === 'none') return c;
  const drawBorder = part === 'full' || part === 'border';
  const drawPlaque = part === 'full' || part === 'plaque';

  const drawRoundedRect = (x: number, y: number, w: number, h: number, r: number) => {
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
  };

  if (style === 'minimal') {
    if (drawBorder) {
      const g = ctx.createLinearGradient(0, 0, W, H);
      g.addColorStop(0, 'rgba(255, 255, 255, 0.78)');
      g.addColorStop(0.5, 'rgba(186, 230, 253, 0.55)');
      g.addColorStop(1, 'rgba(255, 255, 255, 0.78)');
      ctx.strokeStyle = g;
      ctx.lineWidth = 6;
      drawRoundedRect(26, 26, W - 52, H - 52, 34);
      ctx.stroke();
    }

    if (drawPlaque) {
      // Subtle bottom nameplate pill
      ctx.fillStyle = 'rgba(10, 14, 26, 0.68)';
      drawRoundedRect(64, H - 142, W - 128, 76, 22);
      ctx.fill();
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.lineWidth = 2;
      ctx.stroke();

      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 34px system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(characterName, 94, H - 104);

      ctx.fillStyle = 'rgba(186, 230, 253, 0.9)';
      ctx.font = '600 18px ui-monospace, SFMono-Regular, monospace';
      ctx.textAlign = 'right';
      ctx.fillText('LIVE2D · 3D', W - 94, H - 104);
      ctx.textAlign = 'left';
    }
    return c;
  }

  if (style === 'cyber') {
    const neon = ctx.createLinearGradient(0, 0, W, H);
    neon.addColorStop(0, '#5fd3f3');
    neon.addColorStop(0.5, '#818cf8');
    neon.addColorStop(1, '#f472b6');

    if (drawBorder) {
      ctx.strokeStyle = neon;
      ctx.lineWidth = 9;
      drawRoundedRect(22, 22, W - 44, H - 44, 36);
      ctx.stroke();

      ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
      ctx.lineWidth = 2;
      drawRoundedRect(38, 38, W - 76, H - 76, 26);
      ctx.stroke();

      // Top-left cyber tag badge
      ctx.fillStyle = 'rgba(8, 14, 30, 0.82)';
      drawRoundedRect(54, 54, 210, 52, 14);
      ctx.fill();
      ctx.strokeStyle = '#5fd3f3';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#7dd3fc';
      ctx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
      ctx.textBaseline = 'middle';
      ctx.fillText('HOLO // 01', 76, 80);

      // Top-right LIVE badge
      ctx.fillStyle = 'rgba(8, 14, 30, 0.82)';
      drawRoundedRect(W - 196, 54, 142, 52, 14);
      ctx.fill();
      ctx.strokeStyle = '#6ef24c';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.fillStyle = '#6ef24c';
      ctx.beginPath();
      ctx.arc(W - 166, 80, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 22px ui-monospace, SFMono-Regular, monospace';
      ctx.fillText('LIVE', W - 144, 81);
    }

    if (drawPlaque) {
      // Bottom cyber HUD bar
      ctx.fillStyle = 'rgba(8, 12, 28, 0.82)';
      drawRoundedRect(50, H - 188, W - 100, 128, 22);
      ctx.fill();
      ctx.strokeStyle = neon;
      ctx.lineWidth = 3;
      ctx.stroke();

      ctx.fillStyle = '#ffffff';
      ctx.font = '800 42px system-ui, -apple-system, sans-serif';
      ctx.textBaseline = 'middle';
      ctx.fillText(characterName, 82, H - 134);
      ctx.fillStyle = '#93c5fd';
      ctx.font = '500 22px system-ui, -apple-system, sans-serif';
      ctx.fillText(subtitle.slice(0, 34), 82, H - 90);
    }
    return c;
  }

  // Default: ssr (Collector's Gilded Frame / SSR Gold Foil Collectible Frame)
  const gold = ctx.createLinearGradient(0, 0, W, H);
  gold.addColorStop(0, '#fef08a');
  gold.addColorStop(0.28, '#d4af37');
  gold.addColorStop(0.55, '#fffbeb');
  gold.addColorStop(0.82, '#c89b3c');
  gold.addColorStop(1, '#fde68a');

  if (drawBorder) {
    // Outer metallic gold border
    ctx.strokeStyle = gold;
    ctx.lineWidth = 14;
    drawRoundedRect(20, 20, W - 40, H - 40, 38);
    ctx.stroke();

    // Inner concentric filigree hairline
    ctx.strokeStyle = 'rgba(254, 243, 199, 0.65)';
    ctx.lineWidth = 2.5;
    drawRoundedRect(40, 40, W - 80, H - 80, 26);
    ctx.stroke();

    // Corner diamond filigree ornaments
    const drawCornerDiamond = (cx: number, cy: number) => {
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = gold;
      ctx.fillRect(-10, -10, 20, 20);
      ctx.fillStyle = '#0f172a';
      ctx.fillRect(-5, -5, 10, 10);
      ctx.restore();
    };
    drawCornerDiamond(46, 46);
    drawCornerDiamond(W - 46, 46);
    drawCornerDiamond(46, H - 46);
    drawCornerDiamond(W - 46, H - 46);

    // Top-left SSR crest pill
    ctx.fillStyle = 'rgba(13, 19, 38, 0.84)';
    drawRoundedRect(58, 56, 152, 54, 27);
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.fillStyle = '#fde68a';
    ctx.font = '900 28px Georgia, "Times New Roman", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('SSR', 134, 84);

    // Top-right 5 gold stars
    ctx.fillStyle = '#fde68a';
    ctx.font = '700 26px system-ui, sans-serif';
    ctx.textAlign = 'right';
    ctx.fillText('★ ★ ★ ★ ★', W - 64, 84);
    ctx.textAlign = 'left';
  }

  if (drawPlaque) {
    // Bottom collector nameplate (translucent navy glass + gold filigree border)
    const plateGrad = ctx.createLinearGradient(56, H - 196, 56, H - 60);
    plateGrad.addColorStop(0, 'rgba(14, 22, 46, 0.78)');
    plateGrad.addColorStop(1, 'rgba(8, 12, 28, 0.92)');
    ctx.fillStyle = plateGrad;
    drawRoundedRect(56, H - 196, W - 112, 134, 24);
    ctx.fill();
    ctx.strokeStyle = gold;
    ctx.lineWidth = 3.5;
    ctx.stroke();

    // Gold horizontal divider inside nameplate
    ctx.fillStyle = 'rgba(253, 230, 138, 0.35)';
    ctx.fillRect(88, H - 116, W - 176, 1.5);

    ctx.fillStyle = '#fffbeb';
    ctx.font = '800 44px system-ui, -apple-system, sans-serif';
    ctx.textBaseline = 'middle';
    ctx.fillText(characterName, 88, H - 148);

    ctx.fillStyle = 'rgba(253, 230, 138, 0.9)';
    ctx.font = '600 21px system-ui, -apple-system, sans-serif';
    ctx.fillText(subtitle.slice(0, 34), 88, H - 88);

    ctx.fillStyle = 'rgba(186, 230, 253, 0.85)';
    ctx.font = '700 18px ui-monospace, SFMono-Regular, monospace';
    ctx.textAlign = 'right';
    ctx.fillText('LIVE2D HOLO', W - 88, H - 148);
    ctx.textAlign = 'left';
  }

  return c;
}

/**
 * Generates an ornate navy-and-gold celestial card back (180° flip face) as a PNG data URL.
 */
export function buildHoloCardBackDataUrl(title = 'LIVE2D STUDIO'): string {
  const W = 700;
  const H = 980;
  const [c, ctx] = makeCanvas(W, H);

  const bg = ctx.createRadialGradient(W * 0.5, H * 0.5, 40, W * 0.5, H * 0.5, H * 0.72);
  bg.addColorStop(0, '#182b68');
  bg.addColorStop(0.55, '#0e1940');
  bg.addColorStop(1, '#070c22');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, W, H);

  const gold = ctx.createLinearGradient(0, 0, W, H);
  gold.addColorStop(0, '#fef08a');
  gold.addColorStop(0.35, '#d4af37');
  gold.addColorStop(0.68, '#fffbeb');
  gold.addColorStop(1, '#b8860b');

  // Subtle geometric diamond lattice background
  ctx.strokeStyle = 'rgba(212, 175, 55, 0.08)';
  ctx.lineWidth = 1;
  for (let i = -H; i < W + H; i += 36) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i + H, H);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i - H, H);
    ctx.stroke();
  }

  // Triple concentric gilded borders
  ctx.strokeStyle = gold;
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.roundRect(24, 24, W - 48, H - 48, 30);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.roundRect(42, 42, W - 84, H - 84, 20);
  ctx.stroke();

  // Central celestial emblem
  const cx = W * 0.5;
  const cy = H * 0.5;
  ctx.save();
  ctx.translate(cx, cy);

  ctx.strokeStyle = gold;
  ctx.lineWidth = 3.5;
  ctx.beginPath();
  ctx.arc(0, 0, 168, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = 'rgba(253, 230, 138, 0.5)';
  ctx.lineWidth = 1.8;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 198, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);

  // 8-point gilded compass star
  for (let i = 0; i < 8; i++) {
    ctx.save();
    ctx.rotate((i * Math.PI) / 4);
    const len = i % 2 === 0 ? 156 : 108;
    const wid = i % 2 === 0 ? 18 : 11;
    ctx.fillStyle = i % 2 === 0 ? gold : 'rgba(253, 230, 138, 0.65)';
    ctx.beginPath();
    ctx.moveTo(0, -len);
    ctx.lineTo(wid, 0);
    ctx.lineTo(0, len);
    ctx.lineTo(-wid, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Center jewel
  const gem = ctx.createRadialGradient(-8, -8, 4, 0, 0, 38);
  gem.addColorStop(0, '#e0f2fe');
  gem.addColorStop(0.55, '#38bdf8');
  gem.addColorStop(1, '#1d4ed8');
  ctx.fillStyle = gem;
  ctx.beginPath();
  ctx.arc(0, 0, 36, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = gold;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.restore();

  // Top & bottom subtle typography
  ctx.fillStyle = 'rgba(253, 230, 138, 0.85)';
  ctx.font = '700 20px Georgia, "Times New Roman", serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('✦  ' + title.toUpperCase() + '  ✦', cx, 118);
  ctx.fillText('✦  HOLOGRAPHIC EDITION  ✦', cx, H - 118);

  return c.toDataURL('image/png');
}

function loadImageUrl(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Failed to decode imported image'));
    img.src = url;
  });
}

/**
 * Imports local files from either:
 * 1. `LerSent001/holo-card` (4 layers: `character`, `background`, `ui`, `structure`, optional `back`/`manifest.json`)
 * 2. `maobao-ai/banana3-25d-parallax` (`scene_config.json` + `L1..LN.png` multi-layer depth stack)
 * 3. A single custom card background image.
 */
export async function importHoloCardFiles(files: readonly File[]): Promise<ImportedHoloCardBundle> {
  if (files.length === 0) throw new Error('NO_FILES');

  const pathMap = new Map<string, File>();
  const rawPaths: string[] = [];
  for (const f of files) {
    const rel = (f as File & { webkitRelativePath?: string }).webkitRelativePath || f.name;
    pathMap.set(rel, f);
    rawPaths.push(rel);
  }

  const classified = classifyImportedCardFiles(rawPaths);
  const objectUrls: string[] = [];

  const loadByPath = async (rawPath: string | undefined): Promise<HTMLImageElement | null> => {
    if (!rawPath) return null;
    const f = pathMap.get(rawPath);
    if (!f) return null;
    const url = URL.createObjectURL(f);
    objectUrls.push(url);
    return loadImageUrl(url);
  };

  try {
    let name = 'Custom Card';
    const firstRel = rawPaths[0] || '';
    const folder = firstRel.split('/').filter(Boolean)[0];
    if (folder && !folder.includes('.')) name = folder;

    if (classified.manifest) {
      const mf = pathMap.get(classified.manifest);
      if (mf) {
        try {
          const parsed = JSON.parse(await mf.text()) as { name?: string };
          if (typeof parsed.name === 'string' && parsed.name.trim()) name = parsed.name.trim();
        } catch {
          // ignore non-critical manifest parse errors
        }
      }
    }

    if (classified.kind === 'holo-pack') {
      const [character, background, ui, structure] = await Promise.all([
        loadByPath(classified.character),
        loadByPath(classified.background),
        loadByPath(classified.ui),
        loadByPath(classified.structure),
      ]);
      let backDataUrl: string | null = null;
      if (classified.back) {
        const bf = pathMap.get(classified.back);
        if (bf) {
          backDataUrl = URL.createObjectURL(bf);
          objectUrls.push(backDataUrl);
        }
      }
      const refImg = character ?? background ?? ui;
      if (!refImg) throw new Error('NO_VALID_IMAGES');
      const aspect = refImg.naturalWidth > 0 ? refImg.naturalHeight / refImg.naturalWidth : 1.4;

      return {
        name,
        kind: 'holo-pack',
        aspect: Math.max(0.75, Math.min(2.0, aspect)),
        background,
        character,
        ui,
        structure,
        backDataUrl,
        parallaxLayers: [],
        dispose: () => {
          for (const u of objectUrls) URL.revokeObjectURL(u);
        },
      };
    }

    if (classified.kind === 'parallax-layers') {
      let zByBase = new Map<string, number>();
      let orderedNames = classified.parallaxLayers;
      if (classified.sceneConfig) {
        const cf = pathMap.get(classified.sceneConfig);
        if (cf) {
          try {
            const parsed = JSON.parse(await cf.text()) as {
              name?: string;
              layers?: Array<{ file?: string; z?: number }>;
            };
            if (typeof parsed.name === 'string' && parsed.name.trim()) name = parsed.name.trim();
            if (Array.isArray(parsed.layers) && parsed.layers.length > 0) {
              const byBase = new Map<string, string>();
              for (const p of classified.parallaxLayers) {
                byBase.set(normalizeAssetFilename(p).toLowerCase(), p);
              }
              const nextOrder: string[] = [];
              for (const item of parsed.layers) {
                if (typeof item.file !== 'string') continue;
                const base = normalizeAssetFilename(item.file).toLowerCase();
                const hit = byBase.get(base);
                if (hit) {
                  nextOrder.push(hit);
                  if (typeof item.z === 'number' && Number.isFinite(item.z)) {
                    zByBase.set(base, item.z);
                  }
                }
              }
              if (nextOrder.length > 0) orderedNames = nextOrder;
            }
          } catch {
            // fall back to natural sorted order
          }
        }
      }

      orderedNames = orderedNames.length > 0 ? orderedNames : sortParallaxLayerFiles(rawPaths);
      const loadedLayers: Array<{ image: HTMLImageElement; z: number }> = [];
      for (let i = 0; i < orderedNames.length; i++) {
        const img = await loadByPath(orderedNames[i]);
        if (!img) continue;
        const base = normalizeAssetFilename(orderedNames[i]).toLowerCase();
        const fallbackZ = Math.round(2400 - (i / Math.max(1, orderedNames.length - 1)) * 1600);
        loadedLayers.push({ image: img, z: zByBase.get(base) ?? fallbackZ });
      }
      if (loadedLayers.length === 0) throw new Error('NO_VALID_IMAGES');

      // Also build a clean composited fallback plate for offline HTML export
      const first = loadedLayers[0].image;
      const [comp, compCtx] = makeCanvas(
        Math.min(1200, first.naturalWidth || 1000),
        Math.min(1680, first.naturalHeight || 1400)
      );
      for (const layer of loadedLayers) {
        compCtx.drawImage(layer.image, 0, 0, comp.width, comp.height);
      }

      return {
        name,
        kind: 'parallax-layers',
        aspect: 1.4,
        background: comp,
        character: null,
        ui: null,
        structure: null,
        backDataUrl: null,
        parallaxLayers: loadedLayers,
        dispose: () => {
          for (const u of objectUrls) URL.revokeObjectURL(u);
        },
      };
    }

    // Single image: auto-detect transparent Live2D/OC character cutout vs opaque backdrop
    const singleImg = await loadByPath(classified.background);
    if (!singleImg) throw new Error('NO_VALID_IMAGES');
    const cleanName = normalizeAssetFilename(classified.background || 'Custom').replace(/\.[^.]+$/, '');
    const { transparentRatio } = scanSubjectAlphaMetrics(singleImg);
    if (transparentRatio > 0.05) {
      const normalizedChar = normalizeSubjectToCardCanvas(singleImg, 1.4, 1000) ?? singleImg;
      return {
        name: cleanName,
        kind: 'single-character',
        aspect: 1.4,
        background: null,
        character: normalizedChar,
        ui: null,
        structure: null,
        backDataUrl: null,
        parallaxLayers: [],
        dispose: () => {
          for (const u of objectUrls) URL.revokeObjectURL(u);
        },
      };
    }
    return {
      name: cleanName,
      kind: 'single-background',
      aspect: 1.4,
      background: singleImg,
      character: null,
      ui: null,
      structure: null,
      backDataUrl: null,
      parallaxLayers: [],
      dispose: () => {
        for (const u of objectUrls) URL.revokeObjectURL(u);
      },
    };
  } catch (err) {
    for (const u of objectUrls) URL.revokeObjectURL(u);
    throw err;
  }
}
