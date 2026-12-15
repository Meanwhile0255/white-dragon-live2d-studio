// SAR 3D card: holo-card-3d's single-card renderer driven by the live LangCore Live2D head, or by card art,
// effects and whole cards from the card library (SarLibraryPanel: built-in, saved in this browser, or followed
// GitHub repos). Opened from the top toolbar. Owns its own Live2D renderer, so the main stage is untouched.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CardGuide } from '../components/CardGuide';
import { createPortal } from 'react-dom';
import { Library, Maximize2, Minimize2, Pause, Play, RotateCcw, Save, Video, X } from 'lucide-react';
import { Live2DWebGLRenderer } from '../engine/webglRenderer';
import { parseRigManifest } from '../characters/parseRig';
import { DEFAULT_CHARACTER_ID, findCharacterPack } from '../characters/registry';
import { useI18n } from '../i18n/translations';
import { createSarRenderer, type SarPalette, type SarRenderer } from './sarRenderer';
import { createSarLayers, type SarLayers } from './sarLayers';
import { SAR_CARD_COPY } from './sarCardI18n';
import { SAR_WORKSHOP_COPY } from './sarWorkshopI18n';
import {
  BUILTIN_EFFECTS,
  COLOR_KEYS,
  DEFAULT_FACE,
  DEFAULT_SETTINGS,
  FILE_SUFFIX,
  LIMITS,
  hexToVec,
  newId,
  type SarEffect,
  type SarFace,
  type SarFit,
  type SarItem,
} from './sarPresets';
import { deleteItem, downloadItem, getItem, imageFileToDataUrl, importFiles, listItems, onItemsChange, saveItem } from './sarWorkshopStore';
import { SarLibraryPanel, type InUseSlot, type LibraryRepo, type LibraryTab } from './SarLibraryPanel';
import { MAX_REPOS, fetchRepoCards, loadFavorites, loadRepos, normalizeRepo, saveFavorites, saveRepos } from './sarLibraryStore';
import {
  applySarLostPointerCapture,
  applySarPointerCancel,
  applySarPointerDown,
  applySarPointerLeave,
  applySarPointerMove,
  applySarPointerUp,
  createSarPointerState,
  resetSarPointerState,
  resolveSarKeyAction,
  runSarVideoExport,
  shouldApplyInitialSarItem,
} from './sarCardInteraction';
import './sarCard.css';

const { sin, cos, PI, min, max, hypot } = Math;
const T = PI * 2;
const ASSET_BASE = `${import.meta.env.BASE_URL}sar-card/`;

interface Cfg {
  back: number;
  angle: number;
  motion: number;
  speed: number;
  holo: number;
  glass: number;
  sand: number;
  depth: number;
}
const DEFAULTS: Cfg = { ...DEFAULT_SETTINGS, holo: 100, glass: 100, sand: 100, depth: 100 };
type GainKey = 'holo' | 'glass' | 'sand' | 'depth';
type SliderKey = GainKey | 'angle' | 'motion' | 'speed';
const GAINS: ReadonlyArray<GainKey> = ['holo', 'glass', 'sand', 'depth'];
const SLIDERS: Record<SliderKey, [number, number, number, string]> = {
  holo: [0, 200, 5, '%'],
  glass: [0, 200, 5, '%'],
  sand: [0, 200, 5, '%'],
  depth: [0, 200, 5, '%'],
  angle: [0, 30, 1, '°'],
  motion: [0, 100, 1, '%'],
  speed: [50, 200, 25, '×'],
};
const fill = (v: number, lo: number, hi: number) => ({ '--fill': `${((v - lo) / (hi - lo)) * 100}%` }) as React.CSSProperties;
const seconds = (speed: number) => Math.round(12000 / speed) / 30;

/** What is on the card. id: 'builtin:N' / 'default' / a workshop item id / 'draft' while an editor is open. */
interface EffectSel {
  id: string;
  data: SarEffect;
}
interface FaceSel {
  id: string;
  data: SarFace;
}
type Panel =
  | { kind: 'face'; prev: FaceSel; editId?: string; name: string }
  | { kind: 'effect'; prev: EffectSel; prevCfg: Cfg; editId?: string; name: string }
  | { kind: 'save'; name: string; author: string };

interface Spring {
  yaw: number; vYaw: number; pitch: number; vPitch: number;
  pull: number; vPull: number; px: number; vPx: number; py: number; vPy: number;
  scale: number; vScale: number;
}
type Pose = Pick<Spring, 'yaw' | 'pitch' | 'pull' | 'px' | 'py' | 'scale'>;
const REST: Pose = { yaw: 0, pitch: 0, pull: 0, px: 0, py: 0, scale: 1 };
const TILT: Pose = { yaw: 17, pitch: -9, pull: 0, px: 0, py: 0, scale: 1 };

function loadImage(src: string) {
  const img = new Image();
  // Published pictures come from GitHub CDNs (CORS *); without this the canvas would be tainted.
  img.crossOrigin = 'anonymous';
  img.src = src;
  return img.decode().then(() => img);
}

function paletteOf(e: SarEffect): SarPalette {
  const c = e.colors;
  return {
    edgeBase: hexToVec(c.edgeBase),
    edgeSpec: hexToVec(c.edgeSpec),
    metalTint: hexToVec(c.metalTint),
    aura: hexToVec(c.aura),
    sand1: hexToVec(c.sand1),
    sand2: hexToVec(c.sand2),
    part1: hexToVec(c.part1),
    part2: hexToVec(c.part2),
    sequins: [hexToVec(c.sequins[0]), hexToVec(c.sequins[1]), hexToVec(c.sequins[2]), hexToVec(c.sequins[3])],
  };
}

const idle = (n: number, angle: number): Pose => ({ yaw: angle * 0.96 * sin(T * n), pitch: -angle * 0.54 * cos(T * n), pull: 0, px: 0, py: 0, scale: 1 });

// Reaching arm of the live LangCore: [swing about the shoulder in radians, reach toward the viewer as a scale].
function armPose(n: number, st: Pose, motion: number): [number, number] {
  const t = T * n, a = motion / 80;
  return [
    a * (0.072 * sin(t + 0.6) + 0.018 * sin(2 * t + 1.9)) + 0.05 * st.pull - 0.0012 * st.pitch,
    a * (0.032 * sin(t - 0.5) + 0.008 * sin(2 * t + 1.1)) + 0.05 * st.pull,
  ];
}

export interface SarCardStageProps {
  onClose: () => void;
  /** Library item (card, face or effect) to put on the card once it has loaded. */
  openItemId?: string;
  /** Read-only items from packages loaded with ?pkg= (langcore.json `sarCards`). */
  remoteItems?: readonly SarItem[];
  /** Mirrors Studio's Params -> Head 9-axis head deformation toggle. */
  head9AxisEnabled?: boolean;
}

const NO_REMOTE: readonly SarItem[] = [];

