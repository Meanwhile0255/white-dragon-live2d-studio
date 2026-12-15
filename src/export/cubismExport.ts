import type { Locale } from '../i18n/translations';
import {
  EXPRESSION_PRESETS,
  PARAM_DEFINITIONS,
  VOWEL_PRESETS,
  type ExpressionPreset,
  type Live2DPartMeta,
  type ParamDefinition,
  type RigManifest,
} from '../types/live2d';
import { buildKitPrompt, buildRiggingPrompt } from './cubismPrompt';
import { buildPoseChecks } from './poseChecks';
import { writePsd, type PsdLayer } from './psdWriter';
import { writeZip, type ZipEntry } from './zipWriter';

/** Parameter ids that exist in Live2D's standard parameter list (driven by trackers out of the box). */
const STANDARD_CUBISM_PARAMS = new Set<string>([
  'ParamAngleX', 'ParamAngleY', 'ParamAngleZ',
  'ParamEyeLOpen', 'ParamEyeROpen', 'ParamEyeLSmile', 'ParamEyeRSmile',
  'ParamEyeBallX', 'ParamEyeBallY',
  'ParamBrowLY', 'ParamBrowRY', 'ParamBrowLAngle', 'ParamBrowRAngle', 'ParamBrowLForm', 'ParamBrowRForm',
  'ParamMouthOpenY', 'ParamMouthForm', 'ParamCheek',
  'ParamBodyAngleX', 'ParamBodyAngleY', 'ParamBodyAngleZ', 'ParamBreath',
  'ParamArmL', 'ParamArmR', 'ParamHairFront',
]);

/** Layers that only show in some states; left out of the flattened preview, kept as layers. */
const ALTERNATE_STATE_PART = /^(eye_[LR]_closed|eye_[LR]_starry|mouth_pout|mouth_cavity|mouth_teeth|mouth_tongue|mouth_lip_open)/;

export interface ExportedParam {
  id: string;
  name: string;
  nameZh: string;
  group: string;
  min: number;
  max: number;
  default: number;
  /** True for ids in Live2D's standard list; false for studio-specific ones that need manual mapping. */
  standard: boolean;
  /** True when the studio computes this value from physics instead of taking it as input. */
  physicsOutput: boolean;
}

export interface ExportedPart {
  id: string;
  name: string;
  nameZh: string;
  group: string;
  /** Draw order, 0 = bottom. Same order as the PSD layers. */
  order: number;
  /** Layer box in PSD pixels. */
  bounds: { x: number; y: number; w: number; h: number };
  /** Rotation / scale origin in PSD pixels. */
  pivot: [number, number];
  /** Layer id whose alpha clips this one (Cubism clipping mask). */
  clipBy: string | null;
  /** True for parts the studio hides by default (props). The converter gives each a show / hide parameter. */
  hidden: boolean;
  suggestedMesh: { cols: number; rows: number };
}

export interface CubismExportResult {
  blob: Blob;
  filename: string;
  /** Short message for the user to paste into their AI: read AGENTS.md in the unzipped folder and follow it. */
  prompt: string;
  layerCount: number;
  expressionCount: number;
}

function round(v: number, digits = 4): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/**
 * Expressions as offsets from the neutral pose with Blend "Add", so face tracking keeps working
 * underneath them (an "Overwrite" on ParamEyeLOpen would freeze blinking).
 */
export function buildExpressionFile(preset: ExpressionPreset, defs: readonly ParamDefinition[]): object | null {
  const parameters: Array<{ Id: string; Value: number; Blend: 'Add' }> = [];
  for (const def of defs) {
    const target = preset.params[def.id];
    if (target === undefined) continue;
    const delta = round(target - def.defaultValue);
    if (delta !== 0) parameters.push({ Id: def.id, Value: delta, Blend: 'Add' });
  }
  if (parameters.length === 0) return null;
  return { Type: 'Live2D Expression', FadeInTime: 0.25, FadeOutTime: 0.25, Parameters: parameters };
}

async function decodeImage(src: string): Promise<ImageBitmap> {
  const res = await fetch(src);
  if (!res.ok) throw new Error(`Failed to load ${src} (HTTP ${res.status})`);
  const blob = await res.blob();
  // Keep straight alpha so colour under transparent edge pixels survives into the PSD.
  return createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
}

/** Reads texture pixels through WebGL, which (unlike a 2D canvas) does not premultiply them. */
class StraightAlphaReader {
  private readonly gl: WebGL2RenderingContext | null;
  private readonly fbo: WebGLFramebuffer | null = null;

  constructor() {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    this.gl = canvas.getContext('webgl2', { premultipliedAlpha: false, alpha: true });
    if (this.gl) this.fbo = this.gl.createFramebuffer();
  }

