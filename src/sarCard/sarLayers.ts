// Splits a SAR card into the five holo-card-3d layers. The default face is LangCore (live Live2D head);
// a workshop face can swap in its own background, frame, static character and plate text.
// Design space: a 1000x1400 card artwork. Card space: the card rectangle 88,110 824x1174.
// Character texture: the design plus a margin (PX, PY) so the swinging arm never meets its border.
import type { Live2DWebGLRenderer } from '../engine/webglRenderer';
import { createDefaultParams, type ParamValues, type RenderOptions, type RigManifest } from '../types/live2d.ts';
import type { SarFit } from './sarPresets';

const X0 = 88, Y0 = 110, CW = 824, CH = 1174;
const PX = 100, PY = 50, AW = 1200, AH = 1500, MW = AW / 2, MH = AH / 2;
const OUTER = 'M146 110 H854 L912 168 V1226 L854 1284 H146 L88 1226 V168Z';
const INNER = 'M158 138H842L884 180V1209L840 1254H160L116 1209V180Z';
const { cos, sin, PI, exp, min, max } = Math;
const T = PI * 2;

type Ctx = CanvasRenderingContext2D;
type Quad = [number, number, number, number];

function makeCanvas(w: number, h: number, read = false): [HTMLCanvasElement, Ctx] {
  const k = document.createElement('canvas');
  k.width = w;
  k.height = h;
  const ctx = k.getContext('2d', read ? { willReadFrequently: true } : undefined);
  if (!ctx) throw new Error('2D canvas unavailable');
  return [k, ctx];
}

function painter(c: Ctx) {
  const grad = (x: number, y: number, X: number, Y: number, colors: string[]) => {
    const g = c.createLinearGradient(x, y, X, Y);
    colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
    return g;
  };
  const path = (p: string, fill?: string | CanvasGradient | null, line?: string | CanvasGradient | null, w = 1) => {
    const q = new Path2D(p);
    if (fill) {
      c.fillStyle = fill;
      c.fill(q);
    }
    if (line) {
      c.lineWidth = w;
      c.strokeStyle = line;
      c.stroke(q);
    }
    return q;
  };
  const text = (s: string, x: number, y: number, sz: number, fill: string, bold = 800, font = 'Arial', italic = false, maxW = Infinity) => {
    c.save();
    c.translate(x, y);
    if (italic) c.transform(1, 0, -0.15, 1, 0, 0);
    c.font = `${bold} ${sz}px ${font}`;
    const w = c.measureText(s).width;
    if (w > maxW) c.font = `${bold} ${Math.floor((sz * maxW) / w)}px ${font}`;
    c.fillStyle = fill;
    c.fillText(s, 0, 0);
    c.restore();
  };
  const star = (x: number, y: number, s: number, a = 1, col = '#eeffff') => {
    c.save();
    c.translate(x, y);
    c.scale(s, s);
    c.globalAlpha *= a;
    path('M0 -1 Q.09 -.1 .72 0 Q.09 .08 0 1 Q-.09 .08 -.72 0 Q-.09 -.1 0 -1', col);
    c.restore();
  };
  const prism = (x: number, y: number, w: number, h: number) =>
    grad(x, y, x + w, y + h, ['#7b9fff', '#cefaff', '#8dffee', '#f7f6ff', '#b5a1fd', '#73dbff', '#fdf1ff', '#f7c9fc', '#7afff3', '#f6ffff', '#75acff']);
  // Name plate (drawn over the character).
  const plate = (title: string, rarity: string) => {
    const foil = prism(-130, 930, 1100, 430);
    path('M89 1082L158 1151H270L314 1107H650L688 1069H852L910 1011V1227L854 1283H146L89 1227Z', foil, '#efffff', 3);
    path('M102 1113L152 1163H275L320 1118H654L692 1080H857L898 1039V1220L848 1270H152L102 1220Z', grad(230, 1290, 699, 1079, ['#122c78', '#0a1840', '#040f31', '#1b3c95']));
    path('M120 1163L164 1207H212L286 1133H627L664 1170H877V1206L832 1251H168L120 1203Z', grad(200, 1248, 760, 1150, ['#073899', '#102461', '#0f1b47']), '#8acffc', 2);
    path('M644 1138L700 1089H861L799 1154H663Z', foil);
    text(rarity, 690, 1140, 49, '#102352', 1000, 'Arial', true, 118);
    text(title, 296, 1228, 78, '#f6fdff', 900, '"Microsoft YaHei",sans-serif', true, 258);
    text('L A N G C O R E', 565, 1201, 17, '#9bf6ff', 800);
    text('Nº   0 0 1    /    0 1 2', 566, 1231, 14, '#c5dfff', 700);
    for (let i = 0; i < 3; i++) star(199 + 28 * i, 1225, 14 - i, 1, i ? '#8affff' : '#edff8f');
    for (let i = 0; i < 4; i++) path('M' + (746 + i * 20) + ' 1229l22 -39h12l-22 39Z', i === 0 ? '#aaff45' : foil);
    star(860, 1141, 24, 0.96);
    star(642, 1124, 18, 0.97);
    c.save();
    c.translate(155, 211);
    c.scale(0.66, 0.66);
    path('M0 80L46 0H69L36 55L50 80ZM70 16L83 16L121 80H99L77 42L64 61L76 80H55L43 59Z', foil);
    path('M65 62L76 80H87L71 52Z', '#c2ff44');
    c.restore();
  };
  return { grad, path, prism, plate };
}