export function SarCardStage({
  onClose,
  openItemId,
  remoteItems = NO_REMOTE,
  head9AxisEnabled = true,
}: SarCardStageProps) {
  const { locale } = useI18n();
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    node.focus({ preventScroll: true });
    return () => node.close();
  }, []);
  const copy = SAR_CARD_COPY[locale];
  const ws = SAR_WORKSHOP_COPY[locale];
  const [cfg, setCfg] = useState<Cfg>(DEFAULTS);
  const [effect, setEffect] = useState<EffectSel>({ id: 'builtin:0', data: BUILTIN_EFFECTS[0] });
  const [face, setFace] = useState<FaceSel>({ id: 'default', data: DEFAULT_FACE });
  const [panel, setPanel] = useState<Panel | null>(null);
  const [items, setItems] = useState<SarItem[]>([]);
  const [playing, setPlaying] = useState(() => !matchMedia('(prefers-reduced-motion: reduce)').matches);
  const [clean, setClean] = useState(false);
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const exportController = useRef<AbortController | null>(null);
  const exportButton = useRef<HTMLButtonElement>(null);
  const restoreExportFocus = useRef(false);
  // at: where the message shows (the library for card actions, the controls for video export).
  const [msg, setMsg] = useState<{ text: string; ok?: boolean; at?: 'lib' } | null>(null);
  const [libOpen, setLibOpen] = useState(() => !matchMedia('(max-width: 1023px)').matches);
  // Bring the result of a save or import into view even if another category was selected.
  const [recentIds, setRecentIds] = useState<readonly string[]>([]);
  const [saving, setSaving] = useState(false);
  const [readingArt, setReadingArt] = useState(false);
  const artVersion = useRef(0);
  const [libTab, setLibTab] = useState<LibraryTab>('library');
  const [favorites, setFavorites] = useState<Set<string>>(loadFavorites);
  const [repoSpecs, setRepoSpecs] = useState<string[]>(loadRepos);
  const [repoCards, setRepoCards] = useState<Record<string, { status: LibraryRepo['status']; items: SarItem[] }>>({});
  const [syncedAt, setSyncedAt] = useState<number | null>(null);
  const [video, setVideo] = useState<{ url: string; name: string; ext: string } | null>(null);
  const [thumbs, setThumbs] = useState<{ effects: string[]; face: string }>({ effects: [], face: '' });
  const [format, setFormat] = useState('MP4 · 1000×1400 · 30 FPS');

  // Both canvases are created per load: a WebGL context that was released cannot be taken again on the same element.
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const holderRef = useRef<HTMLDivElement>(null);
  const scrubRef = useRef<HTMLInputElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const cfgRef = useRef(cfg);
  cfgRef.current = cfg;
  const palette = useMemo(() => paletteOf(effect.data), [effect.data]);
  const effectRef = useRef({ data: effect.data, palette });
  effectRef.current = { data: effect.data, palette };
  const playingRef = useRef(playing);
  playingRef.current = playing;
  const head9AxisEnabledRef = useRef(head9AxisEnabled);
  head9AxisEnabledRef.current = head9AxisEnabled;
  const busyRef = useRef(false);
  const videoRef = useRef(video);
  videoRef.current = video;
  busyRef.current = exportController.current !== null || busy !== null || video !== null;
  const uRef = useRef(0.046);
  const sarRef = useRef<SarRenderer | null>(null);
  const layersRef = useRef<SarLayers | null>(null);
  const spring = useRef<Spring>({ yaw: 0, vYaw: 0, pitch: 0, vPitch: 0, pull: 0, vPull: 0, px: 0, vPx: 0, py: 0, vPy: 0, scale: 1, vScale: 0 });
  const goal = useRef<Pose>({ ...REST });
  const pointer = useRef(createSarPointerState());
  const mountedRef = useRef(true);
  const videoUrlRef = useRef<string | null>(null);
  const openItemIdRef = useRef(openItemId);
  openItemIdRef.current = openItemId;
  const appliedOpenItemIdRef = useRef<string | null>(null);
  const attemptedLocalIdRef = useRef<string | null>(null);

  useEffect(() => {
    mountedRef.current = true;
    const onBlur = () => resetSarPointerState(pointer.current);
    window.addEventListener('blur', onBlur);
    return () => {
      mountedRef.current = false;
      exportController.current?.abort();
      window.removeEventListener('blur', onBlur);
      if (videoUrlRef.current) {
        URL.revokeObjectURL(videoUrlRef.current);
        videoUrlRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (busy !== null || video !== null) {
      resetSarPointerState(pointer.current);
      restoreExportFocus.current = true;
    } else if (restoreExportFocus.current) {
      // The export trigger is re-mounted after cancellation, failure or preview dismissal.
      restoreExportFocus.current = false;
      const trigger = exportButton.current;
      (trigger?.getClientRects().length && !trigger.disabled ? trigger : dialog.current)?.focus({ preventScroll: true });
    }
  }, [busy, video]);

  const frame = useCallback((n: number, st: Pose, wink: number, c: Cfg = cfgRef.current, eff = effectRef.current) => {
    const sar = sarRef.current, layers = layersRef.current;
    if (!sar || !layers) return;
    const art = layers.paintChar(n, max(-1, min(1, st.yaw / 30)), max(-1, min(1, -st.pitch / 22)), wink, c.motion);
    if (art.fresh) {
      sar.upload('u_mid', art.char);
      sar.upload('u_map', art.map);
    }
    const e = eff.data;
    sar.draw({
      arm: layers.isStatic ? [0, 0] : armPose(n, st, c.motion),
      time: T * n,
      yaw: st.yaw,
      pitch: st.pitch,
      pull: st.pull,
      pullX: st.px,
      pullY: st.py,
      scale: st.scale,
      pattern: e.pattern,
      material: e.material,
      lighting: e.lighting,
      motif: e.motif,
      palette: eff.palette,
      bgMode: c.back,
      holo: c.holo / 100,
      glass: c.glass / 100,
      sand: c.sand / 100,
      glint: c.sand / 100,
      depth: c.depth / 100,
      face: layers.faceBox(),
    });
  }, []);

  /** Crop of the canvas as a small webp, for workshop covers and swatches. */
  const snap = useCallback((sx: number, sy: number, sw: number, sh: number, w: number, h: number) => {
    const k = document.createElement('canvas');
    k.width = w;
    k.height = h;
    const q = k.getContext('2d');
    if (!q || !canvasRef.current) return '';
    q.drawImage(canvasRef.current, sx, sy, sw, sh, 0, 0, w, h);
    const url = k.toDataURL('image/webp', 0.86);
    return url.startsWith('data:image/webp') ? url : k.toDataURL('image/png');
  }, []);
  const cardCover = useCallback(() => {
    frame(0.13, REST, 0);
    return snap(150, 210, 700, 980, 240, 336);
  }, [frame, snap]);
  const effectCover = useCallback(
    (eff = effectRef.current, c = cfgRef.current) => {
      frame(0.13, TILT, 0, c, eff);
      return snap(190, 440, 170, 170, 160, 160);
    },
    [frame, snap]
  );

  const syncTime = useCallback(() => {
    const secs = seconds(cfgRef.current.speed), u = uRef.current;
    if (timeRef.current) timeRef.current.textContent = `${(secs * u).toFixed(1)} / ${secs.toFixed(1)} s`;
    if (scrubRef.current) {
      scrubRef.current.value = String(Math.round(u * 1000));
      scrubRef.current.style.setProperty('--fill', `${u * 100}%`);
    }
  }, []);

  // Load the rig, build the layers, then run the loop.
  useEffect(() => {
    let disposed = false, raf = 0, renderer: Live2DWebGLRenderer | null = null;
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 1400;
    const actor = document.createElement('canvas');
    actor.className = 'sar-actor';
    actor.setAttribute('aria-hidden', 'true');
    holderRef.current?.appendChild(canvas);
    document.body.appendChild(actor);
    canvasRef.current = canvas;
    (async () => {
      const pack = findCharacterPack(DEFAULT_CHARACTER_ID);
      if (!pack) throw new Error('Default character pack missing');
      const [raw, city, body] = await Promise.all([
        fetch(pack.rigUrl).then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.json() as Promise<unknown>;
        }),
        import.meta.env.HAS_SAR_ART ? loadImage(ASSET_BASE + 'city.png') : null,
        import.meta.env.HAS_SAR_ART ? loadImage(ASSET_BASE + 'pose.png') : null,
      ]);
      if (disposed) return;
      const manifest = parseRigManifest(raw, pack.id);
      renderer = new Live2DWebGLRenderer(actor);
      await renderer.loadRig(manifest, pack.render);
      if (disposed) return;
      const layers = createSarLayers({
        renderer,
        actor,
        manifest,
        city,
        body,
        head9AxisEnabled: head9AxisEnabledRef.current,
      });
      const base = paletteOf(BUILTIN_EFFECTS[0]);
      const sar = createSarRenderer(canvas, {
        cardWidth: 0.66,
        aspect: layers.aspect,
        charRect: layers.charRect,
        glints: layers.glints,
        motif: 1,
        lighting: 3,
        ...base,
        studio: [0.05, 0.08, 0.17],
        astro: [0.5, 0.34],
      });
      sar.upload('u_bg', layers.bg);
      sar.upload('u_fg', layers.fg);
      sar.upload('u_spec', layers.spec);
      sarRef.current = sar;
      layersRef.current = layers;
      // Built-in effect swatches and the default face cover, rendered once.
      const effects = BUILTIN_EFFECTS.map((e) => effectCover({ data: e, palette: paletteOf(e) }, DEFAULTS));
      setThumbs({ effects, face: cardCover() });
      setReady(true);
      let last = performance.now();
      const run = (now: number) => {
        raf = requestAnimationFrame(run);
        const dt = min(0.038, max(0.004, (now - last) / 1000));
        last = now;
        if (busyRef.current) return;
        const c = cfgRef.current, s = spring.current, p = pointer.current;
        if (playingRef.current) uRef.current = (uRef.current + dt / seconds(c.speed)) % 1;
        const g = p.hovering || p.dragging ? goal.current : idle(uRef.current, c.angle);
        s.vYaw += ((g.yaw - s.yaw) * 195 - s.vYaw * 17) * dt;
        s.vPitch += ((g.pitch - s.pitch) * 195 - s.vPitch * 17) * dt;
        s.yaw += s.vYaw * dt;
        s.pitch += s.vPitch * dt;
        s.vPull += ((g.pull - s.pull) * 225 - s.vPull * 16) * dt;
        s.vPx += ((g.px - s.px) * 225 - s.vPx * 16) * dt;
        s.vPy += ((g.py - s.py) * 225 - s.vPy * 16) * dt;
        s.pull += s.vPull * dt;
        s.px += s.vPx * dt;
        s.py += s.vPy * dt;
        s.vScale += ((g.scale - s.scale) * 210 - s.vScale * 18) * dt;
        s.scale += s.vScale * dt;
        frame(uRef.current, s, max(0, 1 - Math.abs(now / 1000 - p.pressed - 0.19) * 4));
        syncTime();
      };
      raf = requestAnimationFrame(run);
    })().catch((e: unknown) => {
      console.error(e);
      if (!disposed) setMsg({ text: copy.initFailed(e instanceof Error ? e.message : String(e)) });
    });
    return () => {
      disposed = true;
      cancelAnimationFrame(raf);
      sarRef.current?.dispose();
      sarRef.current = null;
      layersRef.current = null;
      renderer?.dispose();
      canvas.remove();
      actor.remove();
      if (canvasRef.current === canvas) canvasRef.current = null;
    };
    // copy only feeds the error text; the card must not reload on a language switch
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [frame, syncTime, cardCover, effectCover]);

  // Face art: rebuild frame / background / character when the pictures or plate text change.
  const fd = face.data;
  const faceFitRef = useRef(fd.fit);
  faceFitRef.current = fd.fit;
  const faceTitleRef = useRef(fd.title);
  faceTitleRef.current = fd.title;
  useEffect(() => {
    layersRef.current?.setHead9AxisEnabled(head9AxisEnabled);
  }, [head9AxisEnabled]);
  useEffect(() => {
    if (!ready) return;
    let stale = false;
    const load = (u?: string) => (u ? loadImage(u) : Promise.resolve(null));
    Promise.all([load(fd.background), load(fd.frame), load(fd.character)])
      .then(([background, frameImg, character]) => {
        const layers = layersRef.current, sar = sarRef.current;
        if (stale || !layers || !sar) return;
        layers.setFace({ title: fd.title, rarity: fd.rarity, background, frame: frameImg, character, fit: faceFitRef.current });
        sar.upload('u_bg', layers.bg);
        sar.upload('u_fg', layers.fg);
        sar.upload('u_spec', layers.spec);
      })
      .catch((e: unknown) => {
        if (stale) return;
        setMsg({ text: ws.imageFailed('PNG / JPEG / WebP'), at: 'lib' });
      });
    return () => {
      stale = true;
    };
    // fit has its own cheap path below; ws only feeds the error text
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, fd.background, fd.frame, fd.character, fd.title, fd.rarity]);
  useEffect(() => layersRef.current?.setFit(fd.fit), [fd.fit]);

  // The user's workshop library.
  useEffect(() => {
    let live = true;
    const refresh = () =>
      listItems()
        .then((all) => live && setItems(all))
        .catch(() => live && setMsg({ text: ws.storageFailed, at: 'lib' }));
    refresh();
    const off = onItemsChange(refresh);
    return () => {
      live = false;
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyItem = useCallback((it: SarItem) => {
    if (openItemIdRef.current) {
      appliedOpenItemIdRef.current = openItemIdRef.current;
    }
    const tag = it.kind === 'card' ? `card:${it.id}` : it.id;
    if (it.face) setFace({ id: tag, data: it.face });
    if (it.effect) {
      const e = it.effect;
      setEffect({ id: tag, data: e });
      setCfg((c) => ({ ...c, holo: e.holo, glass: e.glass, sand: e.sand, depth: e.depth }));
    }
    if (it.settings) setCfg((c) => ({ ...c, ...it.settings }));
  }, []);

  useEffect(() => {
    if (!shouldApplyInitialSarItem({ ready, openItemId, appliedItemId: appliedOpenItemIdRef.current })) return;
    const targetId = openItemId!;
    const remote = remoteItems.find((i) => i.id === targetId);
    if (remote) {
      appliedOpenItemIdRef.current = targetId;
      applyItem(remote);
      return;
    }
    if (attemptedLocalIdRef.current === targetId) return;
    let stale = false;
    getItem(targetId)
      .then((it) => {
        if (stale) return;
        attemptedLocalIdRef.current = targetId;
        if (!it) return;
        appliedOpenItemIdRef.current = targetId;
        applyItem(it);
      })
      .catch(() => {
        if (stale) return;
        setMsg({ text: ws.storageFailed, at: 'lib' });
      });
    return () => {
      stale = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, openItemId, applyItem, remoteItems]);

  useEffect(() => syncTime(), [cfg.speed, syncTime]);

  // ---------- card library: followed GitHub repos and favourites ----------

  // Only replace an in-flight request for the same repo. Adding a second repo must not
  // leave the first one permanently stuck in "Syncing".
  const repoRequests = useRef(new Map<string, AbortController>());
  const syncRepos = useCallback((specs: readonly string[]) => {
    if (!specs.length) return;
    setSyncedAt(null);
    setRepoCards((prev) => {
      const next = { ...prev };
      for (const spec of specs) next[spec] = { status: 'loading', items: prev[spec]?.items ?? [] };
      return next;
    });
    for (const spec of specs) {
      repoRequests.current.get(spec)?.abort();
      const ctl = new AbortController();
      repoRequests.current.set(spec, ctl);
      void fetchRepoCards(spec, ctl.signal).then(
        (result) => {
          if (ctl.signal.aborted) return;
          setRepoCards((prev) => ({ ...prev, [spec]: { status: 'ready', items: result.items } }));
          setSyncedAt(Date.now());
        },
        () => {
          if (ctl.signal.aborted) return;
          setRepoCards((prev) => ({ ...prev, [spec]: { status: 'error', items: prev[spec]?.items ?? [] } }));
        }
      ).finally(() => {
        if (!ctl.signal.aborted) repoRequests.current.delete(spec);
      });
    }
  }, []);
  useEffect(() => {
    const pending = repoRequests.current;
    syncRepos(loadRepos());
    return () => {
      for (const ctl of pending.values()) ctl.abort();
      pending.clear();
    };
  }, [syncRepos]);

  const addRepo = (input: string): string | null => {
    const spec = normalizeRepo(input);
    if (!spec) return ws.repoInvalid;
    if (!repoSpecs.includes(spec)) {
      if (repoSpecs.length >= MAX_REPOS) return ws.repoLimit(MAX_REPOS);
      const next = [...repoSpecs, spec];
      setRepoSpecs(next);
      saveRepos(next);
    }
    syncRepos([spec]);
    return null;
  };
  const removeRepo = (spec: string) => {
    repoRequests.current.get(spec)?.abort();
    repoRequests.current.delete(spec);
    const next = repoSpecs.filter((r) => r !== spec);
    setRepoSpecs(next);
    saveRepos(next);
    setRepoCards(({ [spec]: _gone, ...rest }) => rest);
  };
  const toggleFavorite = (id: string) =>
    setFavorites((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      saveFavorites(next);
      return next;
    });
  useEffect(() => () => {
    if (video) {
      URL.revokeObjectURL(video.url);
      if (videoUrlRef.current === video.url) videoUrlRef.current = null;
    }
  }, [video]);

  const cancelPanel = useCallback(() => {
    ++artVersion.current;
    setReadingArt(false);
    setMsg(null);
    if (panel?.kind === 'face') setFace(panel.prev);
    if (panel?.kind === 'effect') {
      setEffect(panel.prev);
      setCfg(panel.prevCfg);
    }
    setPanel(null);
  }, [panel]);

  // Escape: close the topmost thing first; ignore IME composition and block leaks while busy.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const action = resolveSarKeyAction({
        key: e.key,
        code: e.code,
        isComposing: e.isComposing,
        keyCode: e.keyCode,
        repeat: e.repeat,
        hasModifier: e.altKey || e.ctrlKey || e.metaKey,
        hasNestedDialog: Boolean(dialog.current?.querySelector('dialog[open]')),
        busy: saving || exportController.current !== null || busy !== null,
        hasVideo: video !== null,
        hasPanel: panel !== null,
        hasNarrowLibrary: libOpen && matchMedia('(max-width: 1023px)').matches,
        isClean: clean,
        isStageKeyTarget: e.target === dialog.current || e.target === document.body,
      });
      if (action === 'ignore') return;
      e.preventDefault();
      e.stopPropagation();
      if (action === 'block' && e.key === 'Escape' && !e.repeat) exportController.current?.abort();
      else if (action === 'close-video') setVideo(null);
      else if (action === 'exit-clean') setClean(false);
      else if (action === 'cancel-panel') cancelPanel();
      else if (action === 'close-library') setLibOpen(false);
      else if (action === 'close-stage') onClose();
      else if (action === 'toggle-play') setPlaying((v) => !v);
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [busy, saving, clean, video, panel, cancelPanel, onClose, libOpen]);

  const point = (e: React.PointerEvent) => {
    const q = e.currentTarget.getBoundingClientRect();
    const nx = max(-1, min(1, ((e.clientX - q.left) * 2) / q.width - 1));
    const ny = max(-1, min(1, ((e.clientY - q.top) * 2) / q.height - 1));
    const k = max(cfgRef.current.angle, 6) / 14, g = goal.current;
    g.yaw = nx * 30 * k;
    g.pitch = -ny * 22 * k;
    if (pointer.current.dragging) {
      const mag = min(1.2, hypot(nx, ny));
      g.pull = min(1.18, 0.9 + mag * 0.26);
      g.px = nx * 0.068;
      g.py = ny * 0.052;
      g.scale = 1.045;
    } else {
      g.pull = 0.24 * hypot(nx, ny);
      g.px = nx * 0.022;
      g.py = ny * 0.016;
      g.scale = 1.015;
    }
  };
  const p = pointer.current;
  const releaseCapture = (el: HTMLElement, pointerId: number) => {
    try {
      if (el.hasPointerCapture?.(pointerId)) {
        el.releasePointerCapture(pointerId);
      }
    } catch {
      /* capture already released */
    }
  };
  const onPointerMove = (e: React.PointerEvent) => {
    if (busyRef.current) return;
    if (applySarPointerMove(p, e.pointerId, e.pointerType)) {
      point(e);
    }
  };
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (busyRef.current) return;
    if (!applySarPointerDown(p, e.pointerId, e.clientX, e.clientY, performance.now(), e.pointerType, e.button)) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* synthetic pointer event without active pointer */
    }
    point(e);
  };
  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    const res = applySarPointerUp(p, e.pointerId, e.pointerType, e.clientX, e.clientY, performance.now());
    if (!res.handled) return;
    releaseCapture(e.currentTarget, e.pointerId);
    if (res.isTap) {
      spring.current.vPull += 7.5;
      spring.current.vScale += 0.42;
    }
    if (e.pointerType !== 'touch') point(e);
  };
  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!applySarPointerCancel(p, e.pointerId)) return;
    releaseCapture(e.currentTarget, e.pointerId);
  };
  const onLostPointerCapture = (e: React.PointerEvent<HTMLDivElement>) => {
    applySarLostPointerCapture(p, e.pointerId);
  };
  const onPointerLeave = () => {
    applySarPointerLeave(p);
  };

  const exportVideo = async () => {
    if (exportController.current !== null || busy !== null || !sarRef.current || !canvasRef.current) return;
    const controller = new AbortController();
    exportController.current = controller;
    busyRef.current = true;
    resetSarPointerState(pointer.current);
    setMsg(null);
    const c = cfgRef.current;
    const isAborted = () =>
      controller.signal.aborted || !mountedRef.current || !sarRef.current || !canvasRef.current;
    const dims = { width: 1000, height: 1400, bitrate: 10_000_000 };

    await runSarVideoExport({
      isAborted,
      labels: {
        preparing: copy.preparing,
        rendering: copy.rendering,
        muxing: copy.muxing,
      },
      startSession: async () => {
        const mb = await import('mediabunny');
        if (isAborted()) return null;
        const codec = (await mb.canEncodeVideo('avc', dims).catch(() => false)) ? 'avc' : 'vp9';
        const ext = codec === 'avc' ? 'mp4' : 'webm';
        const canEncode = 'VideoEncoder' in window && (await mb.canEncodeVideo(codec, dims).catch(() => false));
        if (isAborted()) return null;
        if (!canEncode) {
          throw new Error(copy.noEncoder);
        }
        const canvas = canvasRef.current;
        if (!canvas) return null;
        setFormat(`${ext.toUpperCase()} · 1000×1400 · 30 FPS`);
        const output = new mb.Output({
          target: new mb.BufferTarget(),
          format: codec === 'avc' ? new mb.Mp4OutputFormat({ fastStart: 'in-memory' }) : new mb.WebMOutputFormat(),
        });
        const src = new mb.CanvasSource(canvas, { codec, bitrate: dims.bitrate });
        output.addVideoTrack(src, { frameRate: 30 });
        try {
          await output.start();
        } catch (err) {
          await output.cancel().catch(() => {});
          throw err;
        }
        return {
          ext,
          frameCount: Math.round(12000 / c.speed),
          addFrame: (i: number) => src.add(i / 30, 1 / 30),
          finalize: async () => {
            await output.finalize();
            return (output.target as InstanceType<typeof mb.BufferTarget>).buffer;
          },
          cancel: () => output.cancel(),
        };
      },
      renderFrame: (n) => frame(n, idle(n, c.angle), 0, c),
      createObjectUrl: (buffer, ext) => {
        const url = URL.createObjectURL(new Blob([buffer], { type: `video/${ext}` }));
        videoUrlRef.current = url;
        return url;
      },
      onBusy: (label) => {
        if (mountedRef.current) setBusy(label);
      },
      onComplete: (url, ext) => {
        if (!mountedRef.current) {
          URL.revokeObjectURL(url);
          if (videoUrlRef.current === url) videoUrlRef.current = null;
          return;
        }
        const nextVideo = { url, ext, name: `${faceTitleRef.current || 'LangCore'}-SAR.${ext}` };
        videoRef.current = nextVideo;
        setVideo(nextVideo);
      },
      onError: (e) => {
        console.error(e);
        if (mountedRef.current) {
          setMsg({ text: copy.failed(e instanceof Error ? e.message : String(e)) });
        }
      },
      onFinally: () => {
        exportController.current = null;
        busyRef.current = videoRef.current !== null;
        if (mountedRef.current) setBusy(null);
      },
    });
  };

  // ---------- workshop actions ----------

  const effectNow = (): SarEffect => ({ ...effect.data, holo: cfg.holo, glass: cfg.glass, sand: cfg.sand, depth: cfg.depth });
  const cardItem = (name: string, author: string): SarItem => ({
    id: newId(),
    kind: 'card',
    name: name.trim() || ws.newCard,
    author: author.trim() || undefined,
    createdAt: Date.now(),
    cover: cardCover(),
    face: face.data,
    effect: effectNow(),
    settings: { back: cfg.back, angle: cfg.angle, motion: cfg.motion, speed: cfg.speed },
  });
  const store = async (item: SarItem) => {
    try {
      await saveItem(item);
      setRecentIds([item.id]);
      setMsg({ text: ws.saved(item.name), ok: true, at: 'lib' });
      return true;
    } catch {
      setMsg({ text: ws.storageFailed, at: 'lib' });
      return false;
    }
  };

  const savePanel = async () => {
    if (!panel || saving || readingArt) return;
    setSaving(true);
    try {
      await saveDraft(panel);
    } finally {
      setSaving(false);
    }
  };

  const saveDraft = async (panel: Panel) => {
    if (panel.kind === 'face') {
      const old = panel.editId ? items.find((i) => i.id === panel.editId) : undefined;
      const item: SarItem = {
        id: old?.id ?? newId(),
        kind: 'face',
        name: panel.name.trim() || ws.newFace,
        createdAt: old?.createdAt ?? Date.now(),
        cover: cardCover(),
        face: face.data,
      };
      if (await store(item)) {
        setFace({ id: item.id, data: face.data });
        setPanel(null);
        setLibTab('library');
      }
    } else if (panel.kind === 'effect') {
      const old = panel.editId ? items.find((i) => i.id === panel.editId) : undefined;
      const data = effectNow();
      const item: SarItem = {
        id: old?.id ?? newId(),
        kind: 'effect',
        name: panel.name.trim() || ws.newEffect,
        createdAt: old?.createdAt ?? Date.now(),
        cover: effectCover(),
        effect: data,
      };
      if (await store(item)) {
        setEffect({ id: item.id, data });
        setPanel(null);
        setLibTab('library');
      }
    } else {
      const item = cardItem(panel.name, panel.author);
      if (await store(item)) {
        applyItem(item);
        setPanel(null);
        setLibTab('library');
      }
    }
  };

  const openFaceEditor = (mode: 'new' | 'edit' | 'copy') => {
    const own = mode === 'edit' ? items.find((i) => i.id === face.id && i.kind === 'face') : undefined;
    setMsg(null);
    setLibOpen(true);
    setPanel({ kind: 'face', prev: face, editId: own?.id, name: own?.name ?? ws.newFace });
    setFace({ id: 'draft', data: mode === 'new' ? { ...DEFAULT_FACE, title: '', rarity: 'SR' } : face.data });
  };
  const openEffectEditor = (edit: boolean) => {
    const own = edit ? items.find((i) => i.id === effect.id && i.kind === 'effect') : undefined;
    setMsg(null);
    setLibOpen(true);
    setPanel({ kind: 'effect', prev: effect, prevCfg: cfg, editId: own?.id, name: own?.name ?? ws.newEffect });
    setEffect({ id: 'draft', data: effect.data });
  };
  const editFace = (patch: Partial<SarFace>) => setFace((f) => ({ id: f.id, data: { ...f.data, ...patch } }));
  const editEffect = (patch: Partial<SarEffect>) => setEffect((e) => ({ id: e.id, data: { ...e.data, ...patch } }));

  const pickImage = async (slot: 'background' | 'frame' | 'character', file: File | undefined) => {
    if (!file) return;
    const version = ++artVersion.current;
    setReadingArt(true);
    setMsg(null);
    try {
      const size = slot === 'character' ? [1600, 2000] : slot === 'frame' ? [1236, 1761] : [1200, 1700];
      const url = await imageFileToDataUrl(file, size[0], size[1]);
      if (version !== artVersion.current) return;
      editFace(slot === 'character' ? { character: url, fit: { scale: 1, x: 0, y: 0 } } : { [slot]: url });
    } catch {
      if (version === artVersion.current) setMsg({ text: ws.imageFailed('PNG / JPEG / WebP'), at: 'lib' });
    } finally {
      if (version === artVersion.current) setReadingArt(false);
    }
  };

  const onImport = async (files: FileList | null) => {
    if (!files?.length) return;
    const res = await importFiles(Array.from(files));
    const lines = res.failed.map((f) => ws.importFailed(f.file, f.reason === 'big' ? ws.tooBig : f.reason === 'newer' ? ws.newer : f.reason === 'storage' ? ws.storageFailed : ws.badFile));
    if (res.items.length) lines.unshift(ws.imported(res.items.length));
    setMsg({ text: lines.join('\n'), ok: res.failed.length === 0, at: 'lib' });
    if (res.items.length) {
      setRecentIds(res.items.map((item) => item.id));
      setLibTab('library');
      if (res.items.length === 1) applyItem(res.items[0]);
    }
  };

  const set = (patch: Partial<Cfg>) => setCfg((v) => ({ ...v, ...patch }));
  const secs = seconds(cfg.speed);
  const disabled = busy !== null || !ready || saving || readingArt;

  const builtins = useMemo<SarItem[]>(
    () => [
      { id: 'default', kind: 'face', name: ws.defaultFace, createdAt: 0, cover: thumbs.face || undefined, face: DEFAULT_FACE },
      ...BUILTIN_EFFECTS.map((e, i): SarItem => ({ id: `builtin:${i}`, kind: 'effect', name: copy.crafts[i], createdAt: 0, cover: thumbs.effects[i], effect: e })),
    ],
    [thumbs, ws.defaultFace, copy.crafts]
  );
  // Effects shared without a cover get one rendered here, once per item.
  const [genCovers, setGenCovers] = useState<Record<string, string>>({});
  const withCovers = useCallback(
    (list: SarItem[]) => list.map((it) => (it.cover || !genCovers[it.id] ? it : { ...it, cover: genCovers[it.id] })),
    [genCovers]
  );
  const rawRemote = useMemo(() => [...repoSpecs.flatMap((spec) => repoCards[spec]?.items ?? []), ...remoteItems], [repoSpecs, repoCards, remoteItems]);
  useEffect(() => {
    if (!ready) return;
    const missing = [...items, ...rawRemote].filter((it) => it.kind === 'effect' && it.effect && !it.cover && !genCovers[it.id]);
    if (!missing.length) return;
    const made: Record<string, string> = {};
    for (const it of missing) if (it.effect) made[it.id] = effectCover({ data: it.effect, palette: paletteOf(it.effect) }, DEFAULTS);
    setGenCovers((prev) => ({ ...prev, ...made }));
  }, [ready, items, rawRemote, genCovers, effectCover]);
  const libraryRemote = useMemo(() => withCovers(rawRemote), [withCovers, rawRemote]);
  const libraryMine = useMemo(() => withCovers(items), [withCovers, items]);
  const libraryRepos: LibraryRepo[] = repoSpecs.map((spec) => ({ spec, status: repoCards[spec]?.status ?? 'loading', count: repoCards[spec]?.items.length ?? 0 }));
  const lookup = (id: string) => builtins.find((i) => i.id === id) ?? libraryMine.find((i) => i.id === id) ?? libraryRemote.find((i) => i.id === id);
  const inUse = (id: string, kind: 'face' | 'effect'): InUseSlot => {
    if (id === 'draft') return { name: panel && panel.kind !== 'save' ? panel.name : '…', source: 'mine', own: true };
    const it = lookup(id.startsWith('card:') ? id.slice(5) : id);
    if (!it) return { name: ws.unsaved, source: 'mine', own: false };
    const source = it.source ? 'repo' : builtins.includes(it) ? 'builtin' : 'mine';
    return { name: it.name, cover: it.cover, source, repo: it.source?.repoSpec, own: source === 'mine' && it.kind === kind };
  };
  const removeItem = (it: SarItem) => {
    deleteItem(it.id)
      .then(() => {
        // Keep the current preview available for re-saving, without a dangling reference.
        const detached = (id: string) => id === it.id || id === `card:${it.id}`;
        setFace((value) => detached(value.id) ? { ...value, id: 'unsaved' } : value);
        setEffect((value) => detached(value.id) ? { ...value, id: 'unsaved' } : value);
        setFavorites((prev) => {
          if (!prev.has(it.id)) return prev;
          const next = new Set(prev);
          next.delete(it.id);
          saveFavorites(next);
          return next;
        });
        setMsg({ text: ws.deleted, ok: true, at: 'lib' });
      })
      .catch(() => setMsg({ text: ws.storageFailed, at: 'lib' }));
  };

  const slider = (key: SliderKey) => {
    const [lo, hi, step, unit] = SLIDERS[key];
    return (
      <label key={key}>
        <span className="sar-row">
          {copy.sliders[key]}
          <output>{key === 'speed' ? (cfg.speed / 100).toFixed(2) : cfg[key]}{unit}</output>
        </span>
        <input
          type="range"
          min={lo}
          max={hi}
          step={step}
          value={cfg[key]}
          style={fill(cfg[key], lo, hi)}
          aria-label={copy.sliders[key]}
          onDoubleClick={() => set({ [key]: DEFAULTS[key] })}
          disabled={disabled}
          onChange={(e) => set({ [key]: +e.target.value } as Partial<Cfg>)}
        />
      </label>
    );
  };
  const fitSlider = (key: keyof SarFit, label: string, lo: number, hi: number, step: number, show: (v: number) => string) => {
    const v = fd.fit[key];
    return (
      <label key={key}>
        <span className="sar-row">
          {label}
          <output>{show(v)}</output>
        </span>
        <input type="range" min={lo} max={hi} step={step} value={v} style={fill(v, lo, hi)} aria-label={label} onChange={(e) => editFace({ fit: { ...fd.fit, [key]: +e.target.value } })} />
      </label>
    );
  };
  const imageSlot = (slot: 'background' | 'frame' | 'character', label: string, hint: string) => {
    const url = fd[slot];
    return (
      <div className="sar-slot" key={slot}>
        <i style={url ? { backgroundImage: `url("${url}")` } : undefined} />
        <div>
          <div className="sar-row">
            <strong>{label}</strong>
            <span className="sar-row" style={{ gap: 6 }}>
              <label className="sar-mini">
                {ws.choose}
                <input type="file" aria-label={`${ws.choose} · ${label}`} disabled={readingArt} accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => { void pickImage(slot, e.target.files?.[0]); e.target.value = ''; }} />
              </label>
              {url && (
                <button type="button" className="sar-mini" disabled={readingArt} aria-label={`${ws.remove} · ${label}`} onClick={() => editFace({ [slot]: undefined })}>
                  {ws.remove}
                </button>
              )}
            </span>
          </div>
          <p>{hint}</p>
        </div>
      </div>
    );
  };
  const segmented = (labels: readonly string[], value: number, onPick: (i: number) => void, label: string) => (
    <div className="sar-backs" role="group" aria-label={label} style={{ gridTemplateColumns: `repeat(${labels.length}, 1fr)` }}>
      {labels.map((name, i) => (
        <button key={name} type="button" aria-pressed={value === i} onClick={() => onPick(i)}>
          {name}
        </button>
      ))}
    </div>
  );

  const editorPanel = panel && (
    <>
      <div className="sar-row">
        <h2>{panel.kind === 'face' ? ws.faces : panel.kind === 'effect' ? ws.effects : ws.saveCard}</h2>
        <button type="button" disabled={saving} onClick={cancelPanel} className="sar-reset">
          <X />
          {ws.cancel}
        </button>
      </div>
      {panel.kind === 'save' ? (
        <section className="sar-form">
          <label>
            {ws.name}
            <input type="text" maxLength={LIMITS.name} value={panel.name} onChange={(e) => setPanel({ ...panel, name: e.target.value })} />
          </label>
          <label>
            {ws.author}
            <input type="text" maxLength={LIMITS.name} value={panel.author} onChange={(e) => setPanel({ ...panel, author: e.target.value })} />
          </label>
        </section>
      ) : (
        <section className="sar-form">
          <label>
            {ws.name}
            <input type="text" maxLength={LIMITS.name} value={panel.name} onChange={(e) => setPanel({ ...panel, name: e.target.value })} />
          </label>
        </section>
      )}
      {panel.kind === 'face' && (
        <>
          <section className="sar-form sar-two">
            <label>
              {ws.titleText}
              <input type="text" maxLength={LIMITS.title} value={fd.title} onChange={(e) => editFace({ title: e.target.value })} />
            </label>
            <label>
              {ws.rarity}
              <input type="text" maxLength={LIMITS.rarity} value={fd.rarity} onChange={(e) => editFace({ rarity: e.target.value })} />
            </label>
          </section>
          <section className="sar-slots">
            {imageSlot('background', ws.background, ws.bgHint)}
            {imageSlot('frame', ws.frame, ws.frameHint)}
            {imageSlot('character', ws.character, ws.charHint)}
          </section>
          {fd.character && (
            <section className="sar-sliders">
              {fitSlider('scale', ws.size, 0.3, 2, 0.01, (v) => `${Math.round(v * 100)}%`)}
              {fitSlider('x', ws.offX, -500, 500, 2, (v) => `${Math.round(v)}`)}
              {fitSlider('y', ws.offY, -700, 500, 2, (v) => `${Math.round(v)}`)}
            </section>
          )}
        </>
      )}
      {panel.kind === 'effect' && (
        <>
          <section className="sar-form sar-two">
            <label>
              {ws.pattern}
              <select value={effect.data.pattern} onChange={(e) => editEffect({ pattern: +e.target.value })}>
                {ws.patterns.map((n, i) => (
                  <option key={n} value={i}>{n}</option>
                ))}
              </select>
            </label>
            <label>
              {ws.material}
              <select value={effect.data.material} onChange={(e) => editEffect({ material: +e.target.value })}>
                {ws.materials.map((n, i) => (
                  <option key={n} value={i}>{n}</option>
                ))}
              </select>
            </label>
          </section>
          <section className="sar-form">
            <span>{ws.lighting}</span>
            {segmented(ws.lightings, effect.data.lighting, (i) => editEffect({ lighting: i }), ws.lighting)}
            <span>{ws.motif}</span>
            {segmented(['1', '2', '3', '4'], effect.data.motif, (i) => editEffect({ motif: i }), ws.motif)}
          </section>
          <section>
            <h3>{ws.colors}</h3>
            <div className="sar-colors">
              {COLOR_KEYS.map((k) => (
                <label key={k}>
                  <input type="color" value={effect.data.colors[k]} onChange={(e) => editEffect({ colors: { ...effect.data.colors, [k]: e.target.value } })} />
                  {ws.colorNames[k]}
                </label>
              ))}
            </div>
          </section>
          <section className="sar-sliders">{GAINS.map(slider)}</section>
        </>
      )}
      <div className="sar-foot">
        <button type="button" className="sar-primary" onClick={() => void savePanel()} disabled={disabled}>
          <Save />
          {saving || readingArt ? copy.loading : ws.save}
        </button>
        {msg?.at === 'lib' && <p className={`sar-msg${msg.ok ? ' sar-ok' : ''}`} role="status">{msg.text}</p>}
      </div>
    </>
  );

  // Portal to <body>: the studio's floating panels live in their own stacking contexts.
  return createPortal(
    <dialog ref={dialog} onCancel={e => { if (e.target === e.currentTarget) e.preventDefault(); }} onKeyDown={e => e.stopPropagation()} className={`sar-root${clean ? ' sar-clean' : ''}`} role="dialog" aria-modal="true" aria-label={copy.title} tabIndex={-1}>
      <header className="sar-head sar-row" inert={!!video}>
        <h1>{copy.title}</h1>
        <div className="sar-row" style={{ gap: 10 }}>
          <CardGuide sar />
          <button type="button" className="sar-chip" disabled={busy !== null || saving} aria-pressed={libOpen && !clean} onClick={() => {
            if (clean) { setClean(false); setLibOpen(true); }
            else if (libOpen && panel) cancelPanel();
            else setLibOpen(!libOpen);
          }} aria-label={ws.library}>
            <Library />
            <span className="sar-label">{ws.library}</span>
          </button>
          <button type="button" className="sar-chip" disabled={busy !== null} aria-pressed={clean} onClick={() => setClean((v) => !v)} aria-label={clean ? copy.unsolo : copy.solo}>
            {clean ? <Minimize2 /> : <Maximize2 />}
            <span className="sar-label">{clean ? copy.unsolo : copy.solo}</span>
          </button>
          <button type="button" className="sar-chip" onClick={onClose} disabled={busy !== null} aria-label={copy.close}>
            <X />
            <span className="sar-label">{copy.close}</span>
          </button>
        </div>
      </header>
      <main className={`sar-main${libOpen ? ' sar-has-lib' : ''}`} inert={!!video}>
        {libOpen && (
          <SarLibraryPanel
            locale={locale}
            tab={libTab}
            onTab={(t) => {
              setLibTab(t);
              setMsg(null);
            }}
            onClose={() => {
              if (saving) return;
              cancelPanel();
              setLibOpen(false);
            }}
            disabled={disabled}
            builtins={builtins}
            mine={libraryMine}
            recentIds={recentIds}
            remote={libraryRemote}
            activeFace={face.id}
            activeEffect={effect.id}
            favorites={favorites}
            onToggleFavorite={toggleFavorite}
            onApply={(it) => {
              setMsg(null);
              applyItem(it);
            }}
            onDelete={removeItem}
            repos={libraryRepos}
            onAddRepo={addRepo}
            onRemoveRepo={removeRepo}
            onSync={() => syncRepos(repoSpecs)}
            syncing={libraryRepos.some((r) => r.status === 'loading')}
            syncedAt={syncedAt}
            face={inUse(face.id, 'face')}
            effect={inUse(effect.id, 'effect')}
            onEditFace={(edit) => openFaceEditor(edit ? 'edit' : 'copy')}
            onNewFace={() => openFaceEditor('new')}
            onEditEffect={openEffectEditor}
            onSaveCard={() => {
              setMsg(null);
              setPanel({ kind: 'save', name: fd.title || ws.newCard, author: '' });
            }}
            onExportCurrent={() => {
              const current = face.id === effect.id && face.id.startsWith('card:') ? lookup(face.id.slice(5)) : undefined;
              downloadItem(cardItem(current?.name || fd.title || ws.newCard, current?.author ?? ''));
            }}
            onImport={() => importRef.current?.click()}
            editor={editorPanel}
            message={!panel && msg?.at === 'lib' ? <p className={`sar-msg${msg.ok ? ' sar-ok' : ''}`} role="status">{msg.text}</p> : null}
          />
        )}
        <input ref={importRef} type="file" accept={`${FILE_SUFFIX},application/json,.json`} multiple hidden onChange={(e) => { void onImport(e.target.files); e.target.value = ''; }} />
        <section className="sar-stage" data-back={cfg.back}>
          <div className="sar-space">
            <div
              ref={holderRef}
              className="sar-canvas"
              role="img"
              aria-label={copy.canvasLabel}
              onPointerMove={onPointerMove}
              onPointerDown={onPointerDown}
              onPointerUp={onPointerUp}
              onPointerCancel={onPointerCancel}
              onLostPointerCapture={onLostPointerCapture}
              onPointerLeave={onPointerLeave}
            />
            {!ready && !msg && <p className="sar-loading">{copy.loading}…</p>}
          </div>
          <p className="sar-hint">{copy.hint}</p>
          <div className="sar-bar">
            <button type="button" className="sar-play" onClick={() => setPlaying((v) => !v)} aria-label={playing ? copy.pause : copy.play} disabled={disabled}>
              {playing ? <Pause /> : <Play />}
            </button>
            <input
              ref={scrubRef}
              type="range"
              min={0}
              max={1000}
              aria-label={copy.progress}
              disabled={disabled}
              onChange={(e) => {
                uRef.current = +e.target.value / 1000;
                setPlaying(false);
                syncTime();
              }}
            />
            <span ref={timeRef} className="sar-time" />
          </div>
        </section>
        <aside className="sar-aside">
          <div className="sar-row">
            <h2>{copy.controls}</h2>
            <button
              type="button"
              onClick={() => {
                setCfg(DEFAULTS);
                setEffect({ id: 'builtin:0', data: BUILTIN_EFFECTS[0] });
              }}
              disabled={disabled || panel !== null}
              className="sar-reset"
            >
              <RotateCcw />
              {copy.reset}
            </button>
          </div>
          <section className="sar-row">
            <h3 style={{ margin: 0 }}>{copy.backdrop}</h3>
            <div className="sar-backs">
              {copy.backdrops.map((name, i) => (
                <button key={name} type="button" aria-pressed={cfg.back === i} onClick={() => set({ back: i })} disabled={disabled}>
                  {name}
                </button>
              ))}
            </div>
          </section>
          <section className="sar-sliders">{(['holo', 'glass', 'sand', 'depth', 'angle', 'motion', 'speed'] as const).map(slider)}</section>
          <div className="sar-foot">
            <div className="sar-spec sar-row">
              <span>{format}</span>
              <span>{copy.loop(secs.toFixed(2).replace(/0+$/, '').replace(/\.$/, ''))}</span>
            </div>
            {busy ? (
              <div className="sar-row sar-progress">
                <span role="status">{busy}</span>
                <button autoFocus type="button" className="sar-chip" onClick={() => exportController.current?.abort()}>
                  <X />{ws.cancel}
                </button>
              </div>
            ) : (
              <button ref={exportButton} type="button" className="sar-primary" onClick={() => void exportVideo()} disabled={disabled}>
                <Video />
                {ready ? copy.exportVideo : copy.loading}
              </button>
            )}
            {msg && (msg.at !== 'lib' || !libOpen) && <p className={`sar-msg${msg.ok ? ' sar-ok' : ''}`} role="status">{msg.text}</p>}
          </div>
        </aside>
      </main>
      {video && (
        <div className="sar-modal" onClick={(e) => e.target === e.currentTarget && setVideo(null)}>
          <div role="dialog" aria-modal="true" aria-label={copy.preview}>
            <div className="sar-row">
              <h2>{copy.preview}</h2>
              <button autoFocus type="button" onClick={() => setVideo(null)} aria-label={copy.close}>
                <X />
              </button>
            </div>
            <video src={video.url} controls muted loop playsInline autoPlay />
            <a className="sar-primary" href={video.url} download={video.name}>
              {copy.download(video.ext.toUpperCase())}
            </a>
          </div>
        </div>
      )}
    </dialog>,
    document.body
  );
}

export default SarCardStage;
