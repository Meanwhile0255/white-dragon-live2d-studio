import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Crosshair,
  Layers,
  Maximize2,
  Video,
  VideoOff,
} from 'lucide-react';
import type { CharacterRenderConfig } from '../characters/types';
import type { ParamValues, RenderOptions, RigManifest } from '../types/live2d';
import { Live2DWebGLRenderer } from '../engine/webglRenderer';
import {
  clampMiniStagePan,
  clampMiniStageZoom,
  cycleMiniStageBackground,
  MINI_STAGE_DEFAULT_PAN_X,
  MINI_STAGE_DEFAULT_PAN_Y,
  MINI_STAGE_DEFAULT_ZOOM,
  type MiniStageBackground,
} from '../bridge/miniStagePip';
import { useI18n } from '../i18n/translations';
import { installFastTooltips } from '../utils/fastTooltip';

export interface MiniStagePipViewProps {
  pipWindow: Window;
  manifest: RigManifest | null;
  renderConfig?: CharacterRenderConfig;
  partStates: Record<string, { visible: boolean; opacity: number }>;
  showMeshWireframe: boolean;
  head9AxisEnabled?: boolean;
  webcamActive: boolean;
  cameraStarting: boolean;
  faceDetected: boolean;
  renderHookRef: React.MutableRefObject<((params: ParamValues) => void) | null>;
  pipVideoRef: React.MutableRefObject<HTMLVideoElement | null>;
  onToggleCamera: () => void;
  onCalibrate: () => void;
  onRecall: () => void;
  onPointerLookAt: (nx: number, ny: number) => void;
}

