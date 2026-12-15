/**
 * Live2D 2.5D Holographic Card WebGL2 Renderer
 *
 * Adapted from LerSent001/holo-card (MIT License; creative inspiration @乌托邦的香蕉)
 * and extended for live 60fps WebGL2 Live2D character textures, real-time GPU structural
 * contour extraction (silhouette rim + Sobel lineart), isotropic aspect framing, and
 * multi-layer banana3-25d-parallax (MIT License, @maobao_ai) card backgrounds.
 */

import { computeArtAspectScale, computeHoloViewVector } from './holoCardMath';

const VERT_SRC = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const CARD_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;

uniform sampler2D u_art;
uniform sampler2D u_bg;
uniform sampler2D u_uiTex;
uniform sampler2D u_bloomNear;
uniform sampler2D u_bloomWide;
uniform sampler2D u_structureTex;

uniform float u_hasStructure;
uniform float u_artPremul;
uniform float u_cardAspect;
uniform vec2 u_artScale;
uniform vec2 u_bgScale;
uniform vec2 u_artTexel;
uniform vec2 u_view;
uniform float u_depth;
uniform float u_contourBrightness;
uniform float u_foilPower;
uniform float u_glowPass;
uniform float u_pixelWidth;
uniform float u_volumetricMode;
uniform float u_extrusion;
uniform float u_transparentBg;

out vec4 outColor;

vec4 encodeHDR(vec3 c) {
  float m = clamp(ceil(max(max(c.r, c.g), c.b) / 64.0 * 255.0) / 255.0, 1.0 / 255.0, 1.0);
  return vec4(c / (64.0 * m), m);
}

vec3 decodeHDR(vec4 c) {
  return c.rgb * c.a * 64.0;
}

vec3 rainbow(float t) {
  return 0.52 + 0.48 * cos(6.28318 * (t + vec3(0.0, 0.33, 0.67)));
}

float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
}

float band(vec2 p) {
  float f = p.x * 0.65 + p.y * 0.40 + u_view.x * 1.9 + u_view.y * 0.85;
  return pow(max(0.0, 1.0 - abs(fract(f + 0.16) - 0.5) * 2.0), 3.0);
}

vec4 sampleArtStraight(vec2 uvArt) {
  float inBounds = step(0.0, uvArt.x) * step(uvArt.x, 1.0) * step(0.0, uvArt.y) * step(uvArt.y, 1.0);
  if (inBounds <= 0.0) return vec4(0.0);
  vec4 raw = texture(u_art, uvArt);
  if (u_artPremul > 0.5 && raw.a > 0.001) {
    raw.rgb = clamp(raw.rgb / raw.a, 0.0, 1.0);
  }
  raw.a *= inBounds;
  return raw;
}

float lumaOf(vec3 rgb) {
  return dot(rgb, vec3(0.299, 0.587, 0.114));
}

float computeStructureLine(vec2 uvArt, vec4 centerArt) {
  if (centerArt.a <= 0.01) return 0.0;
  if (u_hasStructure > 0.5) {
    float inBounds = step(0.0, uvArt.x) * step(uvArt.x, 1.0) * step(0.0, uvArt.y) * step(uvArt.y, 1.0);
    return texture(u_structureTex, uvArt).a * inBounds * centerArt.a;
  }

  // Real-time GPU structural contour extraction for live 60fps Live2D frames:
  // 1) Crisp silhouette rim along outer alpha edge
  // 2) Sobel luma gradient picking out anime lineart & hair/garment seams while ignoring flat fills
  vec2 dx = vec2(u_artTexel.x * 1.8, 0.0);
  vec2 dy = vec2(0.0, u_artTexel.y * 1.8);

  vec4 cL = sampleArtStraight(uvArt - dx);
  vec4 cR = sampleArtStraight(uvArt + dx);
  vec4 cD = sampleArtStraight(uvArt - dy);
  vec4 cU = sampleArtStraight(uvArt + dy);

  float minA = min(min(cL.a, cR.a), min(cD.a, cU.a));
  float silRim = smoothstep(0.04, 0.50, centerArt.a - minA);

  float lL = lumaOf(cL.rgb) * cL.a;
  float lR = lumaOf(cR.rgb) * cR.a;
  float lD = lumaOf(cD.rgb) * cD.a;
  float lU = lumaOf(cU.rgb) * cU.a;
  float grad = length(vec2(lR - lL, lU - lD));
  float interiorLine = smoothstep(0.18, 0.46, grad) * smoothstep(0.35, 0.75, centerArt.a);

  return clamp(max(silRim * 0.95, interiorLine * 0.78), 0.0, 1.0) * centerArt.a;
}