/**
 * Renders the nameplate occlusion mask into `pc` at map resolution (`MW x MH`) in character space.
 * Saves/restores `pc` around custom-frame clipping so subsequent default-frame renders are not
 * clipped to the lower 21% strip.
 */
export function renderPlateMask(
  pc: Ctx,
  frame: HTMLImageElement | null,
  title: string,
  rarity: string
): ImageData['data'] {
  pc.setTransform(1, 0, 0, 1, 0, 0);
  pc.clearRect(0, 0, MW, MH);
  pc.save();
  try {
    pc.scale(0.5, 0.5);
    pc.translate(PX, PY);
    if (frame) {
      pc.beginPath();
      pc.rect(X0, Y0 + CH * 0.79, CW, CH * 0.21);
      pc.clip();
      pc.drawImage(frame, X0, Y0, CW, CH);
    } else {
      painter(pc).plate(title, rarity);
    }
  } finally {
    pc.restore();
  }
  return pc.getImageData(0, 0, MW, MH).data;
}

export interface SarLayers {
  bg: HTMLCanvasElement;
  fg: HTMLCanvasElement;
  spec: HTMLCanvasElement;
  aspect: number;
  charRect: Quad;
  glints: Quad[];
  /** fresh is false when the character did not change since the last call (static workshop art). */
  paintChar(u: number, mx: number, my: number, wink: number, motion: number): { char: HTMLCanvasElement; map: HTMLCanvasElement; fresh: boolean };
  faceBox(): Quad;
  /** True while a static workshop character replaces the live LangCore (no arm swing, no face lock). */
  readonly isStatic: boolean;
  /** Rebuilds bg / fg / spec (and the character) for a face; upload all three again afterwards. */
  setFace(face: LoadedFace): void;
  /** Moves / scales a static character without rebuilding the frame. */
  setFit(fit: SarFit): void;
  /** Updates whether 9-axis head deformation is enabled for the live head renderer. */
  setHead9AxisEnabled(enabled: boolean): void;
}

export interface LoadedFace {
  title: string;
  rarity: string;
  background: HTMLImageElement | null;
  frame: HTMLImageElement | null;
  character: HTMLImageElement | null;
  fit: SarFit;
}

