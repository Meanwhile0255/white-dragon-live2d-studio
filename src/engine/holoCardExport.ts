/**
 * Standalone Self-Contained Offline HTML Holo Card & 3D Acrylic Brick Exporter
 *
 * Packages ANY normalized Live2D character pose (or external transparent character PNG /
 * multi-layer card pack) into a single zero-CDN `.html` collectible featuring:
 * - Instant switching between classic `2.5D Flat Card` and `3D Transparent Acrylic Slab`
 * - 6-sided translucent optical PMMA crystal block (all 12 edges + 360° see-through rear view)
 * - WebGL2 HDR holographic rainbow foil, real-time silhouette/Sobel contour bloom, signed Depth (-3..+3)
 * - Steady fixed orientation with 360° drag-and-park, click-to-flip, Arrow keys, Immersive & Gyro motion
 *
 * Reusable directly from BOTH the browser Studio UI AND the Node CLI pipeline (`scripts/build-holo-card.mjs`).
 * Adapted from LerSent001/holo-card (MIT License; creative inspiration @乌托邦的香蕉).
 */

function clampFinite(value: number, min: number, max: number, fallback: number): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.max(min, Math.min(max, value));
}

const DEFAULT_LABELS = {
  title: '2.5D Holo Card & 3D Acrylic Brick', flat: '2.5D Flat Card', slab: '3D Acrylic Brick',
  depth: 'Depth', thickness: 'Thickness', glow: 'Contour glow', flip: 'Flip', recenter: 'Recenter',
  motion: 'Motion', gyroDenied: 'Allow motion access and try again.', gyroUnsupported: 'No motion sensor detected.',
  gyroHttps: 'HTTPS required for gyroscope motion', hint: 'Drag 360° to inspect · Click to flip · Arrow keys rotate',
  immersive: 'Enter immersive mode', exitImmersive: 'Exit immersive mode', renderFailed: 'WebGL2 unavailable',
  back: 'Card back',
};

export interface StandaloneHoloCardPayload {
  locale?: string;
  labels?: typeof DEFAULT_LABELS;
  name: string;
  aspect: number;
  displayMode?: 'flat' | 'slab';
  depth: number;
  thickness?: number;
  transparentAcrylic?: boolean;
  contourGlow: number;
  foilPower: number;
  characterDataUrl: string;
  backgroundDataUrl?: string | null;
  uiDataUrl?: string | null;
  backDataUrl?: string | null;
  structureDataUrl?: string | null;
}