void main() {
  // 160% oversized transparent rendering surface so positive depth pops cleanly outside card edges
  vec2 p = (v_uv - 0.5) * 1.6 + 0.5;
  vec2 u = p;

  // Rounded card boundary SDF (outer radius 0.045 in card-width units)
  vec2 edge = abs((p - 0.5) * vec2(1.0, u_cardAspect)) - (vec2(0.5, u_cardAspect * 0.5) - vec2(0.045));
  float edgeDistance = length(max(edge, 0.0)) + min(max(edge.x, edge.y), 0.0) - 0.045;
  float cardMask = 1.0 - smoothstep(-u_pixelWidth, u_pixelWidth, edgeDistance);

  // Signed depth contract: negative recesses inside card window; positive pops outside the card frame
  float foregroundMask = u_depth > 0.0 ? 1.0 : cardMask;
  float artParallaxScale = u_volumetricMode > 0.5
    ? (u_depth < 0.0 ? 0.014 : 0.018)
    : (u_depth < 0.0 ? 0.06 : 0.08);
  vec2 a = p - u_view * artParallaxScale * u_depth;
  u = p - u_view * 0.14 * max(u_depth, 0.0);
  vec2 bCard = (p - 0.5) * 0.58 + 0.5 - u_view * 0.25;
  vec2 bSample = (bCard - 0.5) * u_bgScale + 0.5;
  vec2 aSample = (a - 0.5) * u_artScale + 0.5;

  vec4 ch = sampleArtStraight(aSample);
  ch.a *= foregroundMask;

  // Holographic rainbow grating + glitter + 4-point star sparkles
  float phase = p.x * 0.62 + p.y * 0.36 + u_view.x * 1.9 + u_view.y * 0.80;
  vec3 spectrum = rainbow(phase * 2.2);
  float light = band(p);
  float micro = pow(hash(floor(p * vec2(620.0, 868.0))), 28.0);

  if (u_volumetricMode > 0.5) {
    // 3D Crystal Acrylic Cutout Extrusion: raymarch 6 translucent crystal slices behind silhouette
    vec3 extRgb = vec3(0.0);
    float extAlpha = 0.0;
    if (u_extrusion > 0.02 && ch.a < 0.98) {
      vec2 extVec = u_view * (0.044 * u_extrusion) * u_artScale;
      for (int k = 1; k <= 6; k++) {
        float frac = float(k) / 6.0;
        vec4 rear = sampleArtStraight(aSample + extVec * frac);
        float hitA = rear.a * foregroundMask;
        if (hitA > 0.20) {
          float bevel = exp(-pow(frac - 0.32, 2.0) * 18.0);
          vec3 darkEdge = mix(
            rear.rgb * 0.42 + vec3(0.10, 0.16, 0.28),
            spectrum * 0.85 + vec3(0.24, 0.34, 0.48),
            0.55 + bevel * 0.30
          );
          vec3 clearEdge = mix(
            rear.rgb * 0.28 + vec3(0.58, 0.78, 0.94),
            spectrum * 0.55 + vec3(0.55, 0.75, 0.92),
            0.50 + bevel * 0.35
          );
          vec3 crystalEdge = mix(darkEdge, clearEdge, u_transparentBg);
          crystalEdge += vec3(0.28, 0.36, 0.48) * bevel * (0.55 + light * 0.55);
          float maxAlpha = mix(0.86, 0.62, u_transparentBg);
          float sliceA = clamp(hitA * (maxAlpha - frac * 0.28), 0.0, maxAlpha);
          float rem = 1.0 - extAlpha;
          extRgb += crystalEdge * sliceA * rem;
          extAlpha += sliceA * rem;
          if (extAlpha > 0.88) break;
        }
      }
      if (extAlpha > 0.001) {
        extRgb /= extAlpha;
      }
    }

    float baseAlpha = clamp(ch.a + extAlpha * (1.0 - ch.a), 0.0, 1.0);
    if (baseAlpha <= 0.001) {
      outColor = u_glowPass > 0.5 ? encodeHDR(vec3(0.0)) : vec4(0.0);
      return;
    }

    vec3 base = ch.rgb * ch.a + extRgb * extAlpha * (1.0 - ch.a);
    base = mix(base, base * (0.68 + spectrum * 0.66) + spectrum * 0.07 * baseAlpha, light * 0.46 * u_foilPower);

    float line = computeStructureLine(aSample, ch);
    float envelope = smoothstep(0.025, 0.42, light);
    vec3 emission = (spectrum * 0.85 + vec3(0.15)) * line * envelope * max(u_foilPower, 0.35) * 40.0 * u_contourBrightness;

    float glare = pow(max(0.0, 1.0 - length((p - vec2(0.5 + u_view.x, 0.6 + u_view.y)) * vec2(1.0, 0.75))), 5.0);
    base += (vec3(glare * 0.13) + spectrum * micro * light * 0.08) * u_foilPower * baseAlpha;
    base /= max(baseAlpha, 0.0001);

    emission *= foregroundMask;
    if (u_glowPass > 0.5) {
      outColor = encodeHDR(max(emission - vec3(1.0), vec3(0.0)));
      return;
    }

    vec3 bloom = decodeHDR(texture(u_bloomNear, v_uv)) * 0.55 + decodeHDR(texture(u_bloomWide, v_uv)) * 0.80;
    bloom *= foregroundMask * line;

    vec3 linear = pow(clamp(base, 0.0, 1.0), vec3(2.2));
    vec3 combined = 1.0 - (1.0 - linear) * exp(-(emission * 0.38 + bloom * 0.85));
    outColor = vec4(pow(clamp(combined, 0.0, 1.0), vec3(1.0 / 2.2)) * baseAlpha, baseAlpha);
    return;
  }

  vec4 background = texture(u_bg, clamp(bSample, 0.0, 1.0));
  background.a *= cardMask * step(0.0, bSample.x) * step(bSample.x, 1.0) * step(0.0, bSample.y) * step(bSample.y, 1.0);

  float bgFillAlpha = u_transparentBg > 0.5 ? cardMask * 0.14 : cardMask;
  float baseAlpha = bgFillAlpha + (1.0 - bgFillAlpha) * ch.a;
  vec3 bgColor = u_transparentBg > 0.5 ? vec3(0.68, 0.85, 0.98) * bgFillAlpha : background.rgb * cardMask;
  vec3 base = mix(bgColor, ch.rgb, ch.a);

  // Floating UI/frame plate has its own rounded clip boundary moving with u
  vec4 uiSample = texture(u_uiTex, clamp(u, 0.0, 1.0));
  float uiBounds = step(0.0, u.x) * step(u.x, 1.0) * step(0.0, u.y) * step(u.y, 1.0);
  vec2 uiEdge = abs((u - 0.5) * vec2(1.0, u_cardAspect)) - (vec2(0.5, u_cardAspect * 0.5) - vec2(0.045));
  float uiDistance = length(max(uiEdge, 0.0)) + min(max(uiEdge.x, uiEdge.y), 0.0) - 0.045;
  float uiMask = 1.0 - smoothstep(-u_pixelWidth, u_pixelWidth, uiDistance);
  float um = uiSample.a * uiBounds * uiMask * foregroundMask;
  vec3 uiRgb = uiSample.a > 0.001 ? clamp(uiSample.rgb / uiSample.a, 0.0, 1.0) : uiSample.rgb;

  float finalAlpha = clamp(baseAlpha + (1.0 - baseAlpha) * um, 0.0, 1.0);
  if (finalAlpha <= 0.001) {
    outColor = u_glowPass > 0.5 ? encodeHDR(vec3(0.0)) : vec4(0.0);
    return;
  }

  base = mix(base, base * (0.64 + spectrum * 0.70) + spectrum * 0.07 * baseAlpha, light * 0.48 * u_foilPower);

  // Structural contour HDR emission (strictly bounded to character contour lines & occluded by UI)
  float line = computeStructureLine(aSample, ch);
  float envelope = smoothstep(0.025, 0.42, light);
  vec3 emission = (spectrum * 0.85 + vec3(0.15)) * line * envelope * max(u_foilPower, 0.35) * 40.0 * u_contourBrightness;

  // Background cross-star holographic sparkles (strictly inside card & behind character)
  vec2 cell = fract(p * vec2(24.0, 34.0)) - 0.5;
  float seed = hash(floor(p * vec2(24.0, 34.0)));
  float star =
    pow(max(0.0, 1.0 - abs(cell.x) * 18.0), 14.0) * pow(max(0.0, 1.0 - abs(cell.y) * 2.0), 6.0) +
    pow(max(0.0, 1.0 - abs(cell.y) * 18.0), 14.0) * pow(max(0.0, 1.0 - abs(cell.x) * 2.0), 6.0);
  base += spectrum * (star * step(0.965, seed) * light * 0.65 + micro * light * 0.12) * u_foilPower * (1.0 - ch.a) * cardMask;

  // Composite UI frame & typography over character + foil
  base = mix(base, uiRgb, um);

  // Soft directional specular glare
  float glare = pow(max(0.0, 1.0 - length((p - vec2(0.5 + u_view.x, 0.6 + u_view.y)) * vec2(1.0, 0.75))), 5.0);
  base += vec3(glare * 0.13 * u_foilPower) * finalAlpha;
  base /= max(finalAlpha, 0.0001);

  emission *= (1.0 - um) * foregroundMask;
  if (u_glowPass > 0.5) {
    outColor = encodeHDR(max(emission - vec3(1.0), vec3(0.0)));
    return;
  }

  vec3 bloom = decodeHDR(texture(u_bloomNear, v_uv)) * 0.55 + decodeHDR(texture(u_bloomWide, v_uv)) * 0.80;
  bloom *= foregroundMask * (1.0 - um) * line;

  // Filmic exponential display mapping after HDR emission + two-scale bloom
  vec3 linear = pow(clamp(base, 0.0, 1.0), vec3(2.2));
  vec3 combined = 1.0 - (1.0 - linear) * exp(-(emission * 0.38 + bloom * 0.85));
  outColor = vec4(pow(clamp(combined, 0.0, 1.0), vec3(1.0 / 2.2)) * finalAlpha, finalAlpha);
}
`;

const BLUR_FRAG_SRC = `#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_source;
uniform vec2 u_stepSize;
out vec4 outColor;

