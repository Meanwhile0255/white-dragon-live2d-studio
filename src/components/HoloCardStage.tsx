import { CardGuide } from './CardGuide';
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Box,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  ImagePlus,
  Layers,
  Link2,
  RotateCcw,
  Repeat2,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';
import type {
  HoloCardBgPreset,
  HoloCardDisplayMode,
  HoloCardFrameStyle,
  HoloCardSettings,
  ParamValues,
  TrackingMode,
} from '../types/live2d';
import {
  computeCardTiltFromTracking,
  computeParallaxLayerZOffsets,
  computeSlabFaceLighting,
  computeVolumetricSlabLayout,
  isHoloCardFrontVisible,
  snapCardFlipBase,
  stepCardOrientation,
  type HoloCardPose,
} from '../engine/holoCardMath';
import {
  buildHoloBackgroundCanvas,
  buildHoloCardBackDataUrl,
  buildHoloUiFrameCanvas,
  importHoloCardFiles,
  normalizeSubjectToCardCanvas,
  type ImportedHoloCardBundle,
} from '../engine/holoCardAssets';
import { HoloCardWebGLRenderer } from '../engine/holoCardRenderer';
import { useI18n } from '../i18n/translations';

export interface HoloCardFrameInput {
  dtSec: number;
  timeSec: number;
  mode: TrackingMode;
  params: ParamValues;
  pointerNormX: number;
  pointerNormY: number;
  live2dCanvas: HTMLCanvasElement | null;
}

interface HoloCardStageProps {
  characterName: string;
  characterSubtitle: string;
  characterId: string;
  characterLoading?: boolean;
  settings: HoloCardSettings;
  isMobile: boolean;
  chromeHidden: boolean;
  renderHookRef: React.MutableRefObject<((input: HoloCardFrameInput) => void) | null>;
  live2dCanvasRef: React.RefObject<HTMLCanvasElement | null>;
  onChangeSettings: (patch: Partial<HoloCardSettings>) => void;
  onExit: () => void;
  onShare: () => void;
  onToast: (message: string) => void;
}

const BG_PRESETS: ReadonlyArray<Exclude<HoloCardBgPreset, 'custom'>> = [
  'crystal_clear',
  'prism_cosmos',
  'sakura_shrine',
  'cyber_holo',
];

const FRAME_STYLES: readonly HoloCardFrameStyle[] = ['ssr', 'cyber', 'minimal', 'none'];

/** Pure optical clear PMMA crystal acrylic side-wall refraction gradient (100% translucent). */
function buildClearAcrylicWallGradient(deg: number): string {
  return `linear-gradient(${deg}deg, rgba(255, 255, 255, 0.72) 0%, rgba(186, 232, 255, 0.34) 7%, rgba(196, 228, 255, 0.10) 24%, rgba(226, 246, 255, 0.24) 48%, rgba(186, 218, 255, 0.13) 56%, rgba(172, 216, 255, 0.08) 80%, rgba(186, 232, 255, 0.34) 93%, rgba(255, 255, 255, 0.68) 100%)`;
}

function buildInnerChamberGradient(deg: number): string {
  return `linear-gradient(${deg}deg, rgba(165, 224, 255, 0.36) 0%, rgba(56, 98, 168, 0.28) 16%, rgba(15, 25, 56, 0.84) 48%, rgba(6, 10, 26, 0.94) 100%)`;
}

function sourceToDisplayUrl(src: HTMLCanvasElement | HTMLImageElement, jpeg = false): string {
  if (src instanceof HTMLImageElement) return src.src;
  return jpeg ? src.toDataURL('image/jpeg', 0.92) : src.toDataURL('image/png');
}