function escapeHtml(s: string): string {
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonInline(obj: unknown): string {
  return JSON.stringify(obj).replace(/</g, '\\u003c').replace(/>/g, '\\u003e');
}

/**
 * Pure, DOM-free generator returning a complete, zero-dependency, offline-runnable `.html`
 * 2.5D Holo Card + 3D Transparent Acrylic Brick collectible.
 */
export function buildStandaloneHoloCardHtml(payload: StandaloneHoloCardPayload): string {
  const rawName = payload.name.trim() || 'Live2D Collectible';
  const safeName = escapeHtml(rawName);
  const labels = payload.labels ?? DEFAULT_LABELS;
  const label = (key: keyof typeof DEFAULT_LABELS) => escapeHtml(labels[key]);
  const aspect = Number.isFinite(payload.aspect) ? Math.max(0.75, Math.min(2.0, payload.aspect)) : 1.4;
  const depth = clampFinite(payload.depth, -3, 3, 0);
  const rawThickness = clampFinite(payload.thickness ?? 28, 0, 48, 28);
  const displayMode: 'flat' | 'slab' =
    payload.displayMode ?? (rawThickness > 0 ? 'slab' : 'flat');
  const thickness = displayMode === 'slab' ? Math.max(8, rawThickness) : rawThickness;
  const transparentAcrylic = payload.transparentAcrylic ?? displayMode === 'slab';
  const contourGlow = clampFinite(payload.contourGlow, 0, 3, 0.45);
  const foilPower = clampFinite(payload.foilPower, 0, 1.5, 1.0);

  const manifestJson = safeJsonInline({
    name: rawName,
    aspect,
    displayMode,
    depth,
    thickness: Math.max(8, thickness || 28),
    transparentAcrylic,
    contourGlow,
    foilPower,
    hasStructure: Boolean(payload.structureDataUrl),
    assets: {
      character: payload.characterDataUrl,
      background: payload.backgroundDataUrl || null,
      ui: payload.uiDataUrl || null,
      back: payload.backDataUrl || null,
      structure: payload.structureDataUrl || null,
    },
  });

  const initialSlabPx = displayMode === 'slab' ? Math.round(thickness) : 0;

  return `<!DOCTYPE html>
<html lang="${escapeHtml(payload.locale ?? 'en')}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover" />
<title>${safeName} · ${label('title')}</title>
<style>
*{box-sizing:border-box}
html,body{margin:0;width:100%;height:100%;background:#101219;color:#dfe6ee;font-family:system-ui,-apple-system,sans-serif;overflow:hidden}
.room{position:relative;height:100svh;background:radial-gradient(ellipse at 50% 44%,#252a38,#101219 78%)}
.stage{position:relative;width:100%;height:calc(100% - 228px);display:grid;place-items:center;perspective:1320px;isolation:isolate;padding-top:env(safe-area-inset-top)}
.card{position:relative;width:min(76vw,390px,calc((100svh - 260px)/${aspect.toFixed(4)}));aspect-ratio:1/${aspect.toFixed(4)};transform-style:preserve-3d;will-change:transform;cursor:grab;touch-action:none;user-select:none;outline:none}
.card:active{cursor:grabbing}
.card:focus-visible{outline:2px solid #7dd3fc;outline-offset:12px;border-radius:12px}
.face{position:absolute;inset:0;border-radius:4.5%/3.2%;backface-visibility:hidden;-webkit-backface-visibility:hidden}
.char-plane{transform:translateZ(0.25px);overflow:visible;background:transparent;box-shadow:0 0 0 1px #ffffff16,0 30px 65px #000b}
.char-plane canvas{position:absolute;width:160%;height:160%;max-width:none;left:-30%;top:-30%;pointer-events:none}
.front-glass{display:none;pointer-events:none;border-radius:4px;transform:translateZ(calc(var(--slab,28px)/2));background:linear-gradient(140deg,#ffffff14,#bae6fd04 52%,#e0f2fe12);box-shadow:inset 0 0 0 1.5px #f0faff94,inset 0 1px 20px #c8eeff29,inset 0 -1px 16px #ffffff1f}
.back{visibility:hidden;transform:rotateY(180deg) translateZ(0.25px);overflow:hidden;background:radial-gradient(circle at 50% 44%,#1b2d68,#0c1538 78%);box-shadow:inset 0 0 0 1.5px #fde68a55,0 30px 65px #000b}
.back img{width:100%;height:100%;object-fit:fill;display:block}
.back-fallback{display:grid;place-items:center;width:100%;height:100%;color:#fde68a;font:700 13px/1.4 ui-monospace,monospace;letter-spacing:.22em;text-transform:uppercase;text-align:center;padding:24px}
.wall{display:none;position:absolute;pointer-events:none;box-shadow:inset 0 0 0 1px #ebf8ff66;align-items:center;justify-content:center;overflow:hidden}
.wall-r{top:0;left:100%;width:var(--slab,28px);height:100%;transform:translateX(-50%) rotateY(90deg);background:linear-gradient(90deg,#ffffffb8,#bae8ff56 8%,#c4e4ff1c 28%,#e2f6ff3d 50%,#acd8ff16 78%,#ffffffad)}
.wall-l{top:0;left:0;width:var(--slab,28px);height:100%;transform:translateX(-50%) rotateY(-90deg);background:linear-gradient(270deg,#ffffffb8,#bae8ff56 8%,#c4e4ff1c 28%,#e2f6ff3d 50%,#acd8ff16 78%,#ffffffad)}
.wall-t{top:0;left:0;width:100%;height:var(--slab,28px);transform:translateY(-50%) rotateX(90deg);background:linear-gradient(0deg,#ffffffb8,#bae8ff56 8%,#c4e4ff1c 28%,#e2f6ff3d 50%,#acd8ff16 78%,#ffffffad)}
.wall-b{top:100%;left:0;width:100%;height:var(--slab,28px);transform:translateY(-50%) rotateX(-90deg);background:linear-gradient(180deg,#ffffffb8,#bae8ff56 8%,#c4e4ff1c 28%,#e2f6ff3d 50%,#acd8ff16 78%,#ffffffad)}
.wall-label{writing-mode:vertical-rl;font:700 9px ui-monospace,monospace;letter-spacing:.24em;text-transform:uppercase;color:#f0f9ffb8;white-space:nowrap}
.slab-mode .wall{display:flex;backface-visibility:visible;-webkit-backface-visibility:visible}
.slab-mode .front-glass{display:block;backface-visibility:visible;-webkit-backface-visibility:visible}
.slab-mode .char-plane{border-radius:4px;box-shadow:none;transform:translateZ(var(--char-z,0px));backface-visibility:visible;-webkit-backface-visibility:visible}
.slab-mode .back{border-radius:4px;transform:rotateY(180deg) translateZ(calc(var(--slab,28px)/2));backface-visibility:visible;-webkit-backface-visibility:visible;visibility:visible!important;background:linear-gradient(142deg,#e8f6ff17,#bae6fd05 48%,#ffffff17);box-shadow:inset 0 0 0 1.25px #e2f4ff70,inset 0 0 22px #bae6fd14,0 32px 72px #0006}
.slab-mode .back img,.slab-mode .back-fallback{display:none}
.controls{position:absolute;bottom:max(14px,env(safe-area-inset-bottom));left:50%;transform:translateX(-50%);width:min(416px,92vw);display:grid;grid-template-columns:92px 1fr 48px;gap:8px 12px;align-items:center;padding:14px 16px;background:#161a23de;border:1px solid #ffffff1c;border-radius:20px;font-size:12px;backdrop-filter:blur(14px)}
.mode-tabs{grid-column:1/-1;display:grid;grid-template-columns:1fr 1fr;gap:4px;padding:3px;border-radius:999px;background:#ffffff12;border:1px solid #ffffff14;margin-bottom:2px}
.mode-tabs button{height:28px;border:none;border-radius:999px;background:transparent;color:#cbd5e1;font:600 11.5px system-ui,sans-serif;cursor:pointer}
.mode-tabs button[data-mode="flat"][aria-pressed="true"]{background:#38bdf8;color:#081226}
.mode-tabs button[data-mode="slab"][aria-pressed="true"]{background:#fbbf24;color:#1c1304}
.controls input{width:100%;accent-color:#38bdf8}
#thickness{accent-color:#fbbf24}
.controls output{text-align:right;font-variant-numeric:tabular-nums;color:#cbd5e1}
.slab-only{display:none}
.is-slab .slab-only{display:block}
.actions{grid-column:1/-1;display:flex;gap:8px;margin-top:2px}
.actions button{flex:1;min-height:34px;border:1px solid #ffffff22;border-radius:999px;background:#ffffff14;color:#e2e8f0;font:600 11.5px system-ui,sans-serif;cursor:pointer}
.actions button[aria-pressed="true"]{background:#38bdf8;color:#081226;border-color:#38bdf8}
.hint{grid-column:1/-1;margin:0;font-size:10.5px;color:#94a3b8;text-align:center}
.eye{position:fixed;z-index:20;top:calc(14px + env(safe-area-inset-top));right:calc(14px + env(safe-area-inset-right));width:38px;height:38px;border-radius:50%;border:1px solid #ffffff26;background:#1c202ac8;color:#e2e8f0;cursor:pointer;font-size:15px;display:grid;place-items:center;backdrop-filter:blur(8px)}
.immersive .controls{display:none}
.immersive .stage{height:100%}
.immersive .card{width:min(84vw,450px,calc(82svh/${aspect.toFixed(4)}))}
.room{display:grid;grid-template-rows:minmax(0,1fr) auto;align-items:center;justify-items:center;gap:6px;padding:8px max(10px,env(safe-area-inset-right)) max(10px,env(safe-area-inset-bottom)) max(10px,env(safe-area-inset-left))}
.stage{height:100%;min-height:0;min-width:0;container-type:size}
.card{width:min(78cqw,460px,calc(82cqh/${aspect.toFixed(4)}))}
.controls{position:static;transform:none;max-height:50svh;overflow:auto;overscroll-behavior:contain;grid-template-columns:minmax(0,auto) minmax(60px,1fr) auto;gap:6px 10px;font-size:13px;max-width:100%}
.controls input{min-width:0;min-height:24px}
.mode-tabs button,.actions button{height:auto;min-height:40px;line-height:1.25}
.eye{width:44px;height:44px;display:grid;place-items:center}.eye[hidden]{display:none}
.hint{font-size:12px;line-height:1.4}
@media(orientation:landscape) and (min-width:520px){
  .room{grid-template-columns:minmax(0,1fr) min(46vw,420px);grid-template-rows:minmax(0,1fr);gap:12px}
  .controls{max-height:100%;width:100%;padding:12px}
  .eye{right:auto;left:max(10px,env(safe-area-inset-left))}
}
.immersive .room{grid-template:1fr/1fr;padding:0}
.immersive .card{width:min(84cqw,530px,calc(82cqh/${aspect.toFixed(4)}))}
@media(prefers-reduced-motion:reduce){*{transition:none!important}}
</style>
</head>
<body class="${displayMode === 'slab' ? 'is-slab' : ''}">
<div class="room">
  <button id="immersive" class="eye" type="button" aria-pressed="false" aria-label="${label('immersive')}" title="${label('immersive')}"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M2 12Q12 -4 22 12Q12 28 2 12Z"/><circle cx="12" cy="12" r="3"/></svg></button>
  <div class="stage">
    <div class="card ${displayMode === 'slab' ? 'slab-mode' : ''}" tabindex="0" role="button" aria-label="${safeName} ${label('title')}" style="--slab:${initialSlabPx}px">
      <div class="face back">${payload.backDataUrl ? `<img alt="${label('back')}" />` : `<div class="back-fallback">✦ ${safeName} ✦</div>`}</div>
      <div class="wall wall-r"><span class="wall-label" id="wallLabelR">LIVE2D CRYSTAL · ${Math.round(Math.max(8, thickness || 28))}MM</span></div>
      <div class="wall wall-l"><span class="wall-label" style="transform:rotate(180deg)">${safeName} · ACRYLIC EDITION</span></div>
      <div class="wall wall-t"></div>
      <div class="wall wall-b"></div>
      <div class="face char-plane"><canvas></canvas></div>
      <div class="face front-glass"></div>
    </div>
  </div>
  <div class="controls">
    <div class="mode-tabs" role="group" aria-label="${label('title')}">
      <button type="button" data-mode="flat" aria-pressed="${displayMode === 'flat'}">${label('flat')}</button>
      <button type="button" data-mode="slab" aria-pressed="${displayMode === 'slab'}">${label('slab')}</button>
    </div>
    <label for="depth">${label('depth')}</label>
    <input id="depth" type="range" min="-3" max="3" step="0.05" value="${depth.toFixed(2)}" />
    <output for="depth">${depth > 0 ? '+' : ''}${depth.toFixed(2)}×</output>
    <label for="thickness" class="slab-only">${label('thickness')}</label>
    <input id="thickness" class="slab-only" type="range" min="8" max="48" step="2" value="${Math.round(Math.max(8, thickness || 28))}" />
    <output for="thickness" class="slab-only">${Math.round(Math.max(8, thickness || 28))}mm</output>
    <label for="glow">${label('glow')}</label>
    <input id="glow" type="range" min="0" max="3" step="0.05" value="${contourGlow.toFixed(2)}" />
    <output for="glow">${contourGlow.toFixed(2)}×</output>
    <div class="actions">
      <button id="flip" type="button">${label('flip')}</button>
      <button id="motion" type="button" aria-pressed="false">${label('motion')}</button>
      <button id="reset" type="button">${label('recenter')}</button>
    </div>
    <p id="hint" class="hint" role="status">${label('hint')}</p>
  </div>
</div>
<script>
// Self-contained Live2D 2.5D Holo Card & 3D Acrylic Brick Viewer
// MIT attribution: LerSent001/holo-card (@乌托邦的香蕉) & maobao-ai/banana3-25d-parallax (@maobao_ai)
const MANIFEST = ${manifestJson};
const labels = ${safeJsonInline(labels)};
const canvas = document.querySelector('canvas');
const card = document.querySelector('.card');
const charPlane = document.querySelector('.char-plane');
const back = document.querySelector('.back');
const backImg = back.querySelector('img');
const hint = document.querySelector('#hint');
const depthInput = document.querySelector('#depth');
const thicknessInput = document.querySelector('#thickness');
const glowInput = document.querySelector('#glow');
const wallLabelR = document.querySelector('#wallLabelR');
const motionBtn = document.querySelector('#motion');
const immersiveBtn = document.querySelector('#immersive');
const modeBtns = Array.from(document.querySelectorAll('.mode-tabs button'));

if (backImg && MANIFEST.assets.back) backImg.src = MANIFEST.assets.back;

let mode = MANIFEST.displayMode;
let depth = MANIFEST.depth;
let thickness = MANIFEST.thickness;
let glow = MANIFEST.contourGlow;
const foilPower = MANIFEST.foilPower;
let dirty = true;

function updateCharZ(){
  if (mode !== 'slab') { card.style.setProperty('--char-z', '0.25px'); return; }
  const half = thickness * 0.5;
  const z = depth <= 0 ? (depth / 3) * Math.max(2, half - 3) : half + depth * Math.max(6, thickness * 0.25);
  card.style.setProperty('--char-z', z.toFixed(2) + 'px');
}

function applyMode(nextMode, animateTilt){
  mode = nextMode;
  const isSlab = mode === 'slab';
  document.body.classList.toggle('is-slab', isSlab);
  card.classList.toggle('slab-mode', isSlab);
  card.style.setProperty('--slab', (isSlab ? thickness : 0.4) + 'px');
  modeBtns.forEach(b => b.setAttribute('aria-pressed', String(b.dataset.mode === mode)));
  if (wallLabelR) wallLabelR.textContent = 'LIVE2D CRYSTAL · ' + Math.round(thickness) + 'MM';
  updateCharZ();
  if (animateTilt && typeof m !== 'undefined') {
    m.tx = isSlab ? -6 : 0;
    m.ty = m.base + (isSlab ? -26 : 0);
  }
  dirty = true;
}

modeBtns.forEach(b => b.addEventListener('click', () => applyMode(b.dataset.mode, true)));
depthInput.addEventListener('input', () => {
  depth = Number(depthInput.value);
  document.querySelector('output[for="depth"]').value = (depth > 0 ? '+' : '') + depth.toFixed(2) + '×';
  updateCharZ();
  dirty = true;
});
thicknessInput.addEventListener('input', () => {
  thickness = Number(thicknessInput.value);
  document.querySelector('output[for="thickness"]').value = Math.round(thickness) + 'mm';
  applyMode(mode, false);
});
glowInput.addEventListener('input', () => {
  glow = Number(glowInput.value);
  document.querySelector('output[for="glow"]').value = glow.toFixed(2) + '×';
  dirty = true;
});
immersiveBtn.addEventListener('click', () => {
  const on = document.body.classList.toggle('immersive');
  immersiveBtn.setAttribute('aria-pressed', String(on));
  immersiveBtn.title = on ? labels.exitImmersive : labels.immersive;
  immersiveBtn.setAttribute('aria-label',immersiveBtn.title);
});
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    document.body.classList.remove('immersive');
    immersiveBtn.setAttribute('aria-pressed', 'false');
    immersiveBtn.title = labels.immersive;
    immersiveBtn.setAttribute('aria-label',immersiveBtn.title);
  }
});

const VERT = \`#version 300 es
precision highp float;
layout(location=0) in vec2 a_pos;
out vec2 v_uv;
void main(){v_uv=a_pos*.5+.5;gl_Position=vec4(a_pos,0.,1.);}\`;

const FRAG = \`#version 300 es
precision highp float;
in vec2 v_uv;
uniform sampler2D u_art,u_bg,u_ui,u_near,u_wide,u_struct;
uniform float u_hasStruct,u_hasBg,u_hasUi,u_aspect,u_depth,u_glow,u_foil,u_pass,u_px,u_vol,u_ext;
uniform vec2 u_view,u_artTexel;
out vec4 outColor;
vec4 encodeHDR(vec3 c){float m=clamp(ceil(max(max(c.r,c.g),c.b)/64.*255.)/255.,1./255.,1.);return vec4(c/(64.*m),m);}
vec3 decodeHDR(vec4 c){return c.rgb*c.a*64.;}
vec3 rainbow(float t){return .52+.48*cos(6.28318*(t+vec3(0.,.33,.67)));}
float hash(vec2 p){return fract(sin(dot(p,vec2(127.1,311.7)))*43758.5453);}
float band(vec2 p){float f=p.x*.65+p.y*.4+u_view.x*1.9+u_view.y*.85;return pow(max(0.,1.-abs(fract(f+.16)-.5)*2.),3.);}
vec4 sampleArt(vec2 u){float m=step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.);if(m<=0.)return vec4(0.);vec4 c=texture(u_art,u);c.a*=m;return c;}
float luma(vec3 c){return dot(c,vec3(.299,.587,.114));}
float structLine(vec2 u,vec4 c){
  if(c.a<=.01)return 0.;
  if(u_hasStruct>.5)return texture(u_struct,u).a*c.a;
  vec2 dx=vec2(u_artTexel.x*1.8,0.),dy=vec2(0.,u_artTexel.y*1.8);
  vec4 L=sampleArt(u-dx),R=sampleArt(u+dx),D=sampleArt(u-dy),U=sampleArt(u+dy);
  float rim=smoothstep(.04,.5,c.a-min(min(L.a,R.a),min(D.a,U.a)));
  float g=length(vec2(luma(R.rgb)*R.a-luma(L.rgb)*L.a,luma(U.rgb)*U.a-luma(D.rgb)*D.a));
  return clamp(max(rim*.95,smoothstep(.18,.46,g)*smoothstep(.35,.75,c.a)*.78),0.,1.)*c.a;
}
void main(){
  vec2 p=(v_uv-.5)*1.6+.5;
  vec2 edge=abs((p-.5)*vec2(1.,u_aspect))-(vec2(.5,u_aspect*.5)-vec2(.045));
  float cardMask=1.-smoothstep(-u_px,u_px,length(max(edge,0.))+min(max(edge.x,edge.y),0.)-.045);
  float fgMask=u_depth>0.?1.:cardMask;
  float pScale=u_vol>.5?.016:(u_depth<0.?.06:.08);
  vec2 a=p-u_view*pScale*u_depth;
  vec2 u=p-u_view*.14*max(u_depth,0.);
  vec2 b=(p-.5)*.58+.5-u_view*.25;
  vec4 ch=sampleArt(a);ch.a*=fgMask;
  float phase=p.x*.62+p.y*.36+u_view.x*1.9+u_view.y*.8;
  vec3 spec=rainbow(phase*2.2);float light=band(p);
  float micro=pow(hash(floor(p*vec2(620.,868.))),28.);
  if(u_vol>.5){
    vec3 extRgb=vec3(0.);float extA=0.;
    if(u_ext>.02&&ch.a<.98){
      vec2 ev=u_view*(.04*u_ext);
      for(int k=1;k<=6;k++){
        float f=float(k)/6.;vec4 r=sampleArt(a+ev*f);float ha=r.a*fgMask;
        if(ha>.2){
          float bv=exp(-pow(f-.32,2.)*18.);
          vec3 ce=mix(r.rgb*.28+vec3(.58,.78,.94),spec*.55+vec3(.55,.75,.92),.5+bv*.35)+vec3(.28,.36,.48)*bv*(.55+light*.55);
          float sa=clamp(ha*(.62-f*.28),0.,.62);float rem=1.-extA;
          extRgb+=ce*sa*rem;extA+=sa*rem;if(extA>.86)break;
        }
      }
      if(extA>.001)extRgb/=extA;
    }
    float bA=clamp(ch.a+extA*(1.-ch.a),0.,1.);
    if(bA<=.001){outColor=u_pass>.5?encodeHDR(vec3(0.)):vec4(0.);return;}
    vec3 base=ch.rgb*ch.a+extRgb*extA*(1.-ch.a);
    base=mix(base,base*(.68+spec*.66)+spec*.07*bA,light*.46*u_foil);
    float line=structLine(a,ch);
    vec3 em=(spec*.85+vec3(.15))*line*smoothstep(.025,.42,light)*max(u_foil,.35)*40.*u_glow*fgMask;
    float glare=pow(max(0.,1.-length((p-vec2(.5+u_view.x,.6+u_view.y))*vec2(1.,.75))),5.);
    base+=(vec3(glare*.13)+spec*micro*light*.08)*u_foil*bA;base/=max(bA,.0001);
    if(u_pass>.5){outColor=encodeHDR(max(em-vec3(1.),vec3(0.)));return;}
    vec3 bloom=(decodeHDR(texture(u_near,v_uv))*.55+decodeHDR(texture(u_wide,v_uv))*.8)*fgMask*line;
    vec3 lin=pow(clamp(base,0.,1.),vec3(2.2));
    vec3 comb=1.-(1.-lin)*exp(-(em*.38+bloom*.85));
    outColor=vec4(pow(clamp(comb,0.,1.),vec3(1./2.2))*bA,bA);return;
  }
  vec3 fallbackBg=mix(vec3(.07,.12,.29),vec3(.03,.05,.12),clamp(length(p-vec2(.5,.44))*1.3,0.,1.));
  vec3 bgRgb=u_hasBg>.5?texture(u_bg,clamp(b,0.,1.)).rgb:fallbackBg;
  float baseA=cardMask+(1.-cardMask)*ch.a;
  vec3 base=mix(bgRgb*cardMask,ch.rgb,ch.a);
  float um=0.;vec3 uiRgb=vec3(0.);
  if(u_hasUi>.5){
    vec4 uiS=texture(u_ui,clamp(u,0.,1.));
    vec2 uiE=abs((u-.5)*vec2(1.,u_aspect))-(vec2(.5,u_aspect*.5)-vec2(.045));
    float uiMask=1.-smoothstep(-u_px,u_px,length(max(uiE,0.))+min(max(uiE.x,uiE.y),0.)-.045);
    um=uiS.a*step(0.,u.x)*step(u.x,1.)*step(0.,u.y)*step(u.y,1.)*uiMask*fgMask;
    uiRgb=uiS.a>.001?clamp(uiS.rgb/uiS.a,0.,1.):uiS.rgb;
  }
  float finalA=clamp(baseA+(1.-baseA)*um,0.,1.);
  if(finalA<=.001){outColor=u_pass>.5?encodeHDR(vec3(0.)):vec4(0.);return;}
  base=mix(base,base*(.64+spec*.7)+spec*.07*baseA,light*.48*u_foil);
  float line=structLine(a,ch);
  vec3 em=(spec*.85+vec3(.15))*line*smoothstep(.025,.42,light)*max(u_foil,.35)*40.*u_glow;
  vec2 cell=fract(p*vec2(24.,34.))-.5;float seed=hash(floor(p*vec2(24.,34.)));
  float star=pow(max(0.,1.-abs(cell.x)*18.),14.)*pow(max(0.,1.-abs(cell.y)*2.),6.)+pow(max(0.,1.-abs(cell.y)*18.),14.)*pow(max(0.,1.-abs(cell.x)*2.),6.);
  base+=spec*(star*step(.965,seed)*light*.65+micro*light*.12)*u_foil*(1.-ch.a)*cardMask;
  base=mix(base,uiRgb,um);
  float glare=pow(max(0.,1.-length((p-vec2(.5+u_view.x,.6+u_view.y))*vec2(1.,.75))),5.);
  base+=vec3(glare*.13*u_foil)*finalA;base/=max(finalA,.0001);
  em*=(1.-um)*fgMask;
  if(u_pass>.5){outColor=encodeHDR(max(em-vec3(1.),vec3(0.)));return;}
  vec3 bloom=(decodeHDR(texture(u_near,v_uv))*.55+decodeHDR(texture(u_wide,v_uv))*.8)*fgMask*(1.-um)*line;
  vec3 lin=pow(clamp(base,0.,1.),vec3(2.2));
  vec3 comb=1.-(1.-lin)*exp(-(em*.38+bloom*.85));
  outColor=vec4(pow(clamp(comb,0.,1.),vec3(1./2.2))*finalA,finalA);
}\`;

const BLUR = \`#version 300 es
precision highp float;
in vec2 v_uv;uniform sampler2D u_src;uniform vec2 u_step;out vec4 outColor;
vec3 decodeHDR(vec4 c){return c.rgb*c.a*64.;}
vec4 encodeHDR(vec3 c){float m=clamp(ceil(max(max(c.r,c.g),c.b)/64.*255.)/255.,1./255.,1.);return vec4(c/(64.*m),m);}
void main(){vec3 c=vec3(0.);float t=0.;for(int i=-4;i<=4;i++){float f=float(i);float w=exp(-f*f/8.);c+=decodeHDR(texture(u_src,v_uv+u_step*f))*w;t+=w;}outColor=encodeHDR(c/t);}\`;

function loadImg(src){return new Promise((res,rej)=>{const i=new Image();i.onload=()=>res(i);i.onerror=rej;i.src=src;});}

const m={x:mode==='slab'?-6:0,y:mode==='slab'?-26:0,tx:mode==='slab'?-6:0,ty:mode==='slab'?-26:0,base:0,down:false,px:0,py:0,sx:0,sy:0,moved:false,pid:null};
applyMode(mode, false);

(async function boot(){
  const gl = canvas.getContext('webgl2',{alpha:true,premultipliedAlpha:true,antialias:false});
  if(!gl) throw new Error('WebGL2 unavailable');
  canvas.width = innerWidth < 640 ? 960 : 1280;
  canvas.height = Math.round(canvas.width * MANIFEST.aspect);
  const comp=(t,s)=>{const sh=gl.createShader(t);gl.shaderSource(sh,s);gl.compileShader(sh);return sh;};
  const prog=(fs)=>{const p=gl.createProgram();gl.attachShader(p,comp(gl.VERTEX_SHADER,VERT));gl.attachShader(p,comp(gl.FRAGMENT_SHADER,fs));gl.linkProgram(p);return p;};
  const cardP = prog(FRAG), blurP = prog(BLUR);
  const vao=gl.createVertexArray(), vbo=gl.createBuffer();
  gl.bindVertexArray(vao);gl.bindBuffer(gl.ARRAY_BUFFER,vbo);
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,1,-1,-1,1,-1,1,1,-1,1,1]),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  const mkTex=(img,premul)=>{const t=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL,1);gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,premul?1:0);if(img)gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,img);else gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array(4));return t;};
  const mkFbo=(sc)=>{const w=Math.round(canvas.width*sc),h=Math.round(canvas.height*sc),t=gl.createTexture(),f=gl.createFramebuffer();gl.bindTexture(gl.TEXTURE_2D,t);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);gl.bindFramebuffer(gl.FRAMEBUFFER,f);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,t,0);return{t,f,w,h};};
  const [chImg,bgImg,uiImg,stImg] = await Promise.all([
    loadImg(MANIFEST.assets.character),
    MANIFEST.assets.background ? loadImg(MANIFEST.assets.background) : Promise.resolve(null),
    MANIFEST.assets.ui ? loadImg(MANIFEST.assets.ui) : Promise.resolve(null),
    MANIFEST.assets.structure ? loadImg(MANIFEST.assets.structure) : Promise.resolve(null),
  ]);
  const tArt=mkTex(chImg,false),tBg=mkTex(bgImg,false),tUi=mkTex(uiImg,true),tSt=mkTex(stImg,false);
  const emF=mkFbo(.5),tmpF=mkFbo(.5),nearF=mkFbo(.5),wTmpF=mkFbo(.25),wideF=mkFbo(.25);
  gl.useProgram(cardP);
  ['u_art','u_bg','u_ui','u_near','u_wide','u_struct'].forEach((n,i)=>gl.uniform1i(gl.getUniformLocation(cardP,n),i));
  gl.uniform1f(gl.getUniformLocation(cardP,'u_aspect'),MANIFEST.aspect);
  gl.uniform1f(gl.getUniformLocation(cardP,'u_hasStruct'),stImg?1:0);
  gl.uniform1f(gl.getUniformLocation(cardP,'u_hasBg'),bgImg?1:0);
  gl.uniform1f(gl.getUniformLocation(cardP,'u_hasUi'),uiImg?1:0);
  gl.uniform2f(gl.getUniformLocation(cardP,'u_artTexel'),1/Math.max(1,chImg.naturalWidth),1/Math.max(1,chImg.naturalHeight));
  gl.uniform1f(gl.getUniformLocation(cardP,'u_px'),1/canvas.width);
  const uView=gl.getUniformLocation(cardP,'u_view'),uD=gl.getUniformLocation(cardP,'u_depth'),uG=gl.getUniformLocation(cardP,'u_glow'),uF=gl.getUniformLocation(cardP,'u_foil'),uPass=gl.getUniformLocation(cardP,'u_pass'),uVol=gl.getUniformLocation(cardP,'u_vol'),uExt=gl.getUniformLocation(cardP,'u_ext');
  gl.useProgram(blurP);gl.uniform1i(gl.getUniformLocation(blurP,'u_src'),0);const uStep=gl.getUniformLocation(blurP,'u_step');
  const bind=(i,t)=>{gl.activeTexture(gl.TEXTURE0+i);gl.bindTexture(gl.TEXTURE_2D,t);};
  const blurPass=(s,d,x,y)=>{gl.useProgram(blurP);bind(0,s.t);gl.bindFramebuffer(gl.FRAMEBUFFER,d.f);gl.viewport(0,0,d.w,d.h);gl.uniform2f(uStep,x/s.w,y/s.h);gl.drawArrays(gl.TRIANGLES,0,6);};
  function draw(rx,ry){
    gl.bindVertexArray(vao);gl.useProgram(cardP);
    bind(0,tArt);bind(1,tBg);bind(2,tUi);bind(3,nearF.t);bind(4,wideF.t);bind(5,tSt);
    gl.uniform2f(uView,Math.sin(ry*Math.PI/180)*.65,Math.sin(rx*Math.PI/180)*.65);
    gl.uniform1f(uD,depth);gl.uniform1f(uG,glow);gl.uniform1f(uF,foilPower);
    gl.uniform1f(uVol,mode==='slab'?1:0);gl.uniform1f(uExt,mode==='slab'?thickness/48:0);
    gl.uniform1f(uPass,1);
    gl.bindFramebuffer(gl.FRAMEBUFFER,emF.f);gl.viewport(0,0,emF.w,emF.h);gl.drawArrays(gl.TRIANGLES,0,6);
    blurPass(emF,tmpF,1.2,0);blurPass(tmpF,nearF,0,1.2);blurPass(nearF,wTmpF,5,0);blurPass(wTmpF,wideF,0,2.5);
    gl.useProgram(cardP);bind(0,tArt);bind(1,tBg);bind(2,tUi);bind(3,nearF.t);bind(4,wideF.t);bind(5,tSt);
    gl.uniform1f(uPass,0);gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,canvas.width,canvas.height);gl.drawArrays(gl.TRIANGLES,0,6);
  }
  let motionOn=false,orig=null,sX=0,sY=0;
  const wrap=v=>((v+180)%360+360)%360-180,clamp=v=>Math.max(-28,Math.min(28,v));
  const flip=()=>{m.base+=180;m.tx=mode==='slab'?-6:0;m.ty=m.base+(mode==='slab'?(m.base%360===0?-24:24):0);};
  document.querySelector('#flip').addEventListener('click',flip);
  document.querySelector('#reset').addEventListener('click',()=>{orig=null;sX=sY=0;m.base=0;m.tx=mode==='slab'?-6:0;m.ty=mode==='slab'?-26:0;});
  const onOrient=(e)=>{if(!motionOn||!Number.isFinite(e.beta)||!Number.isFinite(e.gamma))return;if(!orig)orig={b:e.beta,g:e.gamma};const b=wrap(e.beta-orig.b),g=wrap(e.gamma-orig.g),a=(screen.orientation?.angle||0)*Math.PI/180;sX=clamp(-(b*Math.cos(a)+g*Math.sin(a))*.85);sY=clamp((g*Math.cos(a)-b*Math.sin(a))*.85);};
  let motionTimer=0;
  function stopMotion(message){
    motionOn=false;
    clearTimeout(motionTimer);
    removeEventListener('deviceorientation',onOrient);
    motionBtn.setAttribute('aria-pressed','false');
    hint.textContent=message;
  }
  motionBtn.addEventListener('click',async()=>{
    if(motionOn)return stopMotion(labels.hint);
    if(!isSecureContext)return stopMotion(labels.gyroHttps);
    const device=window.DeviceOrientationEvent;
    if(!device)return stopMotion(labels.gyroUnsupported);
    try{
      if(typeof device.requestPermission==='function' && await device.requestPermission()!=='granted')
        return stopMotion(labels.gyroDenied);
    }catch{return stopMotion(labels.gyroDenied)}
    orig=null;motionOn=true;hint.textContent=labels.hint;
    motionBtn.setAttribute('aria-pressed','true');
    addEventListener('deviceorientation',onOrient);
    motionTimer=setTimeout(()=>{if(!orig)stopMotion(labels.gyroUnsupported)},2500);
  });
  card.addEventListener('keydown',(e)=>{if(e.key===' '||e.key==='Enter'){e.preventDefault();flip();}if(e.key==='ArrowLeft')m.ty-=10;if(e.key==='ArrowRight')m.ty+=10;if(e.key==='ArrowUp')m.tx=Math.min(50,m.tx+8);if(e.key==='ArrowDown')m.tx=Math.max(-50,m.tx-8);});
  card.addEventListener('pointerdown',(e)=>{if(m.pid!==null)return;m.pid=e.pointerId;m.down=true;m.px=m.sx=e.clientX;m.py=m.sy=e.clientY;m.moved=false;card.setPointerCapture(e.pointerId);});
  card.addEventListener('pointermove',(e)=>{if(m.down&&m.pid===e.pointerId){if(Math.hypot(e.clientX-m.sx,e.clientY-m.sy)>5)m.moved=true;m.ty+=(e.clientX-m.px)*.65;m.tx=Math.max(-55,Math.min(55,m.tx-(e.clientY-m.py)*.36));m.px=e.clientX;m.py=e.clientY;}});
  const endDrag=(e)=>{if(m.pid!==e.pointerId)return;m.pid=null;m.down=false;if(!m.moved)flip();else m.base=Math.round(m.ty/180)*180;};
  card.addEventListener('pointerup',endDrag);card.addEventListener('pointercancel',endDrag);
  let lx=999,ly=999;
  const easing=matchMedia('(prefers-reduced-motion:reduce)').matches?1:.12;
  function loop(){
    if(motionOn&&!m.down){m.tx=sX;m.ty=m.base+sY;}
    m.x+=(m.tx-m.x)*easing;m.y+=(m.ty-m.y)*easing;
    card.style.transform=\`rotateX(\${m.x}deg) rotateY(\${m.y}deg)\`;
    const isSlab=mode==='slab';
    const vis=Math.cos(m.y*Math.PI/180)*Math.cos(m.x*Math.PI/180)>.001;
    charPlane.style.visibility=(vis||isSlab)?'visible':'hidden';
    back.style.visibility=(!vis||isSlab)?'visible':'hidden';
    if((vis||isSlab)&&(dirty||Math.abs(m.x-lx)>.015||Math.abs(m.y-ly)>.015)){draw(m.x,m.y);dirty=false;lx=m.x;ly=m.y;}
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})().catch(()=>{
  hint.textContent=labels.renderFailed;
  document.querySelectorAll('.controls button,.controls input').forEach(el=>el.disabled=true);
  immersiveBtn.hidden=true;
});
</script>
</body>
</html>`;
}

/**
 * Crops any source canvas/image cleanly to match the target card aspect ratio (`5:7` etc.)
 * and returns a PNG data URL (straight RGBA alpha) for embedding into the standalone HTML export.
 */
export function captureCroppedCardLayerDataUrl(
  source: HTMLCanvasElement | HTMLImageElement,
  aspect: number,
  targetWidth = 900
): string {
  const srcW = source instanceof HTMLImageElement ? source.naturalWidth || source.width : source.width;
  const srcH = source instanceof HTMLImageElement ? source.naturalHeight || source.height : source.height;
  const outW = targetWidth;
  const outH = Math.round(targetWidth * aspect);
  const out = document.createElement('canvas');
  out.width = outW;
  out.height = outH;
  const ctx = out.getContext('2d');
  if (!ctx || srcW <= 0 || srcH <= 0) return out.toDataURL('image/png');

  const srcAspect = srcH / srcW;
  let sx = 0;
  let sy = 0;
  let sw = srcW;
  let sh = srcH;
  if (srcAspect < aspect) {
    sw = srcH / aspect;
    sx = (srcW - sw) * 0.5;
  } else if (srcAspect > aspect) {
    sh = srcW * aspect;
    sy = (srcH - sh) * 0.5;
  }
  ctx.drawImage(source, sx, sy, sw, sh, 0, 0, outW, outH);
  return out.toDataURL('image/png');
}