vec3 decodeHDR(vec4 c) {
  return c.rgb * c.a * 64.0;
}

vec4 encodeHDR(vec3 c) {
  float m = clamp(ceil(max(max(c.r, c.g), c.b) / 64.0 * 255.0) / 255.0, 1.0 / 255.0, 1.0);
  return vec4(c / (64.0 * m), m);
}

void main() {
  vec3 c = vec3(0.0);
  float total = 0.0;
  for (int i = -4; i <= 4; i++) {
    float f = float(i);
    float w = exp(-f * f / 8.0);
    c += decodeHDR(texture(u_source, v_uv + u_stepSize * f)) * w;
    total += w;
  }
  outColor = encodeHDR(c / total);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const sh = gl.createShader(type);
  if (!sh) throw new Error('Shader creation failed');
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(sh) || 'Shader compile error';
    gl.deleteShader(sh);
    throw new Error(log);
  }
  return sh;
}

function createProgram(gl: WebGL2RenderingContext, vertSrc: string, fragSrc: string): WebGLProgram {
  const vs = compileShader(gl, gl.VERTEX_SHADER, vertSrc);
  const fs = compileShader(gl, gl.FRAGMENT_SHADER, fragSrc);
  const p = gl.createProgram();
  if (!p) throw new Error('Program creation failed');
  gl.attachShader(p, vs);
  gl.attachShader(p, fs);
  gl.linkProgram(p);
  gl.deleteShader(vs);
  gl.deleteShader(fs);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p) || 'Program link error';
    gl.deleteProgram(p);
    throw new Error(log);
  }
  return p;
}