  read(bitmap: ImageBitmap): Uint8Array | null {
    const gl = this.gl;
    if (!gl || !this.fbo) return null;
    const maxSize = gl.getParameter(gl.MAX_TEXTURE_SIZE) as number;
    if (bitmap.width > maxSize || bitmap.height > maxSize) return null;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, bitmap);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    let out: Uint8Array | null = null;
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE) {
      out = new Uint8Array(bitmap.width * bitmap.height * 4);
      gl.readPixels(0, 0, bitmap.width, bitmap.height, gl.RGBA, gl.UNSIGNED_BYTE, out);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteTexture(tex);
    return out;
  }

  dispose(): void {
    this.gl?.getExtension('WEBGL_lose_context')?.loseContext();
  }
}

function readViaCanvas(bitmap: ImageBitmap, width: number, height: number): Uint8Array {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas is unavailable');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(bitmap, 0, 0, width, height);
  const data = ctx.getImageData(0, 0, width, height).data;
  return new Uint8Array(data.buffer, data.byteOffset, data.byteLength);
}

/** Source-over composite of a straight-alpha layer onto a straight-alpha canvas. */
function compositeOver(
  dst: Uint8Array,
  dstWidth: number,
  dstHeight: number,
  layer: PsdLayer
): void {
  const src = layer.rgba;
  for (let y = 0; y < layer.height; y++) {
    const dy = layer.top + y;
    if (dy < 0 || dy >= dstHeight) continue;
    for (let x = 0; x < layer.width; x++) {
      const dx = layer.left + x;
      if (dx < 0 || dx >= dstWidth) continue;
      const si = (y * layer.width + x) * 4;
      const sa = (src[si + 3] / 255) * layer.opacity;
      if (sa <= 0) continue;
      const di = (dy * dstWidth + dx) * 4;
      const da = dst[di + 3] / 255;
      const oa = sa + da * (1 - sa);
      for (let c = 0; c < 3; c++) {
        dst[di + c] = Math.round((src[si + c] * sa + dst[di + c] * da * (1 - sa)) / oa);
      }
      dst[di + 3] = Math.round(oa * 255);
    }
  }
}

function exportedParams(): ExportedParam[] {
  return PARAM_DEFINITIONS.map((def) => ({
    id: def.id,
    name: def.label,
    nameZh: def.labelZh,
    group: def.group,
    min: def.min,
    max: def.max,
    default: def.defaultValue,
    standard: STANDARD_CUBISM_PARAMS.has(def.id),
    physicsOutput: def.readOnlyPhysics === true,
  }));
}

function safeFileStem(id: string): string {
  return id.replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '') || 'character';
}

export interface CubismExportInput {
  manifest: RigManifest;
  characterName: string;
  locale: Locale;
  /** Reports 0..1 while layers are being read. */
  onProgress?: (fraction: number) => void;
}

/**
 * Bundles the active character as: layered PSD (one layer per part, registered on the rig canvas),
 * .exp3.json expressions, parameter / part tables, the rules for the user's AI (AGENTS.md) with the
 * script that fetches the VTube Studio conversion kit, and PROMPT.md for rigging by hand in Cubism Editor.
 */