export const HoloCardStage: React.FC<HoloCardStageProps> = React.memo(
  ({
    characterName,
    characterSubtitle,
    characterId,
    characterLoading = false,
    settings,
    isMobile,
    chromeHidden,
    renderHookRef,
    live2dCanvasRef,
    onChangeSettings,
    onExit,
    onShare,
    onToast,
  }) => {
    const { locale, t } = useI18n();
    const cardRef = useRef<HTMLDivElement | null>(null);
    const charPlaneRef = useRef<HTMLDivElement | null>(null);
    const frontGlassRef = useRef<HTMLDivElement | null>(null);
    const plaquePlaneRef = useRef<HTMLDivElement | null>(null);
    const glassSheenRef = useRef<HTMLDivElement | null>(null);
    const backdropHoloRef = useRef<HTMLDivElement | null>(null);
    const shadowCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const shadowCtxRef = useRef<CanvasRenderingContext2D | null>(null);
    const wallLeftRef = useRef<HTMLDivElement | null>(null);
    const wallRightRef = useRef<HTMLDivElement | null>(null);
    const wallTopRef = useRef<HTMLDivElement | null>(null);
    const wallBottomRef = useRef<HTMLDivElement | null>(null);
    const backRef = useRef<HTMLDivElement | null>(null);
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const rendererRef = useRef<HoloCardWebGLRenderer | null>(null);
    const styleTrigger = useRef<HTMLButtonElement>(null);
    const folderInputRef = useRef<HTMLInputElement | null>(null);
    const filesInputRef = useRef<HTMLInputElement | null>(null);
    const shadowFrameCounterRef = useRef(0);
    const pointerEverMovedRef = useRef(false);
    const lastTrackingModeRef = useRef<TrackingMode>('cursor');
    const frozenCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const frozenProbeCanvasRef = useRef<HTMLCanvasElement | null>(null);
    const frozenReadyFramesRef = useRef(0);
    const frozenShadowDrawnRef = useRef(false);
    const renderDirtyRef = useRef(true);
    const lastDrawPoseRef = useRef<{ x: number; y: number }>({ x: 999, y: 999 });

    const [styleOpen, setStyleOpen] = useState(false);
    const [exporting, setExporting] = useState(false);
    const [renderError, setRenderError] = useState(false);
    const [retry, setRetry] = useState(0);
    const importId = useRef(0);
    const [dragOverStage, setDragOverStage] = useState(false);
    const [cardWidthPx, setCardWidthPx] = useState<number>(isMobile ? 270 : 360);
    const [importedBundle, setImportedBundle] = useState<ImportedHoloCardBundle | null>(null);
    const importedBundleRef = useRef<ImportedHoloCardBundle | null>(null);
    importedBundleRef.current = importedBundle;

    const settingsRef = useRef(settings);
    settingsRef.current = settings;
    const characterLoadingRef = useRef(characterLoading);
    characterLoadingRef.current = characterLoading;

    const activeSubjectName =
      settings.subjectMode === 'imported' && importedBundle?.character
        ? importedBundle.name || characterName
        : characterName;

    // Clean fixed showcase pose: flat card faces straight ahead; 3D slab shows a crisp 3/4 crystal angle
    const poseRef = useRef<HoloCardPose>({
      x: settings.displayMode === 'slab' ? -6 : 0,
      y: settings.displayMode === 'slab' ? -26 : 0,
      tx: settings.displayMode === 'slab' ? -6 : 0,
      ty: settings.displayMode === 'slab' ? -26 : 0,
      base: 0,
    });
    const dragRef = useRef<{
      down: boolean;
      pointerId: number | null;
      px: number;
      py: number;
      sx: number;
      sy: number;
      moved: boolean;
      manualOverrideUntil: number;
    }>({
      down: false,
      pointerId: null,
      px: 0,
      py: 0,
      sx: 0,
      sy: 0,
      moved: false,
      manualOverrideUntil: 0,
    });

    // Built-in navy-and-gold celestial card back (generated once per active character title)
    const defaultBackUrl = useMemo(
      () => buildHoloCardBackDataUrl(activeSubjectName || 'LIVE2D STUDIO'),
      [activeSubjectName]
    );
    const activeBackUrl = importedBundle?.backDataUrl ?? defaultBackUrl;

    // Active card aspect ratio (default 5:7 = 1.4, or imported holo-pack aspect when using imported subject)
    const cardAspect =
      settings.subjectMode === 'imported' && importedBundle?.character
        ? importedBundle.aspect
        : 1.4;

    const cardAspectRef = useRef(cardAspect);
    cardAspectRef.current = cardAspect;

    // Real-time 3D volumetric slab layout (flat 2.5D card when displayMode === 'flat'; 6-sided crystal block when 'slab')
    const slab = useMemo(
      () =>
        computeVolumetricSlabLayout({
          thicknessMm: settings.displayMode === 'slab' ? Math.max(8, settings.thickness) : 0,
          depth: settings.depth,
          cardWidthPx,
        }),
      [cardWidthPx, settings.depth, settings.displayMode, settings.thickness]
    );
    const slabRef = useRef(slab);
    slabRef.current = slab;

    const hasCustomUi =
      settings.frameStyle !== 'none' &&
      settings.bgPreset === 'custom' &&
      Boolean(importedBundle?.ui);

    // Build procedural background & UI canvases on demand
    const activeBgCanvas = useMemo(() => {
      if (settings.bgPreset === 'custom' && importedBundle?.background) {
        return importedBundle.background;
      }
      const preset = settings.bgPreset === 'custom' ? 'prism_cosmos' : settings.bgPreset;
      return buildHoloBackgroundCanvas(preset);
    }, [importedBundle, settings.bgPreset]);

    const activeUiCanvas = useMemo(() => {
      if (hasCustomUi && importedBundle?.ui) {
        return importedBundle.ui;
      }
      return buildHoloUiFrameCanvas(settings.frameStyle, activeSubjectName, characterSubtitle, 'full');
    }, [activeSubjectName, characterSubtitle, hasCustomUi, importedBundle, settings.frameStyle]);

    const borderUiUrl = useMemo(() => {
      if (settings.frameStyle === 'none') return '';
      if (hasCustomUi && importedBundle?.ui) {
        return sourceToDisplayUrl(importedBundle.ui, false);
      }
      return buildHoloUiFrameCanvas(
        settings.frameStyle,
        activeSubjectName,
        characterSubtitle,
        'border'
      ).toDataURL('image/png');
    }, [activeSubjectName, characterSubtitle, hasCustomUi, importedBundle, settings.frameStyle]);

    const plaqueUiUrl = useMemo(() => {
      if (settings.frameStyle === 'none' || hasCustomUi) return '';
      return buildHoloUiFrameCanvas(
        settings.frameStyle,
        activeSubjectName,
        characterSubtitle,
        'plaque'
      ).toDataURL('image/png');
    }, [activeSubjectName, characterSubtitle, hasCustomUi, settings.frameStyle]);

    const activeBgUrl = useMemo(
      () => sourceToDisplayUrl(activeBgCanvas, true),
      [activeBgCanvas]
    );

    const activeBgRef = useRef(activeBgCanvas);
    activeBgRef.current = activeBgCanvas;
    const activeUiRef = useRef(activeUiCanvas);
    activeUiRef.current = activeUiCanvas;

    const parallaxBgLayers =
      settings.bgPreset === 'custom' &&
      importedBundle &&
      importedBundle.parallaxLayers.length >= 2
        ? importedBundle.parallaxLayers
        : null;

    const parallaxZOffsets = useMemo(
      () =>
        parallaxBgLayers
          ? computeParallaxLayerZOffsets(parallaxBgLayers.length, slab.halfSlabPx)
          : [],
      [parallaxBgLayers, slab.halfSlabPx]
    );

    // Measure actual card CSS width for proportional 3D slab thickness
    useEffect(() => {
      const el = cardRef.current;
      if (!el) return;
      const syncWidth = () => {
        const w = el.offsetWidth;
        if (w > 120) setCardWidthPx(w);
      };
      syncWidth();
      if (typeof ResizeObserver === 'undefined') return;
      const ro = new ResizeObserver(syncWidth);
      ro.observe(el);
      return () => ro.disconnect();
    }, [isMobile, settings.immersive, chromeHidden]);

    // Enable folder picking attribute on the hidden folder input
    useEffect(() => {
      const el = folderInputRef.current;
      if (!el) return;
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }, []);

    // Dispose imported object URLs on unmount
    useEffect(() => {
      return () => {
        ++importId.current;
        importedBundleRef.current?.dispose();
      };
    }, []);

    useEffect(() => {
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Escape' || document.querySelector('dialog[open], [aria-modal="true"]')) return;
        if (settings.immersive) onChangeSettings({ immersive: false });
        else if (styleOpen) {
          setStyleOpen(false);
          styleTrigger.current?.focus();
        } else if (!chromeHidden) onExit();
      };
      window.addEventListener('keydown', onKey);
      return () => window.removeEventListener('keydown', onKey);
    }, [onChangeSettings, settings.immersive, styleOpen, chromeHidden, onExit]);

    useEffect(() => {
      const trigger = styleTrigger.current;
      const panel = trigger?.closest('.holo-dock');
      if (!trigger || !panel) return;
      // Only scroll the controls. scrollIntoView can also move the card and mobile navigation.
      panel.scrollTop = styleOpen
        ? panel.scrollTop + trigger.getBoundingClientRect().top - panel.getBoundingClientRect().top - 14
        : 0;
    }, [styleOpen]);

    // Initialize WebGL2 HDR Holo Card Renderer once
    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      setRenderError(false);
      let renderer: HoloCardWebGLRenderer;
      try {
        renderer = new HoloCardWebGLRenderer(canvas, cardAspectRef.current);
        rendererRef.current = renderer;
        renderer.setBackgroundSource(activeBgRef.current);
        renderer.setUiSource(activeUiRef.current);
        renderer.setStructureSource(importedBundleRef.current?.structure ?? null);
      } catch {
        setRenderError(true);
        return;
      }

      renderHookRef.current = (frame: HoloCardFrameInput) => {
        const pose = poseRef.current;
        const drag = dragRef.current;
        const cfg = settingsRef.current;
        const curSlab = slabRef.current;
        const bundle = importedBundleRef.current;
        const nowMs = performance.now();
        lastTrackingModeRef.current = frame.mode;

        if (
          Math.abs(frame.pointerNormX) > 0.004 ||
          Math.abs(frame.pointerNormY) > 0.004
        ) {
          pointerEverMovedRef.current = true;
        }

        // Only auto-tilt from Studio tracking when the user explicitly opts into Live Animated mode;
        // default Frozen Sealed mode keeps the card/acrylic brick rock-solid still until dragged/flipped.
        if (
          !cfg.freezeSubject &&
          !drag.down &&
          nowMs > drag.manualOverrideUntil &&
          frame.mode !== 'manual'
        ) {
          if (frame.mode === 'cursor' && !pointerEverMovedRef.current) {
            if (curSlab.volumetric) {
              pose.tx = -6 + Math.cos(frame.timeSec * 0.65) * 4.5;
              pose.ty = pose.base - 20 + Math.sin(frame.timeSec * 0.8) * 7.5;
            } else {
              pose.tx = -3.5 + Math.cos(frame.timeSec * 0.6) * 3;
              pose.ty = pose.base - 10 + Math.sin(frame.timeSec * 0.75) * 5.5;
            }
          } else {
            const target = computeCardTiltFromTracking({
              mode: frame.mode,
              timeSec: frame.timeSec,
              pointerNormX: frame.pointerNormX,
              pointerNormY: frame.pointerNormY,
              headYawDeg: frame.params.ParamAngleX,
              headPitchDeg: frame.params.ParamAngleY,
            });
            pose.tx = target.tiltX;
            pose.ty = pose.base + target.tiltY;
          }
        }

        const nextPose = stepCardOrientation(pose, frame.dtSec);
        pose.x = nextPose.x;
        pose.y = nextPose.y;

        if (cardRef.current) {
          cardRef.current.style.transform = `rotateX(${pose.x.toFixed(2)}deg) rotateY(${pose.y.toFixed(2)}deg)`;
        }

        const frontVisible = isHoloCardFrontVisible(pose.x, pose.y);
        const clearCrystalSlab = curSlab.volumetric && cfg.bgPreset === 'crystal_clear';
        const lighting = computeSlabFaceLighting(
          pose.x,
          pose.y,
          Math.max(12, curSlab.characterZ - curSlab.backdropZ)
        );

        // In crystal-clear 3D acrylic mode, the entire block is transparent so front glass, rear glass,
        // and the sealed character stay visible from all 360° angles; opaque modes isolate backside.
        if (charPlaneRef.current) {
          charPlaneRef.current.style.visibility =
            frontVisible || clearCrystalSlab ? 'visible' : 'hidden';
        }
        if (frontGlassRef.current) {
          frontGlassRef.current.style.visibility =
            frontVisible || clearCrystalSlab ? 'visible' : 'hidden';
        }
        if (plaquePlaneRef.current) {
          plaquePlaneRef.current.style.visibility = frontVisible ? 'visible' : 'hidden';
        }
        if (backRef.current) {
          backRef.current.style.visibility =
            !frontVisible || clearCrystalSlab ? 'visible' : 'hidden';
        }

        // Dynamic studio key-light response across all 4 crystal acrylic side walls & front optical glass
        if (curSlab.volumetric) {
          if (wallLeftRef.current) {
            wallLeftRef.current.style.filter = `brightness(${(0.75 + lighting.leftLight * 0.58).toFixed(2)})`;
          }
          if (wallRightRef.current) {
            wallRightRef.current.style.filter = `brightness(${(0.75 + lighting.rightLight * 0.58).toFixed(2)})`;
          }
          if (wallTopRef.current) {
            wallTopRef.current.style.filter = `brightness(${(0.75 + lighting.topLight * 0.58).toFixed(2)})`;
          }
          if (wallBottomRef.current) {
            wallBottomRef.current.style.filter = `brightness(${(0.75 + lighting.bottomLight * 0.58).toFixed(2)})`;
          }
          if (glassSheenRef.current && (frontVisible || clearCrystalSlab)) {
            const p = lighting.glassSheenPct;
            const sheenGain = clearCrystalSlab ? 1.25 : 1.0;
            glassSheenRef.current.style.background = `linear-gradient(124deg, rgba(255,255,255,0) ${Math.max(0, p - 24).toFixed(1)}%, rgba(255,255,255,${(0.18 * sheenGain * Math.max(0.4, cfg.foilPower)).toFixed(3)}) ${(p - 6).toFixed(1)}%, rgba(196,236,255,${(0.26 * sheenGain * Math.max(0.4, cfg.foilPower)).toFixed(3)}) ${p.toFixed(1)}%, rgba(255,255,255,0) ${Math.min(100, p + 22).toFixed(1)}%)`;
          }
          if (backdropHoloRef.current && frontVisible) {
            const p = lighting.glassSheenPct;
            backdropHoloRef.current.style.background = `linear-gradient(130deg, rgba(95,211,243,0) ${Math.max(0, p - 30).toFixed(1)}%, rgba(95,211,243,${(0.14 * cfg.foilPower).toFixed(3)}) ${(p - 6).toFixed(1)}%, rgba(196,181,253,${(0.14 * cfg.foilPower).toFixed(3)}) ${(p + 8).toFixed(1)}%, rgba(253,230,138,0) ${Math.min(100, p + 34).toFixed(1)}%)`;
          }
        }

        if (frontVisible || clearCrystalSlab) {
          const useLive2d = cfg.subjectMode !== 'imported' || !bundle?.character;
          const useParallaxBg =
            cfg.bgPreset === 'custom' &&
            bundle &&
            bundle.parallaxLayers.length >= 2;

          // Capture & auto-normalize a crisp, rock-solid frozen snapshot once the Live2D character finishes rendering
          let activeSubjectCanvas: HTMLCanvasElement | null = frame.live2dCanvas;
          let usingFrozen = false;
          if (useLive2d && cfg.freezeSubject) {
            if (frozenCanvasRef.current && !characterLoadingRef.current) {
              activeSubjectCanvas = frozenCanvasRef.current;
              usingFrozen = true;
            } else if (
              !characterLoadingRef.current &&
              frame.live2dCanvas &&
              frame.live2dCanvas.width > 0 &&
              frame.live2dCanvas.height > 0
            ) {
              if (!frozenProbeCanvasRef.current) {
                const probe = document.createElement('canvas');
                probe.width = 16;
                probe.height = 16;
                frozenProbeCanvasRef.current = probe;
              }
              const pctx = frozenProbeCanvasRef.current.getContext('2d', { willReadFrequently: true });
              if (pctx) {
                pctx.clearRect(0, 0, 16, 16);
                pctx.drawImage(frame.live2dCanvas, 0, 0, 16, 16);
                const data = pctx.getImageData(0, 0, 16, 16).data;
                let hasPixels = false;
                for (let i = 3; i < data.length; i += 4) {
                  if (data[i] > 24) {
                    hasPixels = true;
                    break;
                  }
                }
                if (hasPixels) {
                  frozenReadyFramesRef.current += 1;
                  if (frozenReadyFramesRef.current >= 4) {
                    const normalized = normalizeSubjectToCardCanvas(
                      frame.live2dCanvas,
                      cardAspectRef.current,
                      1000
                    );
                    if (normalized) {
                      frozenCanvasRef.current = normalized;
                      frozenShadowDrawnRef.current = false;
                      renderDirtyRef.current = true;
                      activeSubjectCanvas = normalized;
                      usingFrozen = true;
                    }
                  }
                }
              }
            }
          }

          // Update soft projected depth shadow on recessed back wall (once when frozen; 30fps when live)
          if (curSlab.volumetric && shadowCanvasRef.current) {
            const shCanvas = shadowCanvasRef.current;
            const mirrorX = clearCrystalSlab ? -1 : 1;
            shCanvas.style.transform = `scaleX(${mirrorX}) translate3d(${(lighting.shadowOffsetX * mirrorX).toFixed(1)}px, ${lighting.shadowOffsetY.toFixed(1)}px, 0) scale(1.03)`;
            shadowFrameCounterRef.current = (shadowFrameCounterRef.current + 1) & 1;
            const needShadowRepaint =
              !usingFrozen || !frozenShadowDrawnRef.current || shadowCtxRef.current?.canvas !== shCanvas;
            if (needShadowRepaint && (usingFrozen || shadowFrameCounterRef.current === 0)) {
              if (!shadowCtxRef.current || shadowCtxRef.current.canvas !== shCanvas) {
                shadowCtxRef.current = shCanvas.getContext('2d');
              }
              const sctx = shadowCtxRef.current;
              const src = useLive2d ? activeSubjectCanvas : bundle?.character ?? null;
              if (sctx && src) {
                const sw = src instanceof HTMLImageElement ? src.naturalWidth || src.width : src.width;
                const sh = src instanceof HTMLImageElement ? src.naturalHeight || src.height : src.height;
                if (sw > 0 && sh > 0) {
                  const aspect = cardAspectRef.current;
                  const srcAspect = sh / sw;
                  let sx = 0;
                  let sy = 0;
                  let cw = sw;
                  let ch = sh;
                  if (srcAspect < aspect) {
                    cw = sh / aspect;
                    sx = (sw - cw) * 0.5;
                  } else if (srcAspect > aspect) {
                    ch = sw * aspect;
                    sy = (sh - ch) * 0.5;
                  }
                  sctx.globalCompositeOperation = 'source-over';
                  sctx.clearRect(0, 0, shCanvas.width, shCanvas.height);
                  sctx.drawImage(src, sx, sy, cw, ch, 0, 0, shCanvas.width, shCanvas.height);
                  sctx.globalCompositeOperation = 'source-in';
                  sctx.fillStyle = 'rgba(3, 6, 20, 0.84)';
                  sctx.fillRect(0, 0, shCanvas.width, shCanvas.height);
                  sctx.globalCompositeOperation = 'source-over';
                  if (usingFrozen) frozenShadowDrawnRef.current = true;
                }
              }
            }
          }

          const poseChanged =
            Math.abs(pose.x - lastDrawPoseRef.current.x) > 0.015 ||
            Math.abs(pose.y - lastDrawPoseRef.current.y) > 0.015;
          if (!usingFrozen || renderDirtyRef.current || poseChanged) {
            renderer.draw({
              rotXDeg: pose.x,
              rotYDeg: pose.y,
              depth: cfg.depth,
              contourGlow: cfg.contourGlow,
              foilPower: cfg.foilPower,
              volumetricMode: curSlab.volumetric,
              extrusionStrength: curSlab.extrusionStrength,
              transparentBg: cfg.bgPreset === 'crystal_clear',
              isFrozenCanvas: usingFrozen,
              live2dCanvas: activeSubjectCanvas,
              importedCharacter: bundle?.character ?? null,
              useLive2dSubject: useLive2d,
              parallaxBgLayers: useParallaxBg ? bundle.parallaxLayers : undefined,
            });
            lastDrawPoseRef.current.x = pose.x;
            lastDrawPoseRef.current.y = pose.y;
            renderDirtyRef.current = false;
          }
        }
      };

      return () => {
        renderHookRef.current = null;
        rendererRef.current = null;
        renderer.dispose();
      };
    }, [renderHookRef, retry]);

    // Sync aspect / background / UI / structure textures cleanly whenever user switches them
    useEffect(() => {
      rendererRef.current?.setCardAspect(cardAspect);
      renderDirtyRef.current = true;
    }, [cardAspect]);

    useEffect(() => {
      rendererRef.current?.setBackgroundSource(activeBgCanvas);
      renderDirtyRef.current = true;
    }, [activeBgCanvas]);

    useEffect(() => {
      rendererRef.current?.setUiSource(activeUiCanvas);
      renderDirtyRef.current = true;
    }, [activeUiCanvas]);

    useEffect(() => {
      rendererRef.current?.setStructureSource(importedBundle?.structure ?? null);
      renderDirtyRef.current = true;
    }, [importedBundle]);

    useEffect(() => {
      renderDirtyRef.current = true;
    }, [
      settings.depth,
      settings.thickness,
      settings.contourGlow,
      settings.foilPower,
      settings.bgPreset,
      settings.frameStyle,
      settings.displayMode,
      settings.subjectMode,
      settings.freezeSubject,
    ]);

    // Recapture frozen pose cleanly when switching character, finishing load, or re-enabling frozen mode
    useEffect(() => {
      if (characterLoading) {
        frozenCanvasRef.current = null;
        frozenReadyFramesRef.current = 0;
        frozenShadowDrawnRef.current = false;
        return;
      }
      frozenCanvasRef.current = null;
      frozenReadyFramesRef.current = 0;
      frozenShadowDrawnRef.current = false;
      renderDirtyRef.current = true;
    }, [characterId, characterLoading, settings.freezeSubject]);

    const handleFlip = useCallback(() => {
      const p = poseRef.current;
      const isSlab = settingsRef.current.displayMode === 'slab';
      p.base += 180;
      p.tx = isSlab ? -6 : 0;
      p.ty = p.base + (isSlab ? (p.base % 360 === 0 ? -24 : 24) : 0);
      dragRef.current.manualOverrideUntil = performance.now() + 950;
    }, []);

    const handleRecenter = useCallback(() => {
      const p = poseRef.current;
      const isSlab = settingsRef.current.displayMode === 'slab';
      p.base = 0;
      p.tx = isSlab ? -6 : 0;
      p.ty = isSlab ? -26 : 0;
      pointerEverMovedRef.current = false;
      dragRef.current.manualOverrideUntil = performance.now() + 650;
    }, []);

    const handleSwitchDisplayMode = useCallback(
      (mode: HoloCardDisplayMode) => {
        if (mode === settingsRef.current.displayMode) return;
        const curBg = settingsRef.current.bgPreset;
        const nextBg: HoloCardBgPreset =
          mode === 'slab' && curBg === 'prism_cosmos'
            ? 'crystal_clear'
            : mode === 'flat' && curBg === 'crystal_clear'
              ? 'prism_cosmos'
              : curBg;
        onChangeSettings({
          displayMode: mode,
          bgPreset: nextBg,
          thickness:
            mode === 'slab' && settingsRef.current.thickness < 8
              ? 28
              : settingsRef.current.thickness,
        });
        const p = poseRef.current;
        if (mode === 'slab') {
          // Gently angle the crystal block so all 12 transparent acrylic edges & thickness read immediately
          p.tx = -6;
          p.ty = p.base - 26;
          dragRef.current.manualOverrideUntil = performance.now() + 1400;
        } else {
          p.tx = 0;
          p.ty = p.base;
          dragRef.current.manualOverrideUntil = performance.now() + 700;
        }
      },
      [onChangeSettings]
    );

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const d = dragRef.current;
      if (d.pointerId !== null || (e.pointerType === 'mouse' && e.button !== 0)) return;
      d.pointerId = e.pointerId;
      d.down = true;
      d.px = d.sx = e.clientX;
      d.py = d.sy = e.clientY;
      d.moved = false;
      e.currentTarget.setPointerCapture(e.pointerId);
    };

    const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (!d.down || d.pointerId !== e.pointerId) return;
      e.stopPropagation();
      const dx = e.clientX - d.px;
      const dy = e.clientY - d.py;
      if (Math.hypot(e.clientX - d.sx, e.clientY - d.sy) > 5) {
        d.moved = true;
      }
      const p = poseRef.current;
      p.ty += dx * 0.65;
      p.tx = Math.max(-55, Math.min(55, p.tx - dy * 0.38));
      d.px = e.clientX;
      d.py = e.clientY;
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const d = dragRef.current;
      if (d.pointerId !== e.pointerId) return;
      e.stopPropagation();
      d.pointerId = null;
      d.down = false;
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
      if (!d.moved) {
        handleFlip();
      } else {
        const p = poseRef.current;
        const snapped = snapCardFlipBase(p.ty);
        if (settingsRef.current.freezeSubject || lastTrackingModeRef.current === 'manual') {
          // Fixed showcase & manual modes park right where the user dragged so any 3D angle stays steady
          p.base = snapped;
        } else if (snapped !== p.base) {
          p.base = snapped;
          p.tx = -6;
          p.ty = p.base;
          d.manualOverrideUntil = performance.now() + 800;
        } else {
          // Hold inspected 3D side angle briefly before smoothly resuming live tracking
          d.manualOverrideUntil = performance.now() + 1800;
        }
      }
    };

    const handlePointerCancel = () => {
      const d = dragRef.current;
      if (!d.down) return;
      d.pointerId = null;
      d.down = false;
      const p = poseRef.current;
      p.base = snapCardFlipBase(p.ty);
      p.ty = p.base;
    };

    const handleCardKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
      if (e.key === ' ' || e.key === 'Enter') {
        e.preventDefault();
        e.stopPropagation();
        handleFlip();
      } else if (e.key.startsWith('Arrow')) {
        e.preventDefault();
        e.stopPropagation();
        const p = poseRef.current;
        if (e.key === 'ArrowLeft') p.ty -= 12;
        if (e.key === 'ArrowRight') p.ty += 12;
        if (e.key === 'ArrowUp') p.tx = Math.min(50, p.tx + 9);
        if (e.key === 'ArrowDown') p.tx = Math.max(-50, p.tx - 9);
        dragRef.current.manualOverrideUntil = performance.now() + 2600;
      }
    };

    const handleImportFiles = useCallback(
      async (fileList: FileList | null) => {
        if (!fileList || fileList.length === 0) return;
        const id = ++importId.current;
        try {
          const bundle = await importHoloCardFiles(Array.from(fileList));
          if (id !== importId.current) {
            bundle.dispose();
            return;
          }
          setStyleOpen(false);
          const prev = importedBundleRef.current;
          importedBundleRef.current = bundle;
          setImportedBundle(bundle);
          if (prev && prev !== bundle) prev.dispose();

          const patch: Partial<HoloCardSettings> = { subjectMode: 'live2d' };
          if (settingsRef.current.bgPreset === 'custom') patch.bgPreset = 'prism_cosmos';
          if (bundle.background || bundle.parallaxLayers.length > 0) {
            patch.bgPreset = 'custom';
          }
          if ((bundle.kind === 'holo-pack' || bundle.kind === 'single-character') && bundle.character) {
            patch.subjectMode = 'imported';
          }
          onChangeSettings(patch);
          onToast(`${t.toastHoloImported}: ${bundle.name}`);
        } catch {
          if (id === importId.current) onToast(t.toastHoloImportFailed);
        }
      },
      [onChangeSettings, onToast, t.toastHoloImportFailed, t.toastHoloImported]
    );

    const handleExportOfflineHtml = useCallback(async () => {
      const useImported = settings.subjectMode === 'imported' && importedBundle?.character;
      const charSource = useImported
        ? importedBundle.character
        : settings.freezeSubject && frozenCanvasRef.current
          ? frozenCanvasRef.current
          : live2dCanvasRef.current
            ? normalizeSubjectToCardCanvas(live2dCanvasRef.current, cardAspect, 1000) ??
              live2dCanvasRef.current
            : null;
      if (!charSource) throw new Error('Card not ready');

      // Lazy-load the standalone offline HTML generator only when the user exports.
      const { buildStandaloneHoloCardHtml, captureCroppedCardLayerDataUrl } = await import(
        '../engine/holoCardExport'
      );

      const characterDataUrl = captureCroppedCardLayerDataUrl(charSource, cardAspect, 920);
      const backgroundDataUrl = captureCroppedCardLayerDataUrl(activeBgCanvas, cardAspect, 920);
      const uiDataUrl = captureCroppedCardLayerDataUrl(activeUiCanvas, cardAspect, 920);
      const structureDataUrl =
        useImported && importedBundle?.structure
          ? captureCroppedCardLayerDataUrl(importedBundle.structure, cardAspect, 920)
          : null;

      let backDataUrl = defaultBackUrl;
      if (importedBundle?.backDataUrl) {
        const backEl = backRef.current?.querySelector('img');
        if (backEl && backEl.naturalWidth > 0) {
          backDataUrl = captureCroppedCardLayerDataUrl(backEl, cardAspect, 700);
        }
      }

      const html = buildStandaloneHoloCardHtml({
        locale,
        labels: {
          title: t.holoCardMode, flat: t.holoModeFlat, slab: t.holoModeSlab, depth: t.holoDepth,
          thickness: t.holoThickness, glow: t.holoContourGlow, flip: t.holoFlip, recenter: t.recenter,
          motion: t.modeGyroShort, gyroDenied: t.toastGyroDenied, gyroUnsupported: t.toastGyroUnsupported,
          gyroHttps: t.toastGyroHttpsRequired, hint: t.holoOfflineHint, immersive: t.holoImmersive,
          exitImmersive: t.holoExitImmersive, renderFailed: t.holoRenderFailed, back: t.holoCardBackAlt,
        },
        name: useImported && importedBundle?.name ? importedBundle.name : activeSubjectName,
        aspect: cardAspect,
        displayMode: settings.displayMode,
        depth: settings.depth,
        thickness: settings.displayMode === 'slab' ? settings.thickness : 0,
        transparentAcrylic: settings.bgPreset === 'crystal_clear',
        contourGlow: settings.contourGlow,
        foilPower: settings.foilPower,
        characterDataUrl,
        backgroundDataUrl: settings.bgPreset === 'crystal_clear' ? null : backgroundDataUrl,
        uiDataUrl: settings.frameStyle === 'none' && !hasCustomUi ? null : uiDataUrl,
        backDataUrl: settings.bgPreset === 'crystal_clear' && settings.displayMode === 'slab' ? null : backDataUrl,
        structureDataUrl,
      });

      const blob = new Blob([html], { type: 'text/html;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${characterId}-holo-card.html`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
      onToast(t.toastHoloExported);
    }, [
      activeBgCanvas,
      activeSubjectName,
      activeUiCanvas,
      cardAspect,
      characterId,
      defaultBackUrl,
      hasCustomUi,
      importedBundle,
      live2dCanvasRef,
      onToast,
      settings.bgPreset,
      settings.contourGlow,
      settings.depth,
      settings.displayMode,
      settings.foilPower,
      settings.frameStyle,
      settings.freezeSubject,
      settings.subjectMode,
      settings.thickness,
      locale,
      t,
    ]);

    const exportCard = async () => {
      if (exporting || characterLoading || renderError) return;
      setExporting(true);
      try {
        await handleExportOfflineHtml();
      } catch {
        onToast(t.holoExportFailed);
      } finally {
        setExporting(false);
      }
    };

    const getBgPresetLabel = (preset: HoloCardBgPreset) => {
      if (preset === 'crystal_clear') return t.holoBgClear;
      if (preset === 'prism_cosmos') return t.holoBgPrism;
      if (preset === 'sakura_shrine') return t.holoBgSakura;
      if (preset === 'cyber_holo') return t.holoBgCyber;
      return importedBundle?.name || t.holoBgCustom;
    };

    const getFrameLabel = (style: HoloCardFrameStyle) => {
      if (style === 'ssr') return t.holoFrameSsr;
      if (style === 'cyber') return t.holoFrameCyber;
      if (style === 'minimal') return t.holoFrameMinimal;
      return t.holoFrameNone;
    };

    const hideControls = settings.immersive || chromeHidden;
    const isTransparentBg = settings.bgPreset === 'crystal_clear';
    const isCrystalClearSlab = slab.volumetric && isTransparentBg;
    const slabRadius = slab.volumetric ? '4px' : '4.5% / 3.2%';
    const showCornerPins = slab.volumetric && settings.thickness >= 10 && settings.frameStyle !== 'none';
    const sideLabelFontPx = Math.max(7, Math.min(10, slab.slabPx * 0.31));

    const renderCornerPins = () =>
      showCornerPins ? (
        <>
          {(
            [
              ['top-2.5 left-2.5'],
              ['top-2.5 right-2.5'],
              ['bottom-2.5 left-2.5'],
              ['bottom-2.5 right-2.5'],
            ] as const
          ).map(([pos], idx) => (
            <span
              key={idx}
              aria-hidden="true"
              className={`pointer-events-none absolute ${pos} w-2.5 h-2.5 rounded-full`}
              style={{
                background:
                  'radial-gradient(circle at 32% 32%, #fffbeb 0%, #f5d77a 42%, #9a7420 82%, #3b2a09 100%)',
                boxShadow:
                  '0 0 0 1px rgba(255,255,255,0.45), 0 1px 3px rgba(0,0,0,0.65)',
              }}
            />
          ))}
        </>
      ) : null;

    return (
      <div
        className="holo-studio fixed inset-0 z-[14] select-none overflow-clip"
        data-preview={hideControls || undefined}
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        onTouchStart={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (!dragOverStage) setDragOverStage(true);
        }}
        onDragLeave={(e) => {
          e.stopPropagation();
          if (e.currentTarget === e.target) setDragOverStage(false);
        }}
        onDrop={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setDragOverStage(false);
          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            void handleImportFiles(e.dataTransfer.files);
          }
        }}
      >
        {renderError && (
          <div className="holo-error hig-material-elevated" role="alert">
            <span>{t.holoRenderFailed}</span>
            <button type="button" onClick={() => setRetry((n) => n + 1)}>{t.retry}</button>
            <button type="button" onClick={onExit}>{t.holoExit}</button>
          </div>
        )}
        {dragOverStage && (
          <div className="pointer-events-none fixed inset-4 z-[60] rounded-[28px] border-2 border-dashed border-sky-400/80 bg-sky-950/35 backdrop-blur-xs flex items-center justify-center">
            <div className="px-5 py-2.5 rounded-full bg-slate-900/90 border border-sky-400/50 text-sky-200 text-sm font-medium">
              {t.holoImportLayers}
            </div>
          </div>
        )}
        {/* Mobile Top-Left Return to Studio Pill (since Studio chrome is hidden in dedicated showcase) */}
        {isMobile && !hideControls && (
          <button
            type="button"
            onClick={onExit}
            className="holo-nav holo-return fixed z-[45] h-9 px-3 rounded-full flex items-center gap-1.5 text-[12px] font-medium cursor-pointer transition-all active:scale-95"
            style={{
              position: 'fixed',
              top: 'max(12px, env(safe-area-inset-top))',
              left: '12px',
              background: 'var(--hig-glass-elevated)',
              color: 'var(--md-sys-color-on-surface)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              backdropFilter: 'blur(10px)',
            }}
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>{t.holoExit}</span>
          </button>
        )}

        {/* Top-Right Immersive Toggle */}
        {!chromeHidden && (
          <button
            type="button"
            onClick={() => onChangeSettings({ immersive: !settings.immersive })}
            aria-pressed={settings.immersive}
            aria-label={settings.immersive ? t.holoExitImmersive : t.holoImmersive}
            data-tooltip={settings.immersive ? t.holoExitImmersive : t.holoImmersive}
            className="holo-nav fixed z-[45] w-9 h-9 rounded-full flex items-center justify-center cursor-pointer transition-all active:scale-95"
            style={{
              position: 'fixed',
              top: settings.immersive
                ? 'max(14px, env(safe-area-inset-top))'
                : isMobile
                  ? 'max(12px, env(safe-area-inset-top))'
                  : '74px',
              right: settings.immersive
                ? 'max(14px, env(safe-area-inset-right))'
                : isMobile
                  ? '12px'
                  : '20px',
              background: settings.immersive
                ? 'var(--md-sys-color-primary)'
                : 'var(--hig-glass-elevated)',
              color: settings.immersive ? 'var(--md-sys-color-on-primary)' : 'var(--md-sys-color-on-surface)',
              border: '1px solid rgba(255, 255, 255, 0.16)',
              backdropFilter: 'blur(10px)',
            }}
          >
            {settings.immersive ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
          </button>
        )}

        {/* 3D Perspective Gallery Viewport */}
        <div
          className="holo-viewport relative flex items-center justify-center"
          style={{
            perspective: '1320px',
            isolation: 'isolate',
          }}
        >
          <div
            ref={cardRef}
            tabIndex={0}
            role="button"
            aria-label={`${characterName} ${t.holoCardMode}`}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerCancel}
            onLostPointerCapture={handlePointerCancel}
            onKeyDown={handleCardKeyDown}
            className="relative cursor-grab active:cursor-grabbing outline-none focus-visible:ring-2 focus-visible:ring-sky-300"
            style={{
              aspectRatio: `1 / ${cardAspect.toFixed(4)}`,
              width: `min(78cqw, 480px, calc(84cqh / ${cardAspect.toFixed(4)}))`,
              transformStyle: 'preserve-3d',
              willChange: 'transform',
              touchAction: 'none',
            }}
          >
            {/* 1. Back Face (-halfSlabPx): Crystal-Clear Glass Pane in Transparent Slab Mode, or Celestial Card Back */}
            <div
              ref={backRef}
              className="absolute inset-0 overflow-hidden"
              style={{
                visibility: isCrystalClearSlab ? 'visible' : 'hidden',
                borderRadius: slabRadius,
                backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                transform: `rotateY(180deg) translateZ(${Math.abs(slab.backPlateZ).toFixed(2)}px)`,
                background: isCrystalClearSlab
                  ? 'linear-gradient(142deg, rgba(232, 246, 255, 0.09) 0%, rgba(186, 230, 253, 0.02) 48%, rgba(255, 255, 255, 0.09) 100%)'
                  : '#0e1940',
                boxShadow: isCrystalClearSlab
                  ? 'inset 0 0 0 1.25px rgba(226, 244, 255, 0.44), inset 0 0 22px rgba(186, 230, 253, 0.08), 0 32px 72px rgba(0, 0, 0, 0.42)'
                  : 'inset 0 0 0 1.5px rgba(253,230,138,0.42), 0 36px 80px rgba(0,0,0,0.72)',
              }}
            >
              {isCrystalClearSlab ? (
                <canvas
                  ref={shadowCanvasRef}
                  width={140}
                  height={Math.round(140 * cardAspect)}
                  className="pointer-events-none absolute inset-0 w-full h-full"
                  style={{
                    transform: 'scaleX(-1)',
                    filter: 'blur(9px)',
                    opacity: 0.14,
                    willChange: 'transform',
                  }}
                />
              ) : (
                <img
                  src={activeBackUrl}
                  alt={t.holoCardBackAlt}
                  draggable={false}
                  className="w-full h-full object-fill block select-none"
                />
              )}
              {renderCornerPins()}
            </div>

            {/* 2. Four Watertight Optical Clear Crystal Acrylic Side Walls (Length x Width x Thickness) */}
            {slab.volumetric && (
              <>
                {/* Right Clear Crystal Acrylic Edge */}
                <div
                  ref={wallRightRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 flex items-center justify-center overflow-hidden"
                  style={{
                    left: '100%',
                    width: `${slab.slabPx.toFixed(2)}px`,
                    height: '100%',
                    transform: 'translateX(-50%) rotateY(90deg)',
                    backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    background: buildClearAcrylicWallGradient(90),
                    boxShadow:
                      'inset 0 0 0 1px rgba(235, 248, 255, 0.42), inset 0 0 14px rgba(147, 197, 253, 0.22)',
                  }}
                >
                  {slab.slabPx >= 16 && (
                    <span
                      className="font-mono font-bold uppercase whitespace-nowrap select-none"
                      style={{
                        writingMode: 'vertical-rl',
                        fontSize: `${sideLabelFontPx.toFixed(1)}px`,
                        letterSpacing: '0.26em',
                        color: 'rgba(240, 249, 255, 0.72)',
                        textShadow: '0 0 8px rgba(14, 165, 233, 0.45)',
                      }}
                    >
                      LIVE2D CRYSTAL · {Math.round(slab.thicknessMm)}MM
                      {settings.frameStyle === 'ssr' ? ' · SSR' : ''}
                    </span>
                  )}
                </div>

                {/* Left Clear Crystal Acrylic Edge */}
                <div
                  ref={wallLeftRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 flex items-center justify-center overflow-hidden"
                  style={{
                    width: `${slab.slabPx.toFixed(2)}px`,
                    height: '100%',
                    transform: 'translateX(-50%) rotateY(-90deg)',
                    backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    background: buildClearAcrylicWallGradient(270),
                    boxShadow:
                      'inset 0 0 0 1px rgba(235, 248, 255, 0.42), inset 0 0 14px rgba(147, 197, 253, 0.22)',
                  }}
                >
                  {slab.slabPx >= 16 && (
                    <span
                      className="font-mono font-bold uppercase whitespace-nowrap select-none"
                      style={{
                        writingMode: 'vertical-rl',
                        transform: 'rotate(180deg)',
                        fontSize: `${sideLabelFontPx.toFixed(1)}px`,
                        letterSpacing: '0.24em',
                        color: 'rgba(240, 249, 255, 0.68)',
                        textShadow: '0 0 8px rgba(14, 165, 233, 0.45)',
                      }}
                    >
                      {activeSubjectName} · ACRYLIC EDITION
                    </span>
                  )}
                </div>

                {/* Top Clear Crystal Acrylic Edge */}
                <div
                  ref={wallTopRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute top-0 left-0 overflow-hidden"
                  style={{
                    width: '100%',
                    height: `${slab.slabPx.toFixed(2)}px`,
                    transform: 'translateY(-50%) rotateX(90deg)',
                    backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    background: buildClearAcrylicWallGradient(0),
                    boxShadow:
                      'inset 0 0 0 1px rgba(240, 250, 255, 0.48), inset 0 0 14px rgba(186, 230, 253, 0.26)',
                  }}
                />

                {/* Bottom Clear Crystal Acrylic Edge */}
                <div
                  ref={wallBottomRef}
                  aria-hidden="true"
                  className="pointer-events-none absolute left-0 overflow-hidden"
                  style={{
                    top: '100%',
                    width: '100%',
                    height: `${slab.slabPx.toFixed(2)}px`,
                    transform: 'translateY(-50%) rotateX(-90deg)',
                    backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                    background: buildClearAcrylicWallGradient(180),
                    boxShadow:
                      'inset 0 0 0 1px rgba(235, 248, 255, 0.38), inset 0 0 14px rgba(147, 197, 253, 0.20)',
                  }}
                />

                {/* 3 & 4. Opaque Shadowbox Inner Chamber & Printed Backdrop (omitted in 100% Transparent Crystal Mode) */}
                {!isCrystalClearSlab && (
                  <>
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute"
                      style={{
                        left: '2px',
                        top: '2px',
                        width: `${Math.max(1, slab.slabPx - 2).toFixed(2)}px`,
                        height: 'calc(100% - 4px)',
                        transform: 'translateX(-50%) rotateY(90deg)',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        background: buildInnerChamberGradient(90),
                        boxShadow: 'inset 1px 0 6px rgba(125, 211, 252, 0.25)',
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute"
                      style={{
                        left: 'calc(100% - 2px)',
                        top: '2px',
                        width: `${Math.max(1, slab.slabPx - 2).toFixed(2)}px`,
                        height: 'calc(100% - 4px)',
                        transform: 'translateX(-50%) rotateY(-90deg)',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        background: buildInnerChamberGradient(270),
                        boxShadow: 'inset -1px 0 6px rgba(125, 211, 252, 0.25)',
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute"
                      style={{
                        left: '2px',
                        top: '2px',
                        width: 'calc(100% - 4px)',
                        height: `${Math.max(1, slab.slabPx - 2).toFixed(2)}px`,
                        transform: 'translateY(-50%) rotateX(-90deg)',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        background: buildInnerChamberGradient(180),
                        boxShadow: 'inset 0 1px 6px rgba(254, 240, 138, 0.28)',
                      }}
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute"
                      style={{
                        left: '2px',
                        top: 'calc(100% - 2px)',
                        width: 'calc(100% - 4px)',
                        height: `${Math.max(1, slab.slabPx - 2).toFixed(2)}px`,
                        transform: 'translateY(-50%) rotateX(90deg)',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        background: buildInnerChamberGradient(0),
                        boxShadow: 'inset 0 -1px 6px rgba(125, 211, 252, 0.24)',
                      }}
                    />

                    {/* Deep Shadowbox Backdrop Floor (-halfSlabPx + 2px) */}
                    <div
                      className="pointer-events-none absolute inset-[2px] overflow-hidden"
                      style={{
                        borderRadius: '2px',
                        backfaceVisibility: 'hidden',
                        WebkitBackfaceVisibility: 'hidden',
                        transform: `translateZ(${slab.backdropZ.toFixed(2)}px)`,
                        background: '#080c1f',
                        boxShadow: '0 36px 76px rgba(0, 0, 0, 0.72)',
                      }}
                    >
                      {!parallaxBgLayers && (
                        <img
                          src={activeBgUrl}
                          alt=""
                          draggable={false}
                          className="w-full h-full object-cover block select-none"
                          style={{ transform: 'scale(1.06)' }}
                        />
                      )}
                      <div
                        ref={backdropHoloRef}
                        className="absolute inset-0 pointer-events-none mix-blend-screen"
                      />
                      {/* Live soft cast shadow of the floating Live2D subject projected onto the back wall */}
                      <canvas
                        ref={shadowCanvasRef}
                        width={140}
                        height={Math.round(140 * cardAspect)}
                        className="pointer-events-none absolute inset-0 w-full h-full"
                        style={{
                          filter: 'blur(7px)',
                          opacity: 0.46,
                          willChange: 'transform',
                        }}
                      />
                      <div
                        className="absolute inset-0 pointer-events-none"
                        style={{
                          boxShadow: 'inset 0 0 28px rgba(0, 0, 0, 0.56)',
                        }}
                      />
                    </div>

                    {/* True Z-Separated Multi-Layer banana3-25d-parallax Slices Inside the 3D Box */}
                    {parallaxBgLayers &&
                      parallaxBgLayers.map((layer, idx) => (
                        <div
                          key={idx}
                          className="pointer-events-none absolute inset-[2px] overflow-hidden"
                          style={{
                            borderRadius: '2px',
                            backfaceVisibility: 'hidden',
                            WebkitBackfaceVisibility: 'hidden',
                            transform: `translateZ(${(parallaxZOffsets[idx] ?? slab.backdropZ).toFixed(2)}px)`,
                          }}
                        >
                          <img
                            src={layer.image.src}
                            alt=""
                            draggable={false}
                            className="w-full h-full object-cover block select-none"
                            style={{ transform: `scale(${(1.04 + idx * 0.012).toFixed(3)})` }}
                          />
                        </div>
                      ))}
                  </>
                )}
              </>
            )}

            {/* 5. Live 60fps WebGL2 Holographic Character + 3D Crystal Extrusion Plane */}
            <div
              ref={charPlaneRef}
              className="pointer-events-none absolute inset-0"
              style={{
                borderRadius: slabRadius,
                backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                transform: `translateZ(${slab.characterZ.toFixed(2)}px)`,
                overflow: 'visible',
                background: 'transparent',
                boxShadow: slab.volumetric
                  ? 'none'
                  : isTransparentBg
                    ? 'inset 0 0 0 1.25px rgba(226, 244, 255, 0.42), 0 26px 58px rgba(0, 0, 0, 0.46)'
                    : '0 0 0 1px rgba(255,255,255,0.08), 0 30px 65px rgba(0,0,0,0.68)',
              }}
            >
              <canvas
                ref={canvasRef}
                className="pointer-events-none block"
                style={{
                  position: 'absolute',
                  width: '160%',
                  height: '160%',
                  maxWidth: 'none',
                  left: '-30%',
                  top: '-30%',
                }}
              />
            </div>

            {/* 6. Front Optical Crystal Glass Pane (+halfSlabPx) with Etched Border, Corner Pins & Dynamic Glare */}
            {slab.volumetric && (
              <div
                ref={frontGlassRef}
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{
                  borderRadius: slabRadius,
                  backfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                  WebkitBackfaceVisibility: isCrystalClearSlab ? 'visible' : 'hidden',
                  transform: `translateZ(${slab.frontGlassZ.toFixed(2)}px)`,
                  background: isCrystalClearSlab
                    ? 'linear-gradient(140deg, rgba(255, 255, 255, 0.08) 0%, rgba(186, 230, 253, 0.01) 52%, rgba(224, 242, 254, 0.07) 100%)'
                    : 'transparent',
                  boxShadow: isCrystalClearSlab
                    ? 'inset 0 0 0 1.5px rgba(240, 250, 255, 0.58), inset 0 1px 20px rgba(200, 238, 255, 0.16), inset 0 -1px 16px rgba(255, 255, 255, 0.12)'
                    : 'inset 0 0 0 1.5px rgba(224, 242, 254, 0.44), inset 0 1px 16px rgba(186, 230, 253, 0.2), inset 0 -1px 14px rgba(254, 240, 138, 0.14)',
                }}
              >
                {borderUiUrl && (
                  <img
                    src={borderUiUrl}
                    alt=""
                    draggable={false}
                    className="w-full h-full object-fill block select-none"
                  />
                )}
                <div
                  ref={glassSheenRef}
                  className="absolute inset-0 pointer-events-none"
                />
                {renderCornerPins()}
              </div>
            )}

            {/* 7. Floating Collector Nameplate Plaque (stays legible in front even at +3.00x pop-out) */}
            {slab.volumetric && plaqueUiUrl && (
              <div
                ref={plaquePlaneRef}
                className="pointer-events-none absolute inset-0 overflow-hidden"
                style={{
                  borderRadius: slabRadius,
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: `translateZ(${slab.plaqueZ.toFixed(2)}px)`,
                }}
              >
                <img
                  src={plaqueUiUrl}
                  alt=""
                  draggable={false}
                  className="w-full h-full object-fill block select-none"
                />
              </div>
            )}
          </div>
        </div>

        {/* Floating Holo Card Control Dock */}
        {!hideControls && (
          <aside className="holo-dock" aria-label={t.holoCardMode}>
            <header>
              <h2>{t.holoCardMode}</h2>
              {isMobile && <button type="button" onClick={onShare} aria-label={t.shareLink}><Link2 size={18} /></button>}
              <CardGuide />
            </header>
            {/* Card Physical Form Switcher: Classic 2.5D Flat Card vs 6-Sided 3D Crystal Slab */}
            <div
              role="group"
              aria-label={t.holoCardMode}
              className="grid grid-cols-2 gap-1 p-0.5 rounded-full bg-white/[0.07] border border-white/[0.08]"
            >
              <button
                type="button"
                aria-pressed={settings.displayMode === 'flat'}
                onClick={() => handleSwitchDisplayMode('flat')}
                className="h-7 px-2.5 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
              >
                <Layers className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.holoModeFlat}</span>
              </button>
              <button
                type="button"
                aria-pressed={settings.displayMode === 'slab'}
                onClick={() => handleSwitchDisplayMode('slab')}
                className="h-7 px-2.5 rounded-full text-[11.5px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer transition-all"
              >
                <Box className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{t.holoModeSlab}</span>
              </button>
            </div>

            {/* Signed Depth (-3..+3), optional 3D Slab Thickness (8..48mm), & Contour Glow (0..3) */}
            <div className="grid grid-cols-[82px_1fr_48px] items-center gap-x-2.5 gap-y-1.5 text-[11.5px]">
              <label htmlFor="holo-depth" className="font-medium truncate">
                {t.holoDepth}
              </label>
              <div className="relative flex items-center">
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-px h-3.5"
                />
                <input
                  id="holo-depth"
                  type="range"
                  min={-3}
                  max={3}
                  step={0.05}
                  value={settings.depth}
                  onDoubleClick={() => onChangeSettings({ depth: 0 })}
                  onChange={(e) => onChangeSettings({ depth: parseFloat(e.target.value) })}
                  className="w-full cursor-pointer"
                />
              </div>
              <output htmlFor="holo-depth" className="font-mono-num text-right">
                {settings.depth > 0 ? '+' : ''}
                {settings.depth.toFixed(2)}×
              </output>

              {settings.displayMode === 'slab' && (
                <>
                  <label htmlFor="holo-thickness" className="font-medium truncate">
                    {t.holoThickness}
                  </label>
                  <input
                    id="holo-thickness"
                    type="range"
                    min={8}
                    max={48}
                    step={2}
                    value={Math.max(8, settings.thickness)}
                    onDoubleClick={() => onChangeSettings({ thickness: 28 })}
                    onChange={(e) => onChangeSettings({ thickness: parseFloat(e.target.value) })}
                    className="w-full cursor-pointer"
                  />
                  <output htmlFor="holo-thickness" className="font-mono-num text-right">
                    {Math.round(Math.max(8, settings.thickness))}mm
                  </output>
                </>
              )}

              <label htmlFor="holo-glow" className="font-medium truncate">
                {t.holoContourGlow}
              </label>
              <input
                id="holo-glow"
                type="range"
                min={0}
                max={3}
                step={0.05}
                value={settings.contourGlow}
                onDoubleClick={() => onChangeSettings({ contourGlow: 0.45 })}
                onChange={(e) => onChangeSettings({ contourGlow: parseFloat(e.target.value) })}
                className="w-full cursor-pointer"
              />
              <output htmlFor="holo-glow" className="font-mono-num text-right">
                {settings.contourGlow.toFixed(2)}×
              </output>
            </div>

            {/* Action Pill Row */}
            <div className="holo-actions">
              <button
                type="button"
                onClick={handleFlip}
                className="md3-interactive h-8 px-2.5 rounded-full text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
              >
                <Repeat2 className="w-3.5 h-3.5" />
                <span>{t.holoFlip}</span>
              </button>

              <button
                type="button"
                onClick={handleRecenter}
                data-tooltip={t.recenter}
                aria-label={t.recenter}
                className="md3-interactive w-8 h-8 rounded-full flex items-center justify-center cursor-pointer shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
              </button>

              {/* Style and layer editor */}
              <div className="holo-options">
                <button
                  type="button"
                  ref={styleTrigger}
                  onClick={() => setStyleOpen((v) => !v)}
                  aria-expanded={styleOpen}
                  aria-controls={styleOpen ? 'holo-style' : undefined}
                  className="md3-interactive h-8 px-2.5 rounded-full text-[11.5px] font-medium flex items-center gap-1 cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{t.holoCustomize}</span>
                </button>
              </div>

              {/* Export Standalone Offline .html Holo Card */}
              <button
                type="button"
                disabled={exporting || characterLoading || renderError}
                aria-busy={exporting}
                onClick={() => void exportCard()}
                className="holo-export md3-interactive ml-auto h-8 px-3 rounded-full text-[11.5px] font-semibold flex items-center gap-1 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                <span className="truncate">{exporting ? t.holoPrepare : t.holoExportHtml}</span>
              </button>
            </div>
            {styleOpen && (
              <div id="holo-style" className="holo-style">
                {/* Foil Power Slider */}
                <div className="grid grid-cols-[74px_1fr_42px] items-center gap-2 text-[11px]">
                  <span className="font-medium">{t.holoFoil}</span>
                  <input
                    type="range"
                    aria-label={t.holoFoil}
                    min={0}
                    max={1.5}
                    step={0.05}
                    value={settings.foilPower}
                    onChange={(e) => onChangeSettings({ foilPower: parseFloat(e.target.value) })}
                    className="w-full cursor-pointer"
                  />
                  <span className="font-mono-num text-right">
                    {Math.round(settings.foilPower * 100)}%
                  </span>
                </div>

                {/* Card Background Presets */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-medium">
                    {t.holoCardBg}
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {BG_PRESETS.map((bgId) => {
                      const active = settings.bgPreset === bgId;
                      return (
                        <button
                          key={bgId}
                          type="button"
                          aria-pressed={active} onClick={() => onChangeSettings({ bgPreset: bgId })}
                          className="h-7 px-2 rounded-[9px] text-[11px] font-medium cursor-pointer truncate"
                        >
                          {getBgPresetLabel(bgId)}
                        </button>
                      );
                    })}
                    {importedBundle && (
                      <button
                        type="button"
                        aria-pressed={settings.bgPreset === 'custom'} onClick={() => onChangeSettings({ bgPreset: 'custom' })}
                        className="col-span-2 h-7 px-2 rounded-[9px] text-[11px] font-medium cursor-pointer truncate"
                      >
                        {getBgPresetLabel('custom')}
                      </button>
                    )}
                  </div>
                </div>

                {/* Card Frame Style */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-medium">
                    {t.holoCardFrame}
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    {FRAME_STYLES.map((st) => {
                      const active = settings.frameStyle === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          aria-pressed={active} onClick={() => onChangeSettings({ frameStyle: st })}
                          className="h-7 px-1.5 rounded-[9px] text-[11px] font-medium cursor-pointer truncate"
                        >
                          {getFrameLabel(st)}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Subject Pose Mode: Frozen Sealed (default) vs Live Animated */}
                <div className="flex flex-col gap-1">
                  <span className="text-[10.5px] font-medium">
                    {t.holoFreezeLabel}
                  </span>
                  <div className="grid grid-cols-2 gap-1">
                    <button
                      type="button"
                      aria-pressed={settings.freezeSubject} onClick={() => onChangeSettings({ freezeSubject: true })}
                      className="h-7 px-2 rounded-[9px] text-[11px] font-medium cursor-pointer truncate"
                    >
                      {t.holoFreezeStatic}
                    </button>
                    <button
                      type="button"
                      aria-pressed={!settings.freezeSubject} onClick={() => onChangeSettings({ freezeSubject: false })}
                      className="h-7 px-2 rounded-[9px] text-[11px] font-medium cursor-pointer truncate"
                    >
                      {t.holoFreezeLive}
                    </button>
                  </div>
                </div>

                {/* Subject Source Toggle (when user imported a holo-card character.png) */}
                {importedBundle?.character && (
                  <div className="flex items-center gap-1 pt-0.5">
                    {(
                      [
                        { id: 'live2d' as const, label: t.holoSubjectLive2d },
                        { id: 'imported' as const, label: t.holoSubjectImported },
                      ]
                    ).map((opt) => {
                      const active = settings.subjectMode === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={active} onClick={() => onChangeSettings({ subjectMode: opt.id })}
                          className="flex-1 h-7 px-2 rounded-full text-[11px] font-medium cursor-pointer"
                        >
                          {opt.label}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Import holo-card / banana3-25d-parallax folder or layers */}
                <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      folderInputRef.current?.click();
                    }}
                    className="h-7.5 px-2 rounded-full text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.holoImportFolder}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      filesInputRef.current?.click();
                    }}
                    className="h-7.5 px-2 rounded-full text-[11px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                    <span className="truncate">{t.holoImportLayers}</span>
                  </button>
                </div>

                <p className="text-[10px] leading-snug">
                  {t.holoCompatHint}
                </p>
              </div>
            )}
            <div className="flex items-center justify-center gap-1 text-[10.5px]">
              <Sparkles className="w-3 h-3 text-sky-400 shrink-0" />
              <span className="truncate">{t.holoDragHint}</span>
            </div>
          </aside>
        )}

        {/* Hidden local importers (zero network upload) */}
        <input
          ref={folderInputRef}
          type="file"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />
        <input
          ref={filesInputRef}
          type="file"
          accept="image/*,.json,application/json"
          multiple
          className="hidden"
          onChange={(e) => {
            void handleImportFiles(e.target.files);
            e.target.value = '';
          }}
        />
      </div>
    );
  }
);