interface BloomTarget {
  tex: WebGLTexture;
  fbo: WebGLFramebuffer;
  w: number;
  h: number;
}

export interface HoloCardDrawOptions {
  rotXDeg: number;
  rotYDeg: number;
  depth: number;
  contourGlow: number;
  foilPower: number;
  volumetricMode?: boolean;
  extrusionStrength?: number;
  transparentBg?: boolean;
  /** When true, skips re-uploading the same static frozen canvas each frame. */
  isFrozenCanvas?: boolean;
  live2dCanvas: HTMLCanvasElement | null;
  importedCharacter: HTMLImageElement | HTMLCanvasElement | null;
  useLive2dSubject: boolean;
  parallaxBgLayers?: ReadonlyArray<{ image: HTMLImageElement; z: number }>;
}

export class HoloCardWebGLRenderer {
  public readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext;
  private disposed = false;
  private contextLost = false;
  private cardAspect = 1.4;

  private cardProgram!: WebGLProgram;
  private blurProgram!: WebGLProgram;
  private quadVao!: WebGLVertexArrayObject;
  private quadVbo!: WebGLBuffer;

  private artTex!: WebGLTexture;
  private bgTex!: WebGLTexture;
  private uiTex!: WebGLTexture;
  private structureTex!: WebGLTexture;