export async function exportCubismPackage(input: CubismExportInput): Promise<CubismExportResult> {
  const { manifest, characterName, locale, onProgress } = input;
  const parts: Live2DPartMeta[] = [...manifest.parts].sort((a, b) => a.zIndex - b.zIndex);
  if (parts.length === 0) throw new Error('This rig has no parts to export');

  const bitmaps = await Promise.all(parts.map((p) => decodeImage(p.src)));

  // Packs may ship textures at an integer multiple of the rig canvas (e.g. 3x), and a few parts at a
  // higher one (eyes at 10x). Export at the multiple that covers the most area; the rest is resampled.
  const areaByScale = new Map<number, number>();
  parts.forEach((p, i) => {
    if (p.bounds.w <= 0) return;
    const s = Math.max(1, Math.min(8, Math.round(bitmaps[i].width / p.bounds.w)));
    areaByScale.set(s, (areaByScale.get(s) ?? 0) + p.bounds.w * p.bounds.h);
  });
  let scale = 1;
  let widest = 0;
  for (const [s, area] of areaByScale) {
    if (area > widest || (area === widest && s > scale)) {
      scale = s;
      widest = area;
    }
  }
  const docWidth = Math.round(manifest.canvasWidth * scale);
  const docHeight = Math.round(manifest.canvasHeight * scale);

  const reader = new StraightAlphaReader();
  const layers: PsdLayer[] = [];
  const exportedParts: ExportedPart[] = [];
  const composite = new Uint8Array(docWidth * docHeight * 4);

  try {
    for (let i = 0; i < parts.length; i++) {
      const part = parts[i];
      const bitmap = bitmaps[i];
      const width = Math.max(1, Math.round(part.bounds.w * scale));
      const height = Math.max(1, Math.round(part.bounds.h * scale));
      const exact = bitmap.width === width && bitmap.height === height;
      const rgba = (exact ? reader.read(bitmap) : null) ?? readViaCanvas(bitmap, width, height);
      bitmap.close();

      const layer: PsdLayer = {
        name: part.id,
        left: Math.round(part.bounds.x * scale),
        top: Math.round(part.bounds.y * scale),
        width,
        height,
        rgba,
        visible: true,
        opacity: 1,
      };
      layers.push(layer);
      const hidden = part.visible === false;
      if (!hidden && !ALTERNATE_STATE_PART.test(part.id)) compositeOver(composite, docWidth, docHeight, layer);

      exportedParts.push({
        id: part.id,
        name: part.name,
        nameZh: part.nameZh,
        group: part.group,
        order: i,
        bounds: { x: layer.left, y: layer.top, w: width, h: height },
        pivot: [round(part.pivot[0] * scale, 1), round(part.pivot[1] * scale, 1)],
        clipBy: part.clipBy ?? null,
        hidden,
        suggestedMesh: { cols: part.meshCols, rows: part.meshRows },
      });
      onProgress?.((i + 1) / parts.length);
      // Yield so the UI can repaint between large layers.
      await new Promise<void>((resolve) => setTimeout(resolve, 0));
    }
  } finally {
    reader.dispose();
  }

  const stem = safeFileStem(manifest.packId);
  const psd = writePsd({ width: docWidth, height: docHeight, layers, composite });

  const encoder = new TextEncoder();
  const json = (value: unknown) => encoder.encode(JSON.stringify(value, null, 2) + '\n');
  const params = exportedParams();

  const expressions: Array<{ id: string; name: string; nameZh: string; file: string }> = [];
  const entries: ZipEntry[] = [{ path: `${stem}.psd`, data: psd }];
  for (const preset of EXPRESSION_PRESETS) {
    const file = buildExpressionFile(preset, PARAM_DEFINITIONS);
    if (!file) continue;
    const path = `expressions/${preset.id}.exp3.json`;
    entries.push({ path, data: json(file) });
    expressions.push({ id: preset.id, name: preset.name, nameZh: preset.nameZh, file: path });
  }

  const anchors = {
    headPivot: manifest.headPivot.map((v) => round(v * scale, 1)),
    neckPivot: manifest.neckPivot.map((v) => round(v * scale, 1)),
    eyeLCenter: manifest.eyeLCenter.map((v) => round(v * scale, 1)),
    eyeRCenter: manifest.eyeRCenter.map((v) => round(v * scale, 1)),
    mouthCenter: manifest.mouthCenter.map((v) => round(v * scale, 1)),
  };

  entries.push({
    path: 'parts.json',
    data: json({
      character: characterName,
      psd: `${stem}.psd`,
      canvas: { width: docWidth, height: docHeight },
      /** PSD pixels per studio rig unit; motion amounts in the prompt are in rig units. */
      scale,
      anchors,
      parts: exportedParts,
    }),
  });
  entries.push({ path: 'parameters.json', data: json({ parameters: params }) });
  entries.push({
    path: 'reference/vowels.json',
    data: json({
      note: 'Studio mouth poses per vowel, absolute parameter values (not offsets).',
      vowels: VOWEL_PRESETS.map((v) => ({ id: v.id, kana: v.kana, params: v.params })),
    }),
  });
  entries.push({ path: 'reference/expressions.json', data: json({ expressions }) });
  entries.push({ path: 'reference/pose-checks.json', data: json(buildPoseChecks(PARAM_DEFINITIONS)) });

  const riggingPrompt = buildRiggingPrompt({
    locale,
    characterName,
    stem,
    canvas: { width: docWidth, height: docHeight },
    scale,
    parts: exportedParts,
    params,
    expressions,
  });
  entries.push({ path: 'PROMPT.md', data: encoder.encode(riggingPrompt + '\n') });

  // AI rules and the script that fetches the conversion kit. Loaded on demand.
  const { loadVtsKitFiles } = await import('./vtsKitFiles');
  for (const file of await loadVtsKitFiles()) {
    entries.push({ path: file.path, data: encoder.encode(file.text) });
  }
  const prompt = buildKitPrompt(locale);

  return {
    blob: writeZip(entries),
    filename: `${stem}-cubism-export.zip`,
    prompt,
    layerCount: layers.length,
    expressionCount: expressions.length,
  };
}