/** Builds the static card layers and returns a painter for the live character + depth map. */
export function createSarLayers(opts: {
  renderer: Live2DWebGLRenderer;
  actor: HTMLCanvasElement;
  manifest: RigManifest;
  city: HTMLImageElement | null;
  body: HTMLImageElement | null;
  head9AxisEnabled?: boolean;
}): SarLayers {
  const { renderer: r, actor, manifest, city, body } = opts;
  const vis = (front: boolean) =>
    Object.fromEntries(
      manifest.parts.map((p) => [p.id, { visible: p.visible && (front ? p.zIndex >= 11 : p.zIndex === 0), opacity: p.opacity }])
    );
  const back = vis(false), face = vis(true);

  const [fg, fx] = makeCanvas(CW, CH, true);
  const [, pc] = makeCanvas(MW, MH, true);
  const [spec, sx] = makeCanvas(CW, CH, true);
  const [bg, bx] = makeCanvas(CW, CH);
  let plateA = new Uint8ClampedArray(MW * MH * 4);

  // Frame: the foil border with a transparent window, corner ornaments and the name plate,
  // or a workshop frame image stretched over the card.
  function buildFrame(frame: HTMLImageElement | null, title: string, rarity: string) {
    fx.setTransform(1, 0, 0, 1, 0, 0);
    fx.clearRect(0, 0, CW, CH);
    if (frame) {
      fx.drawImage(frame, 0, 0, CW, CH);
    } else {
      const { path, prism, plate } = painter(fx);
      fx.translate(-X0, -Y0);
      const foil = prism(-250, 0, 1230, 780);
      fx.fillStyle = foil;
      fx.fillRect(X0, Y0, CW, CH);
      path(OUTER, null, '#182757', 3);
      path('M151 124H849L898 173V1220L849 1270H151L102 1220V173Z', '#05123d', '#152560', 4);
      fx.save();
      fx.globalCompositeOperation = 'destination-out';
      path(INNER, '#000');
      fx.restore();
      path(INNER, null, foil, 5);
      for (let j = 0; j < 2; j++) {
        fx.save();
        if (j) {
          fx.translate(1000, 0);
          fx.scale(-1, 1);
        }
        path('M102 376V173L151 124H337L303 158H174L134 198V339Z', foil);
        path('M107 354V176L154 130H288L276 141H167L117 192V342Z', '#143b91');
        path('M117 282L129 270V211L171 170H238L227 180H176L140 216V265L117 311Z', '#d4faff');
        for (let k = 0; k < 6; k++) path('M105 ' + (418 + k * 26) + 'l13 -14v16l-13 14Z', k < 3 ? '#8efffd' : '#bcd4ff');
        fx.restore();
      }
      plate(title, rarity);
      fx.setTransform(1, 0, 0, 1, 0, 0);
    }
    // Plate mask in character space at map resolution: the character stays behind the name plate.
    // A workshop frame has no plate shape, so its opaque lower fifth plays that part.
    plateA = renderPlateMask(pc, frame, title, rarity);

    // Bevel for the frame (spec.rgb: r raised rim, gb normal), as in holo-card-3d's fgBevel.
    const blurA = (px: number) => {
      sx.clearRect(0, 0, CW, CH);
      sx.filter = `blur(${px}px)`;
      sx.drawImage(fg, 0, 0);
      sx.filter = 'none';
      return sx.getImageData(0, 0, CW, CH).data;
    };
    const a3 = blurA(2.5), a8 = blurA(7), raw = fx.getImageData(0, 0, CW, CH).data;
    const hgt = new Float32Array(CW * CH);
    for (let i = 0; i < hgt.length; i++) {
      const l = (raw[i * 4] * 0.3 + raw[i * 4 + 1] * 0.59 + raw[i * 4 + 2] * 0.11) / 255;
      hgt[i] = (a3[i * 4 + 3] / 255) * (0.72 + 0.28 * l);
    }
    const out = sx.createImageData(CW, CH), o = out.data;
    for (let y = 0; y < CH; y++) {
      for (let x = 0; x < CW; x++) {
        const i = y * CW + x;
        const l = hgt[x > 0 ? i - 1 : i], rr = hgt[x < CW - 1 ? i + 1 : i];
        const u = hgt[y > 0 ? i - CW : i], d = hgt[y < CH - 1 ? i + CW : i];
        const nx = max(-1, min(1, (l - rr) * 5)), ny = max(-1, min(1, (u - d) * 5));
        o[i * 4] = max(0, min(255, (a8[i * 4 + 3] - 120) * 2.2));
        o[i * 4 + 1] = 128 + nx * 127;
        o[i * 4 + 2] = 128 + ny * 127;
        o[i * 4 + 3] = 255;
      }
    }
    sx.putImageData(out, 0, 0);
  }

  // Deep background, cover-fitted to the card. The default city is darkened slightly like the 2D card.
  function buildBg(img: HTMLImageElement | null) {
    const src = img ?? city;
    bx.clearRect(0, 0, CW, CH);
    if (!src) {
      bx.fillStyle = painter(bx).grad(0, 0, CW, CH, ['#142b74', '#508bd2', '#5b45a3', '#141b44']);
      bx.fillRect(0, 0, CW, CH);
      return;
    }
    const sc = max(CW / src.width, CH / src.height);
    bx.drawImage(src, (CW - src.width * sc) / 2, (CH - src.height * sc) / 2, src.width * sc, src.height * sc);
    if (!img) {
      bx.fillStyle = painter(bx).grad(0, 0, 0, CH, ['#09134b55', '#08206008', '#10268714', '#10103b66']);
      bx.fillRect(0, 0, CW, CH);
    }
  }

  buildFrame(null, '语核酱', 'SSR');
  buildBg(null);

  // Character, redrawn every frame from the Live2D head and the painted body.
  const [ch, cc] = makeCanvas(AW, AH);
  const [mapC, mc] = makeCanvas(MW, MH);
  const [, bgx] = makeCanvas(MW, MH, true);
  const [, smx] = makeCanvas(MW, MH, true);
  const [facelayer, fc] = makeCanvas(800, 800);
  const mapData = mc.createImageData(MW, MH);
  const anchor = { cx: 501, cy: 509 };
  const { grad, path } = painter(cc);
  const ss = (e0: number, e1: number, v: number) => {
    const q = max(0, min(1, (v - e0) / (e1 - e0)));
    return q * q * (3 - 2 * q);
  };
  const opt: RenderOptions = {
    zoom: 2.26,
    panX: 0,
    panY: -1.31,
    showMeshWireframe: false,
    showPivots: false,
    showBounds: false,
    head9AxisEnabled: opts.head9AxisEnabled ?? true,
    backgroundStyle: 'transparent',
  };

  function paintLive(u: number, mx: number, my: number, wink: number, motion: number) {
    const c = cc;
    const t = T * u, amp = motion / 80;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, AW, AH);
    c.setTransform(1, 0, 0, 1, PX, PY);
    c.imageSmoothingQuality = 'high';
    const dy = amp * 4 * sin(2 * t);
    const blink = 1 - exp(-(((u - 0.32) / 0.016) ** 2)) - exp(-(((u - 0.885) / 0.015) ** 2));
    const params: ParamValues = {
      ...createDefaultParams(),
      ParamAngleX: 6 * sin(t) + mx * 9,
      ParamAngleY: 3 * cos(2 * t) - my * 7,
      ParamAngleZ: 2.8 * sin(t),
      ParamEyeBallX: mx * 0.66 + 0.09 * sin(t),
      ParamEyeBallY: -my * 0.6,
      ParamMouthOpenY: 0.57 + 0.18 * cos(t * 2),
      ParamMouthForm: 1,
      ParamHairFront: 0.19 * sin(t),
      ParamHairSide1: 0.25 * sin(t - 0.2),
      ParamHairSide2: 0.24 * sin(t - 0.5),
      ParamHairBack1: 0.22 * sin(t - 0.3),
      ParamHairBack2: 0.32 * sin(t - 0.8),
    };
    for (const p of Object.keys(params) as (keyof ParamValues)[]) if (/^Param(Angle|Hair|EyeBall)/.test(p)) params[p] *= amp;
    params.ParamMouthOpenY = 0.56 + (params.ParamMouthOpenY - 0.56) * amp;
    params.ParamEyeROpen = 1 - (1 - blink) * min(1, amp);
    params.ParamEyeLOpen = params.ParamEyeROpen * (1 - wink);

    // The source edition draws the entire rig instead of compositing the separate pose.
    if (!body) {
      r.render(params, { ...opt, zoom: 1, panY: 0 });
      c.save();
      c.clip(new Path2D(OUTER));
      c.drawImage(actor, -110, 90 + dy, 1220, 1220);
      c.restore();
      anchor.cy = 509 + dy;
      computeMap(true);
      return;
    }
    r.updatePartState(face);
    r.render(params, opt);
    if (facelayer.width !== actor.width || facelayer.height !== actor.height) {
      facelayer.width = actor.width;
      facelayer.height = actor.height;
    }
    fc.clearRect(0, 0, actor.width, actor.height);
    fc.drawImage(actor, 0, 0);
    // Track the deformed chin so the neck follows the face mesh.
    const mesh = r.getPartPositions('face_base');
    let x0 = 0, y0 = 0;
    const k = (642 * opt.zoom) / manifest.canvasHeight;
    if (mesh) {
      const { base: src, deformed: def } = mesh;
      let j = 0, dist = Infinity;
      for (let i = 0; i < src.length; i += 2) {
        const dd = (src[i] - 432) ** 2 + (src[i + 1] - 373) ** 2;
        if (dd < dist) {
          dist = dd;
          j = i;
        }
      }
      x0 = (def[j] - src[j]) * k;
      y0 = (def[j + 1] + 373 - src[j + 1] - 576) * k + 642 * (0.5 - opt.panY / 2) - 490;
    }
    const rot = 0.245 + amp * 0.034 * sin(t);
    const cx = 501 + Math.tanh((x0 * cos(rot) - y0 * sin(rot)) / 15) * 8;
    const cy = 509 + Math.tanh((x0 * sin(rot) + y0 * cos(rot)) / 11) * 4;
    const head = (layer: HTMLCanvasElement) => {
      c.save();
      c.translate(cx, cy + dy);
      c.rotate(rot);
      c.drawImage(layer, -321 - x0, -490 - y0, 642, 642);
      c.restore();
    };
    r.updatePartState(back);
    r.render(params, opt);
    head(actor);
    c.save();
    c.translate(0, dy);
    const topL = cx - 27, topR = cx + 35;
    path(
      `M464 526 Q467 504 ${topL} ${cy - 39} L${topR} ${cy - 34} Q${topR - 3} 512 529 537 Q496 530 464 526Z`,
      grad(cx, cy - 8, 495, 530, ['#bf7372', '#eda697', '#ffd6c2']),
      '#64394a',
      1.5
    );
    c.restore();
    c.save();
    c.beginPath();
    c.rect(-40, 0, 1090, 1166);
    c.clip();
    c.save();
    c.translate(0, dy);
    c.clip(new Path2D('M0 0H449V520 Q476 518 536 534 L542 520V0H1000V1400H0Z'));
    c.translate(0, -dy);
    c.save();
    c.clip(new Path2D(OUTER));
    c.drawImage(body, 35, 442 + dy, 930, 930);
    c.restore();
    c.save();
    c.translate(35, 442 + dy);
    c.clip(new Path2D('M10 374Q11 367 37 357Q67 346 86 332L86 264L49 220L49 31H930V930H60V505L91 480L94 440L63 479L38 460L74 409L71 368Q42 385 25 384Q10 384 10 374Z'));
    c.drawImage(body, 0, 0, 930, 930);
    c.restore();
    c.restore();
    c.restore();
    head(facelayer);
    anchor.cx = cx;
    anchor.cy = cy + dy;

    computeMap(true);
  }

  // map: r depth, g breakout over the frame, b holo mask, a soft shadow
  function computeMap(live: boolean) {
    bgx.clearRect(0, 0, MW, MH);
    bgx.filter = 'blur(13px)';
    bgx.drawImage(ch, 0, 0, MW, MH);
    bgx.filter = 'none';
    smx.clearRect(0, 0, MW, MH);
    smx.filter = 'blur(2px)';
    smx.drawImage(ch, 0, 0, MW, MH);
    smx.filter = 'none';
    const A = bgx.getImageData(0, 0, MW, MH).data, S = smx.getImageData(0, 0, MW, MH).data, D = mapData.data;
    const hx = (anchor.cx + PX) / 2, hy = (anchor.cy - 95 + PY) / 2;
    for (let y = 0, i = 3; y < MH; y++) {
      for (let x = 0; x < MW; x++, i += 4) {
        const a = A[i] / 255, s = S[i] / 255;
        if (live) {
          const X = x * 2 - PX, Y = y * 2 - PY, hd = exp(-((x - hx) ** 2 + (y - hy) ** 2) / 4200);
          // The reaching arm is one smooth plate rising toward the viewer, with no per-finger falloff (a sloped
          // depth stretches thin fingers when the card tilts). Same weight as armWarp in sar.glsl.
          const wArm = (1 - ss(250, 360, X)) * ss(540, 600, Y) * (1 - ss(880, 1010, Y));
          const armD = 0.72 + 0.28 * (1 - ss(80, 330, X));
          D[i - 3] = 255 * ((1 - wArm) * min(1, a ** 0.7 * 0.74 + s * 0.16 * hd) + wArm * armD);
        } else {
          D[i - 3] = 255 * min(1, a ** 0.7 * 0.8 + s * 0.1);
        }
        D[i - 2] = s * (255 - plateA[i]);
        D[i - 1] = 255;
        D[i] = A[i];
      }
    }
    mc.putImageData(mapData, 0, 0);
  }

  // Static workshop character: contain-fitted to the card height, standing on the card bottom.
  let still: { img: HTMLImageElement; fit: SarFit } | null = null;
  let stillDirty = false;
  function paintStill(img: HTMLImageElement, fit: SarFit) {
    const c = cc;
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.clearRect(0, 0, AW, AH);
    c.setTransform(1, 0, 0, 1, PX, PY);
    c.imageSmoothingQuality = 'high';
    const h = CH * fit.scale, w = (img.naturalWidth * h) / img.naturalHeight;
    c.save();
    c.beginPath();
    c.rect(-PX, -PY, AW, Y0 + CH + PY);
    c.clip();
    c.drawImage(img, 500 - w / 2 + fit.x, Y0 + CH - h + fit.y, w, h);
    c.restore();
    computeMap(false);
  }

  function paintChar(u: number, mx: number, my: number, wink: number, motion: number) {
    if (!still) {
      paintLive(u, mx, my, wink, motion);
      return { char: ch, map: mapC, fresh: true };
    }
    const fresh = stillDirty;
    if (stillDirty) {
      paintStill(still.img, still.fit);
      stillDirty = false;
    }
    return { char: ch, map: mapC, fresh };
  }

  const toCard = (x: number, y: number): [number, number] => [(x - X0) / CW, (y - Y0) / CH];
  const glints: Quad[] = (
    [
      [153, 272, 33, -0.35], [795, 364, 42, -0.62], [837, 434, 14, 0.25], [230, 898, 26, 0.18], [132, 953, 14, -0.8],
      [786, 854, 22, 0.4], [680, 1084, 25, 0.7], [881, 180, 27, 0.85], [366, 1127, 19, 0.6], [860, 1141, 24, 0.9],
      [642, 1124, 18, 0.55], [300, 230, 16, -0.5], [700, 560, 12, -0.2],
    ] as const
  ).map(([x, y, s, w]) => [...toCard(x, y), (s / CW) * 0.95, w]);

  return {
    bg,
    fg,
    spec,
    aspect: CH / CW,
    charRect: [(X0 + PX) / AW, (Y0 + PY) / AH, CW / AW, CH / AH],
    glints,
    paintChar,
    get isStatic() {
      return still !== null;
    },
    setFace(face: LoadedFace) {
      buildFrame(face.frame, face.title, face.rarity);
      buildBg(face.background);
      still = face.character ? { img: face.character, fit: face.fit } : null;
      stillDirty = true;
    },
    setFit(fit: SarFit) {
      if (!still) return;
      still = { img: still.img, fit };
      stillDirty = true;
    },
    setHead9AxisEnabled(enabled: boolean) {
      opt.head9AxisEnabled = enabled;
    },
    faceBox() {
      // Off the card: a workshop character has no known face to keep clear of the lamination.
      if (still) return [-3, -3, -2.9, -2.9];
      const [a, b] = toCard(anchor.cx - 112, anchor.cy - 215);
      const [e, f] = toCard(anchor.cx + 112, anchor.cy + 15);
      return [a, b, e, f];
    },
  };
}