  private emissionFbo!: BloomTarget;
  private tempFbo!: BloomTarget;
  private nearFbo!: BloomTarget;
  private wideTempFbo!: BloomTarget;
  private wideFbo!: BloomTarget;

  private uCard!: {
    art: WebGLUniformLocation | null;
    bg: WebGLUniformLocation | null;
    uiTex: WebGLUniformLocation | null;
    bloomNear: WebGLUniformLocation | null;
    bloomWide: WebGLUniformLocation | null;
    structureTex: WebGLUniformLocation | null;
    hasStructure: WebGLUniformLocation | null;
    artPremul: WebGLUniformLocation | null;
    cardAspect: WebGLUniformLocation | null;
    artScale: WebGLUniformLocation | null;
    bgScale: WebGLUniformLocation | null;
    artTexel: WebGLUniformLocation | null;
    view: WebGLUniformLocation | null;
    depth: WebGLUniformLocation | null;
    contourBrightness: WebGLUniformLocation | null;
    foilPower: WebGLUniformLocation | null;
    glowPass: WebGLUniformLocation | null;
    pixelWidth: WebGLUniformLocation | null;
    volumetricMode: WebGLUniformLocation | null;
    extrusion: WebGLUniformLocation | null;
    transparentBg: WebGLUniformLocation | null;
  };

  private uBlurSource!: WebGLUniformLocation | null;
  private uBlurStep!: WebGLUniformLocation | null;