export const MiniStagePipView: React.FC<MiniStagePipViewProps> = ({
  pipWindow,
  manifest,
  renderConfig,
  partStates,
  showMeshWireframe,
  head9AxisEnabled = true,
  webcamActive,
  cameraStarting,
  faceDetected,
  renderHookRef,
  pipVideoRef,
  onToggleCamera,
  onCalibrate,
  onRecall,
  onPointerLookAt,
}) => {
  const { t } = useI18n();
  useEffect(() => installFastTooltips(pipWindow.document), [pipWindow]);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<Live2DWebGLRenderer | null>(null);

  const [bgStyle, setBgStyle] = useState<MiniStageBackground>('theme');
  const [zoom, setZoom] = useState<number>(MINI_STAGE_DEFAULT_ZOOM);
  const [pan, setPan] = useState<{ x: number; y: number }>({
    x: MINI_STAGE_DEFAULT_PAN_X,
    y: MINI_STAGE_DEFAULT_PAN_Y,
  });
  const [rigLoading, setRigLoading] = useState<boolean>(true);
  const [retry, setRetry] = useState(0);
  const [renderError, setRenderError] = useState<string | null>(null);

  const viewRef = useRef<{
    zoom: number;
    panX: number;
    panY: number;
    wireframe: boolean;
    head9AxisEnabled: boolean;
  }>({
    zoom,
    panX: pan.x,
    panY: pan.y,
    wireframe: showMeshWireframe,
    head9AxisEnabled,
  });
  viewRef.current = {
    zoom,
    panX: pan.x,
    panY: pan.y,
    wireframe: showMeshWireframe,
    head9AxisEnabled,
  };

  const partStatesRef = useRef(partStates);
  partStatesRef.current = partStates;

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    startPanX: MINI_STAGE_DEFAULT_PAN_X,
    startPanY: MINI_STAGE_DEFAULT_PAN_Y,
  });

  // Initialize independent WebGL2 renderer inside the PiP window and clean up on unmount
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let renderer: Live2DWebGLRenderer;
    try {
      renderer = new Live2DWebGLRenderer(canvas, { onContextRestored: () => setRetry((v) => v + 1) });
      rendererRef.current = renderer;
      setRenderError(null);
    } catch (err) {
      setRenderError(err instanceof Error ? err.message : String(err));
      setRigLoading(false);
      return;
    }

    renderHookRef.current = (params: ParamValues) => {
      const v = viewRef.current;
      const opts: RenderOptions = {
        showMeshWireframe: v.wireframe,
        showPivots: false,
        showBounds: false,
        head9AxisEnabled: v.head9AxisEnabled,
        backgroundStyle: 'transparent',
        zoom: v.zoom,
        panX: v.panX,
        panY: v.panY,
      };
      renderer.render(params, opts);
    };

    return () => {
      renderHookRef.current = null;
      rendererRef.current = null;
      renderer.dispose();
    };
  }, [pipWindow, renderHookRef, retry]);

  // Load or hot-swap character rig whenever manifest changes
  useEffect(() => {
    let cancelled = false;
    const renderer = rendererRef.current;
    if (!manifest || !renderer) return;

    setRenderError(null);
    setRigLoading(true);
    void renderer
      .loadRig(manifest, renderConfig)
      .then(() => {
        if (cancelled) return;
        renderer.updatePartState(partStatesRef.current);
        setRigLoading(false);
      })
      .catch((err) => {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : String(err));
        setRigLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [manifest, renderConfig, retry]);

  // Sync part visibility/opacity changes in real time
  useEffect(() => {
    rendererRef.current?.updatePartState(partStates);
  }, [partStates]);

  // Wheel zoom inside PiP window
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.07 : 0.93;
      setZoom((prev) => clampMiniStageZoom(prev * factor));
    };

    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  const handleResetView = useCallback(() => {
    setZoom(MINI_STAGE_DEFAULT_ZOOM);
    setPan({ x: MINI_STAGE_DEFAULT_PAN_X, y: MINI_STAGE_DEFAULT_PAN_Y });
  }, []);

  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      startPanX: pan.x,
      startPanY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent<HTMLDivElement>) => {
    const w = Math.max(1, pipWindow.innerWidth);
    const h = Math.max(1, pipWindow.innerHeight);

    if (dragRef.current.active) {
      const dx = ((e.clientX - dragRef.current.startX) / w) * 2;
      const dy = -((e.clientY - dragRef.current.startY) / h) * 2;
      setPan({
        x: clampMiniStagePan(dragRef.current.startPanX + dx),
        y: clampMiniStagePan(dragRef.current.startPanY + dy),
      });
      return;
    }

    const nx = Math.max(-1, Math.min(1, (e.clientX / w) * 2 - 1));
    const ny = Math.max(-1, Math.min(1, -((e.clientY / h) * 2 - 1)));
    onPointerLookAt(nx, ny);
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const bgLabel =
    bgStyle === 'theme'
      ? t.miniStageBgTheme
      : bgStyle === 'dark'
        ? t.miniStageBgDark
        : t.miniStageBgChroma;

  const stageBgClass = bgStyle === 'theme' ? 'studio-stage-grid' : '';
  const stageBgStyle: React.CSSProperties =
    bgStyle === 'dark'
      ? { background: 'radial-gradient(circle at 50% 40%, #17223a 0%, #090d16 100%)' }
      : bgStyle === 'chroma'
        ? { background: '#00b140' }
        : {};

  return (
    <div
      ref={stageRef}
      className={`group relative w-full h-full overflow-hidden select-none cursor-grab active:cursor-grabbing ${stageBgClass}`}
      style={stageBgStyle}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onMouseLeave={handleMouseUp}
      onDoubleClick={handleResetView}
    >
      {/* Hidden non-zero-size video keeps webcam decoding alive in Chrome when opener tab is occluded */}
      <video
        ref={pipVideoRef}
        autoPlay
        playsInline
        muted
        aria-hidden="true"
        style={{
          position: 'fixed',
          top: 0,
          left: 0,
          width: 1,
          height: 1,
          opacity: 0.001,
          pointerEvents: 'none',
        }}
      />

      <canvas ref={canvasRef} className="w-full h-full block relative z-10" />

      {rigLoading && !renderError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-2 pointer-events-none">
          <div className="w-7 h-7 rounded-full border-[2.5px] border-[var(--md-sys-color-primary)] border-t-transparent animate-spin" />
        </div>
      )}

      {renderError && (
        <div
          className="absolute inset-x-3 top-1/2 -translate-y-1/2 z-20 px-3 py-2 rounded-xl text-[12px] text-center font-medium"
          style={{
            background: 'var(--md-sys-color-error-container)',
            color: 'var(--md-sys-color-on-error-container)',
          }}
        >
          <p role="alert">{t.loadFailed}</p>
          <details className="my-1 max-h-20 overflow-auto [overflow-wrap:anywhere]">
            <summary className="cursor-pointer">{t.errorDetails}</summary>
            {renderError}
          </details>
          <button type="button" className="rounded-full px-4 min-h-10 underline cursor-pointer"
            onClick={() => setRetry((v) => v + 1)}>{t.retry}</button>
          <button type="button" className="rounded-full px-4 min-h-10 underline cursor-pointer"
            onClick={onRecall}>{t.miniStageRecall}</button>
        </div>
      )}

      {/* Translucent hover mini toolbar (hidden by default so character stays unobstructed) */}
      <div
        onMouseDown={(e) => e.stopPropagation()}
        onDoubleClick={(e) => e.stopPropagation()}
        className="mini-stage-tools absolute bottom-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1 px-2 py-1.5 rounded-full hig-material opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity duration-200 max-w-[calc(100%-16px)]"
      >
        <button
          type="button"
          onClick={() => setBgStyle((cur) => cycleMiniStageBackground(cur))}
          className="md3-interactive h-7 px-2 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          style={{
            background: 'var(--md-sys-color-surface-container)',
            color: 'var(--md-sys-color-on-surface)',
          }}
          aria-label={bgLabel}
          data-tooltip={`${t.switchBg}: ${bgLabel}`}
        >
          <Layers className="w-3.5 h-3.5 shrink-0" />
          <span>{bgLabel}</span>
        </button>

        <button
          type="button"
          disabled={cameraStarting}
          onClick={onToggleCamera}
          className="md3-interactive relative h-7 px-2 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer disabled:opacity-60 whitespace-nowrap"
          style={{
            background: webcamActive
              ? 'var(--md-sys-color-primary)'
              : 'var(--md-sys-color-surface-container)',
            color: webcamActive
              ? 'var(--md-sys-color-on-primary)'
              : 'var(--md-sys-color-on-surface)',
          }}
          aria-label={webcamActive ? t.stopTracking : t.startTracking}
          data-tooltip={webcamActive ? t.stopTracking : t.startTracking}
        >
          {webcamActive ? (
            <Video className="w-3.5 h-3.5 shrink-0" />
          ) : (
            <VideoOff className="w-3.5 h-3.5 shrink-0" />
          )}
          {webcamActive && faceDetected && (
            <span className="w-1.5 h-1.5 rounded-full" style={{ background: '#6EF24C' }} />
          )}
        </button>

        {webcamActive && (
          <button
            type="button"
            onClick={onCalibrate}
            className="md3-interactive h-7 w-7 rounded-full flex items-center justify-center cursor-pointer shrink-0"
            style={{
              background: 'var(--md-sys-color-surface-container)',
              color: 'var(--md-sys-color-on-surface)',
            }}
            aria-label={t.calibrate}
            data-tooltip={t.calibrate}
          >
            <Crosshair className="w-3.5 h-3.5" />
          </button>
        )}

        <button
          type="button"
          onClick={handleResetView}
          className="md3-interactive h-7 w-7 rounded-full flex items-center justify-center cursor-pointer shrink-0"
          style={{
            background: 'var(--md-sys-color-surface-container)',
            color: 'var(--md-sys-color-on-surface)',
          }}
          aria-label={t.miniStageResetView}
          data-tooltip={t.miniStageResetView}
        >
          <Maximize2 className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onRecall}
          className="md3-interactive h-7 px-2.5 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer whitespace-nowrap"
          style={{
            background: 'var(--md-sys-color-primary-container)',
            color: 'var(--md-sys-color-on-primary-container)',
          }}
          aria-label={t.miniStageRecall}
          data-tooltip={t.miniStageRecall}
        >
          <ArrowUpLeft className="w-3.5 h-3.5 shrink-0" />
          <span>{t.miniStageRecall}</span>
        </button>
      </div>
    </div>
  );
};