  private artW = 1;
  private artH = 1;
  private bgW = 1000;
  private bgH = 1400;
  private hasCustomStructure = false;
  private lastStaticChar: HTMLImageElement | HTMLCanvasElement | null = null;
  private parallaxScratchCanvas: HTMLCanvasElement | null = null;
  private parallaxScratchCtx: CanvasRenderingContext2D | null = null;

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
    this.contextLost = true;
  };

  constructor(canvas: HTMLCanvasElement, cardAspect = 1.4) {
    this.canvas = canvas;
    this.cardAspect = Math.max(0.75, Math.min(2.0, cardAspect));
    const gl = canvas.getContext('webgl2', {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!gl) {
      throw new Error('WebGL2 is unavailable for Holo Card renderer.');
    }
    this.gl = gl;
    canvas.addEventListener('webglcontextlost', this.handleContextLost);

    this.resizeBackingBuffers(this.cardAspect);
    this.initGpu();
  }

  private resizeBackingBuffers(aspect: number): void {
    const w = typeof window !== 'undefined' && window.innerWidth < 640 ? 960 : 1280;
    const h = Math.round(w * aspect);
    this.canvas.width = w;
    this.canvas.height = h;
  }

  private createTexture(filter: number): WebGLTexture {
    const gl = this.gl;
    const t = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    // 1x1 transparent seed so unbound samplers never warn
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      1,
      1,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      new Uint8Array([0, 0, 0, 0])
    );
    return t;
  }

  private createBloomTarget(scale: number): BloomTarget {
    const gl = this.gl;
    const w = Math.max(16, Math.round(this.canvas.width * scale));
    const h = Math.max(16, Math.round(this.canvas.height * scale));
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);

    const fbo = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return { tex, fbo, w, h };
  }

  private initGpu(): void {
    const gl = this.gl;
    this.cardProgram = createProgram(gl, VERT_SRC, CARD_FRAG_SRC);
    this.blurProgram = createProgram(gl, VERT_SRC, BLUR_FRAG_SRC);

    this.quadVao = gl.createVertexArray()!;
    this.quadVbo = gl.createBuffer()!;
    gl.bindVertexArray(this.quadVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.quadVbo);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    this.artTex = this.createTexture(gl.LINEAR);
    this.bgTex = this.createTexture(gl.LINEAR);
    this.uiTex = this.createTexture(gl.LINEAR);
    this.structureTex = this.createTexture(gl.LINEAR);

    this.emissionFbo = this.createBloomTarget(0.5);
    this.tempFbo = this.createBloomTarget(0.5);
    this.nearFbo = this.createBloomTarget(0.5);
    this.wideTempFbo = this.createBloomTarget(0.25);
    this.wideFbo = this.createBloomTarget(0.25);

    const p = this.cardProgram;
    this.uCard = {
      art: gl.getUniformLocation(p, 'u_art'),
      bg: gl.getUniformLocation(p, 'u_bg'),
      uiTex: gl.getUniformLocation(p, 'u_uiTex'),
      bloomNear: gl.getUniformLocation(p, 'u_bloomNear'),
      bloomWide: gl.getUniformLocation(p, 'u_bloomWide'),
      structureTex: gl.getUniformLocation(p, 'u_structureTex'),
      hasStructure: gl.getUniformLocation(p, 'u_hasStructure'),
      artPremul: gl.getUniformLocation(p, 'u_artPremul'),
      cardAspect: gl.getUniformLocation(p, 'u_cardAspect'),
      artScale: gl.getUniformLocation(p, 'u_artScale'),
      bgScale: gl.getUniformLocation(p, 'u_bgScale'),
      artTexel: gl.getUniformLocation(p, 'u_artTexel'),
      view: gl.getUniformLocation(p, 'u_view'),
      depth: gl.getUniformLocation(p, 'u_depth'),
      contourBrightness: gl.getUniformLocation(p, 'u_contourBrightness'),
      foilPower: gl.getUniformLocation(p, 'u_foilPower'),
      glowPass: gl.getUniformLocation(p, 'u_glowPass'),
      pixelWidth: gl.getUniformLocation(p, 'u_pixelWidth'),
      volumetricMode: gl.getUniformLocation(p, 'u_volumetricMode'),
      extrusion: gl.getUniformLocation(p, 'u_extrusion'),
      transparentBg: gl.getUniformLocation(p, 'u_transparentBg'),
    };
    gl.useProgram(p);
    gl.uniform1i(this.uCard.art, 0);
    gl.uniform1i(this.uCard.bg, 1);
    gl.uniform1i(this.uCard.uiTex, 2);
    gl.uniform1i(this.uCard.bloomNear, 3);
    gl.uniform1i(this.uCard.bloomWide, 4);
    gl.uniform1i(this.uCard.structureTex, 5);

    this.uBlurSource = gl.getUniformLocation(this.blurProgram, 'u_source');
    this.uBlurStep = gl.getUniformLocation(this.blurProgram, 'u_stepSize');
    gl.useProgram(this.blurProgram);
    gl.uniform1i(this.uBlurSource, 0);
  }

  public setCardAspect(aspect: number): void {
    const clamped = Math.max(0.75, Math.min(2.0, aspect));
    if (Math.abs(clamped - this.cardAspect) < 0.01) return;
    this.cardAspect = clamped;
    this.resizeBackingBuffers(clamped);
    this.rebuildBloomTargets();
  }

  private rebuildBloomTargets(): void {
    const gl = this.gl;
    const oldTargets = [
      this.emissionFbo,
      this.tempFbo,
      this.nearFbo,
      this.wideTempFbo,
      this.wideFbo,
    ];
    for (const t of oldTargets) {
      if (t) {
        gl.deleteFramebuffer(t.fbo);
        gl.deleteTexture(t.tex);
      }
    }
    this.emissionFbo = this.createBloomTarget(0.5);
    this.tempFbo = this.createBloomTarget(0.5);
    this.nearFbo = this.createBloomTarget(0.5);
    this.wideTempFbo = this.createBloomTarget(0.25);
    this.wideFbo = this.createBloomTarget(0.25);
  }

  private uploadSourceToTexture(
    tex: WebGLTexture,
    src: HTMLCanvasElement | HTMLImageElement,
    premul = false
  ): { w: number; h: number } {
    const gl = this.gl;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premul ? 1 : 0);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    const w = src instanceof HTMLImageElement ? src.naturalWidth || src.width : src.width;
    const h = src instanceof HTMLImageElement ? src.naturalHeight || src.height : src.height;
    return { w: Math.max(1, w), h: Math.max(1, h) };
  }

  public setBackgroundSource(src: HTMLCanvasElement | HTMLImageElement): void {
    if (this.disposed || this.contextLost) return;
    const dims = this.uploadSourceToTexture(this.bgTex, src, false);
    this.bgW = dims.w;
    this.bgH = dims.h;
  }

  public setUiSource(src: HTMLCanvasElement | HTMLImageElement): void {
    if (this.disposed || this.contextLost) return;
    this.uploadSourceToTexture(this.uiTex, src, true);
  }

  public setStructureSource(src: HTMLImageElement | null): void {
    if (this.disposed || this.contextLost) return;
    if (!src) {
      this.hasCustomStructure = false;
      return;
    }
    this.uploadSourceToTexture(this.structureTex, src, false);
    this.hasCustomStructure = true;
  }

  private compositeMultiLayerBackground(
    layers: ReadonlyArray<{ image: HTMLImageElement; z: number }>,
    viewX: number,
    viewY: number
  ): void {
    if (!this.parallaxScratchCanvas) {
      const c = document.createElement('canvas');
      c.width = 720;
      c.height = Math.round(720 * this.cardAspect);
      this.parallaxScratchCanvas = c;
      this.parallaxScratchCtx = c.getContext('2d');
    }
    const c = this.parallaxScratchCanvas;
    const ctx = this.parallaxScratchCtx;
    if (!ctx) return;

    ctx.clearRect(0, 0, c.width, c.height);
    for (let i = 0; i < layers.length; i++) {
      const { image, z } = layers[i];
      const depthGain = Math.min(2.2, Math.max(0.25, 1100 / Math.max(350, z)));
      const shiftX = -viewX * c.width * 0.14 * depthGain;
      const shiftY = viewY * c.height * 0.14 * depthGain;
      const scale = 1.18 + depthGain * 0.06;
      const dw = c.width * scale;
      const dh = c.height * scale;
      const dx = (c.width - dw) * 0.5 + shiftX;
      const dy = (c.height - dh) * 0.5 + shiftY;
      ctx.drawImage(image, dx, dy, dw, dh);
    }
    const dims = this.uploadSourceToTexture(this.bgTex, c, false);
    this.bgW = dims.w;
    this.bgH = dims.h;
  }

  private bindTex(unit: number, tex: WebGLTexture): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
  }

  private runBlurPass(src: BloomTarget, dst: BloomTarget, sx: number, sy: number): void {
    const gl = this.gl;
    gl.useProgram(this.blurProgram);
    this.bindTex(0, src.tex);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dst.fbo);
    gl.viewport(0, 0, dst.w, dst.h);
    gl.uniform2f(this.uBlurStep, sx / src.w, sy / src.h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  public draw(opts: HoloCardDrawOptions): void {
    if (this.disposed || this.contextLost) return;
    const gl = this.gl;

    const { viewX, viewY } = computeHoloViewVector(opts.rotXDeg, opts.rotYDeg);

    // Optional real-time multi-layer banana3-25d-parallax background inside the flat card
    if (!opts.volumetricMode && opts.parallaxBgLayers && opts.parallaxBgLayers.length >= 2) {
      this.compositeMultiLayerBackground(opts.parallaxBgLayers, viewX, viewY);
    }

    // Upload live 60fps Live2D character frame, cached frozen snapshot canvas, OR cached imported character PNG
    let artPremul = 0;
    if (opts.useLive2dSubject && opts.live2dCanvas && opts.live2dCanvas.width > 0 && opts.live2dCanvas.height > 0) {
      if (!opts.isFrozenCanvas || this.lastStaticChar !== opts.live2dCanvas) {
        const dims = this.uploadSourceToTexture(this.artTex, opts.live2dCanvas, false);
        this.artW = dims.w;
        this.artH = dims.h;
        this.lastStaticChar = opts.isFrozenCanvas ? opts.live2dCanvas : null;
      }
      // 2D offscreen snapshot canvas yields straight RGBA on UNPACK_PREMULTIPLY_ALPHA_WEBGL=0;
      // direct live WebGL2 canvas carries premultiplied RGB.
      artPremul = opts.isFrozenCanvas ? 0 : 1;
    } else if (opts.importedCharacter) {
      if (this.lastStaticChar !== opts.importedCharacter) {
        const dims = this.uploadSourceToTexture(this.artTex, opts.importedCharacter, false);
        this.artW = dims.w;
        this.artH = dims.h;
        this.lastStaticChar = opts.importedCharacter;
      }
      artPremul = 0;
    }

    const baseArtScale = computeArtAspectScale(this.artW, this.artH, this.cardAspect);
    // Frozen snapshots & imported single-character cutouts are already optically normalized via
    // normalizeSubjectToCardCanvas; only apply live inner-margin fallback for un-normalized live feeds.
    const innerFitGain =
      opts.useLive2dSubject && !opts.isFrozenCanvas && opts.depth <= 0.15
        ? 1.15 - Math.max(0, opts.depth) * 0.4
        : 1.0;
    const artScale = {
      scaleX: baseArtScale.scaleX * innerFitGain,
      scaleY: baseArtScale.scaleY * innerFitGain,
    };
    const bgScale = computeArtAspectScale(this.bgW, this.bgH, this.cardAspect);

    gl.disable(gl.BLEND);
    gl.bindVertexArray(this.quadVao);

    // Shared card shader setup
    gl.useProgram(this.cardProgram);
    this.bindTex(0, this.artTex);
    this.bindTex(1, this.bgTex);
    this.bindTex(2, this.uiTex);
    this.bindTex(3, this.nearFbo.tex);
    this.bindTex(4, this.wideFbo.tex);
    this.bindTex(5, this.structureTex);

    gl.uniform1f(this.uCard.hasStructure, !opts.useLive2dSubject && this.hasCustomStructure ? 1 : 0);
    gl.uniform1f(this.uCard.artPremul, artPremul);
    gl.uniform1f(this.uCard.cardAspect, this.cardAspect);
    gl.uniform2f(this.uCard.artScale, artScale.scaleX, artScale.scaleY);
    gl.uniform2f(this.uCard.bgScale, bgScale.scaleX, bgScale.scaleY);
    gl.uniform2f(this.uCard.artTexel, 1 / Math.max(1, this.artW), 1 / Math.max(1, this.artH));
    gl.uniform2f(this.uCard.view, viewX, viewY);
    gl.uniform1f(this.uCard.depth, opts.depth);
    gl.uniform1f(this.uCard.contourBrightness, opts.contourGlow);
    gl.uniform1f(this.uCard.foilPower, opts.foilPower);
    gl.uniform1f(this.uCard.pixelWidth, 1 / Math.max(1, this.canvas.width));
    gl.uniform1f(this.uCard.volumetricMode, opts.volumetricMode ? 1 : 0);
    gl.uniform1f(this.uCard.extrusion, Math.max(0, Math.min(1, opts.extrusionStrength ?? 0)));
    gl.uniform1f(this.uCard.transparentBg, opts.transparentBg ? 1 : 0);

    // Pass 1: HDR contour emission extraction
    gl.uniform1f(this.uCard.glowPass, 1);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.emissionFbo.fbo);
    gl.viewport(0, 0, this.emissionFbo.w, this.emissionFbo.h);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    // Pass 2-5: Two-scale separable HDR Gaussian bloom
    this.runBlurPass(this.emissionFbo, this.tempFbo, 1.2, 0);
    this.runBlurPass(this.tempFbo, this.nearFbo, 0, 1.2);
    this.runBlurPass(this.nearFbo, this.wideTempFbo, 5.0, 0);
    this.runBlurPass(this.wideTempFbo, this.wideFbo, 0, 2.5);

    // Pass 6: Final composite with filmic HDR display mapping onto transparent 160% overscan canvas
    gl.useProgram(this.cardProgram);
    this.bindTex(0, this.artTex);
    this.bindTex(1, this.bgTex);
    this.bindTex(2, this.uiTex);
    this.bindTex(3, this.nearFbo.tex);
    this.bindTex(4, this.wideFbo.tex);
    this.bindTex(5, this.structureTex);
    gl.uniform1f(this.uCard.glowPass, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.drawArrays(gl.TRIANGLES, 0, 6);

    gl.bindVertexArray(null);
  }

  public dispose(): void {
    this.disposed = true;
    this.canvas.removeEventListener('webglcontextlost', this.handleContextLost);
    if (!this.contextLost) {
      const gl = this.gl;
      for (const f of [
        this.emissionFbo,
        this.tempFbo,
        this.nearFbo,
        this.wideTempFbo,
        this.wideFbo,
      ]) {
        if (f) {
          gl.deleteFramebuffer(f.fbo);
          gl.deleteTexture(f.tex);
        }
      }
      gl.deleteTexture(this.artTex);
      gl.deleteTexture(this.bgTex);
      gl.deleteTexture(this.uiTex);
      gl.deleteTexture(this.structureTex);
      gl.deleteBuffer(this.quadVbo);
      gl.deleteVertexArray(this.quadVao);
      gl.deleteProgram(this.cardProgram);
      gl.deleteProgram(this.blurProgram);
    }
    this.parallaxScratchCanvas = null;
    this.parallaxScratchCtx = null;
  }
}
