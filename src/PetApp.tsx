import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  createDefaultParams,
  createDefaultTrackingConfig,
  EXPRESSION_PRESETS,
  mergeTrackingConfig,
  type FaceTrackingConfig,
  type ParamId,
  type ParamValues,
  type PhysicsConfig,
  type RenderOptions,
  type TrackingMode,
  type TrackingTelemetry,
} from './types/live2d';
import {
  CHARACTER_PACKS,
  DEFAULT_CHARACTER_ID,
  findCharacterPack,
  getCharacterPack,
  resolvePackCopy,
} from './characters/registry';
import { parseRigManifest } from './characters/parseRig';
import {
  shouldSuppressPetContextMenu,
  type PetBridgeMessage,
  type PetCharacterOption,
  type PetLiveFrame,
  type PetMainAction,
  type PetPartStateMap,
  type PetSyncState,
} from './types/petBridge';
import { Live2DPhysicsEngine } from './engine/physics';
import { Live2DWebGLRenderer } from './engine/webglRenderer';
import { AudioLipSyncAnalyzer, WebcamFaceTracker } from './engine/faceTracker';
import { AgentDriverEngine } from './engine/agentDriver';
import { PetBridgeSocket } from './bridge/petBridgeClient';
import { useI18n } from './i18n/translations';

const DEFAULT_PHYSICS: PhysicsConfig = {
  enabled: true,
  hairStiffness: 1.0,
  hairDamping: 0.72,
  eyeJellyIntensity: 1.15,
  clothIntensity: 1.15,
  earBounce: 1.1,
  bustIntensity: 1.0,
  bustSoftness: 1.0,
  breathEnabled: true,
  breathSpeed: 1.0,
  breathAmp: 1.0,
  autoBlink: true,
  blinkInterval: 3.4,
  ledPulse: true,
};

const DEFAULT_TRACKING_CONFIG: FaceTrackingConfig = createDefaultTrackingConfig({
  showLandmarks: false,
});

const PET_RENDER_OPTIONS: RenderOptions = {
  showMeshWireframe: false,
  showPivots: false,
  showBounds: false,
  head9AxisEnabled: true,
  backgroundStyle: 'transparent',
  zoom: 1.06,
  panX: 0,
  panY: -0.04,
};

const IDLE_TELEMETRY: TrackingTelemetry = {
  active: false,
  fps: 0,
  faceDetected: false,
  confidence: 0,
  headYaw: 0,
  headPitch: 0,
  headRoll: 0,
  jawOpen: 0,
  eyeBlinkL: 0,
  eyeBlinkR: 0,
};

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function getInitialCharacterId(): string {
  const param = new URLSearchParams(window.location.search).get('character');
  const matched = findCharacterPack(param ?? undefined);
  return matched?.id ?? DEFAULT_CHARACTER_ID;
}

function charactersEqual(a: PetCharacterOption[], b: PetCharacterOption[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i].id !== b[i].id || a[i].name !== b[i].name || a[i].rigUrl !== b[i].rigUrl) {
      return false;
    }
  }
  return true;
}

function pointInElement(el: HTMLElement | null, x: number, y: number, pad = 6): boolean {
  if (!el) return false;
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return false;
  return x >= r.left - pad && x <= r.right + pad && y >= r.top - pad && y <= r.bottom + pad;
}

export function PetApp() {
  const { locale, t } = useI18n();

  const defaultCharacters = useMemo<PetCharacterOption[]>(
    () =>
      CHARACTER_PACKS.map((c) => ({
        id: c.id,
        name: resolvePackCopy(c, locale).name,
        rigUrl: c.rigUrl,
      })),
    [locale]
  );

  const [characters, setCharacters] = useState<PetCharacterOption[]>(defaultCharacters);
  const [characterId, setCharacterId] = useState<string>(getInitialCharacterId);
  const [trackingMode, setTrackingMode] = useState<TrackingMode>('cursor');
  const [visible, setVisible] = useState(true);
  const [clickThroughLocked, setClickThroughLocked] = useState(false);
  const [ctrlUnlockReady, setCtrlUnlockReady] = useState(false);
  const [petToast, setPetToast] = useState<string | null>(null);
  const [webcamActive, setWebcamActive] = useState(false);
  const [audioActive, setAudioActive] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [loading, setLoading] = useState(true);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const resizeGripRef = useRef<HTMLDivElement | null>(null);

  const rendererRef = useRef<Live2DWebGLRenderer | null>(null);
  const physicsRef = useRef<Live2DPhysicsEngine>(new Live2DPhysicsEngine());
  const trackerRef = useRef<WebcamFaceTracker>(new WebcamFaceTracker());
  const audioRef = useRef<AudioLipSyncAnalyzer>(new AudioLipSyncAnalyzer());
  const socketRef = useRef<PetBridgeSocket | null>(null);
  const agentDriverRef = useRef<AgentDriverEngine | null>(null);
  const characterIdRef = useRef(characterId);
  characterIdRef.current = characterId;

  const manualParamsRef = useRef<ParamValues>(createDefaultParams());
  const targetParamsRef = useRef<ParamValues | null>(null);
  const trackingModeRef = useRef<TrackingMode>('cursor');
  const trackingConfigRef = useRef<FaceTrackingConfig>(DEFAULT_TRACKING_CONFIG);
  const physicsConfigRef = useRef<PhysicsConfig>(DEFAULT_PHYSICS);
  const petRenderOptionsRef = useRef<RenderOptions>({ ...PET_RENDER_OPTIONS });
  const partStatesRef = useRef<PetPartStateMap>({});
  const remoteFrameRef = useRef<PetLiveFrame | null>(null);
  const cursorTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const cursorSmoothRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const webcamActiveRef = useRef(false);
  webcamActiveRef.current = webcamActive;
  const audioActiveRef = useRef(false);
  audioActiveRef.current = audioActive;
  const clickThroughLockedRef = useRef(false);
  clickThroughLockedRef.current = clickThroughLocked;
  const hoveredRef = useRef(false);
  hoveredRef.current = hovered;
  const ctrlPressedRef = useRef(false);
  const hasNativeCtrlPollingRef = useRef(true);
  const ctrlUnlockReadyRef = useRef(false);
  ctrlUnlockReadyRef.current = ctrlUnlockReady;
  const suppressContextMenuUntilRef = useRef(0);

  const isDraggingRef = useRef(false);
  const isResizingRef = useRef(false);
  const hoverHideTimerRef = useRef<number | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const lastPassthroughRef = useRef<boolean>(true);
  const lastPassthroughCtrlArmedRef = useRef<boolean>(false);
  const lastPointerHitCheckRef = useRef<number>(0);
  const webcamStartPromiseRef = useRef<Promise<void> | null>(null);
  const audioStartPromiseRef = useRef<Promise<void> | null>(null);
  const publishStatusRef = useRef<() => void>(() => {});

  useEffect(() => {
    document.title = '';
  }, []);

  const showPetToast = useCallback((msg: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setPetToast(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setPetToast(null);
    }, 1500);
  }, []);

  const publishStatus = useCallback(
    (overrides?: {
      visible?: boolean;
      clickThroughLocked?: boolean;
      characterId?: string;
      webcamActive?: boolean;
      audioActive?: boolean;
    }) => {
      const nextVisible = overrides?.visible ?? visible;
      const nextLocked = overrides?.clickThroughLocked ?? clickThroughLocked;
      const nextChar = overrides?.characterId ?? characterId;
      const nextWebcam = overrides?.webcamActive ?? webcamActive;
      const nextAudio = overrides?.audioActive ?? audioActive;

      window.petAPI?.syncTrayState({
        characterId: nextChar,
        characters,
        webcamActive: nextWebcam,
        audioActive: nextAudio,
      });

      socketRef.current?.send({
        type: 'pet:status',
        status: {
          available: true,
          open: true,
          visible: nextVisible,
          clickThroughLocked: nextLocked,
          characterId: nextChar,
          webcamActive: nextWebcam,
          audioActive: nextAudio,
          electronAvailable: true,
        },
      });
    },
    [audioActive, characterId, characters, clickThroughLocked, visible, webcamActive]
  );

  publishStatusRef.current = publishStatus;

  useEffect(() => {
    publishStatus();
  }, [publishStatus]);

  const stopPetWebcam = useCallback(() => {
    webcamStartPromiseRef.current = null;
    trackerRef.current.stop();
    setWebcamActive(false);
    socketRef.current?.send({ type: 'pet:telemetry', telemetry: IDLE_TELEMETRY });
  }, []);

  const startPetWebcam = useCallback(async () => {
    const video = videoRef.current;
    if (!video || trackerRef.current.isRunning() || webcamStartPromiseRef.current) return;
    const start = trackerRef.current.start(video, t.cameraUnsupported);
    webcamStartPromiseRef.current = start;
    try {
      await start;
      if (webcamStartPromiseRef.current !== start || !trackerRef.current.isRunning()) return;
      setWebcamActive(true);
      trackingModeRef.current = 'webcam';
      setTrackingMode('webcam');
      socketRef.current?.send({
        type: 'pet:telemetry',
        telemetry: { ...IDLE_TELEMETRY, active: true },
      });
    } catch (err) {
      const error = err instanceof Error ? err.message : t.toastCameraFailed;
      setWebcamActive(false);
      socketRef.current?.send({
        type: 'pet:telemetry',
        telemetry: { ...IDLE_TELEMETRY, error },
      });
    } finally {
      if (webcamStartPromiseRef.current === start) {
        webcamStartPromiseRef.current = null;
      }
    }
  }, [t.cameraUnsupported, t.toastCameraFailed]);

  const stopPetAudio = useCallback(() => {
    audioStartPromiseRef.current = null;
    audioRef.current.stop();
    setAudioActive(false);
  }, []);

  const startPetAudio = useCallback(async () => {
    if (audioActiveRef.current || audioStartPromiseRef.current) return;
    const start = audioRef.current.start();
    audioStartPromiseRef.current = start;
    try {
      await start;
      if (audioStartPromiseRef.current !== start || !audioRef.current.isRunning()) return;
      setAudioActive(true);
    } catch {
      if (audioStartPromiseRef.current === start) {
        setAudioActive(false);
      }
    } finally {
      if (audioStartPromiseRef.current === start) {
        audioStartPromiseRef.current = null;
      }
    }
  }, []);

  const handleSelectCharacterLocal = useCallback((nextId: string) => {
    setCharacterId(nextId);
    socketRef.current?.send({ type: 'pet:character-changed', characterId: nextId });
  }, []);

  // Initialize WebGL2 renderer once
  useEffect(() => {
    if (canvasRef.current && !rendererRef.current) {
      rendererRef.current = new Live2DWebGLRenderer(canvasRef.current);
    }
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
      rendererRef.current?.dispose();
      rendererRef.current = null;
      trackerRef.current.stop();
      audioRef.current.stop();
    };
  }, []);

  const activeRigUrl = useMemo(() => {
    const activeChar =
      characters.find((c) => c.id === characterId) ??
      defaultCharacters.find((c) => c.id === characterId) ??
      defaultCharacters[0];
    return activeChar?.rigUrl ?? '';
  }, [characterId, characters, defaultCharacters]);

  // Load / hot-swap character rig (strictly keyed on primitive activeRigUrl)
  useEffect(() => {
    if (!activeRigUrl) return;
    let cancelled = false;

    async function loadRig() {
      setLoading(true);
      try {
        const pack = findCharacterPack(characterId) ?? getCharacterPack(DEFAULT_CHARACTER_ID);
        const res = await fetch(activeRigUrl);
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const rawJson: unknown = await res.json();
        const data = parseRigManifest(rawJson, pack.id);
        if (cancelled) return;
        physicsRef.current.reset();
        if (rendererRef.current) {
          await rendererRef.current.loadRig(data, pack.render);
          if (!cancelled && Object.keys(partStatesRef.current).length > 0) {
            rendererRef.current.updatePartState(partStatesRef.current);
          }
        }
      } catch {
        // Keep transparent canvas on transient fetch error
      } finally {
        if (!cancelled) setLoading(false);
      }
    }

    void loadRig();
    return () => {
      cancelled = true;
    };
  }, [activeRigUrl, characterId]);

  // Apply synced state from Studio WebUI
  const applySyncState = useCallback(
    (state: PetSyncState) => {
      if (Array.isArray(state.characters) && state.characters.length > 0) {
        setCharacters((prev) => (charactersEqual(prev, state.characters) ? prev : state.characters));
      }
      if (state.characterId) {
        setCharacterId((prev) => (prev === state.characterId ? prev : state.characterId));
      }
      if (state.trackingMode) {
        trackingModeRef.current = state.trackingMode;
        setTrackingMode(state.trackingMode);
      }
      if (state.trackingConfig) {
        trackingConfigRef.current = mergeTrackingConfig(
          trackingConfigRef.current,
          state.trackingConfig
        );
      }
      if (state.physicsConfig) {
        physicsConfigRef.current = state.physicsConfig;
      }
      if (state.partStates) {
        partStatesRef.current = state.partStates;
        rendererRef.current?.updatePartState(state.partStates);
      }
      if (state.manualParams) {
        targetParamsRef.current = { ...createDefaultParams(), ...state.manualParams };
      }
      if (typeof state.head9AxisEnabled === 'boolean') {
        petRenderOptionsRef.current.head9AxisEnabled = state.head9AxisEnabled;
      }
      // Only honor explicit handoff booleans (initial boot/reconnect); runtime toggles use tracking:command
      if (typeof state.webcamEnabled === 'boolean') {
        if (state.webcamEnabled && !trackerRef.current.isRunning()) {
          void startPetWebcam();
        } else if (!state.webcamEnabled && trackerRef.current.isRunning()) {
          stopPetWebcam();
        }
      }
      if (typeof state.audioLipSyncEnabled === 'boolean') {
        if (state.audioLipSyncEnabled && !audioActiveRef.current) {
          void startPetAudio();
        } else if (!state.audioLipSyncEnabled && audioActiveRef.current) {
          stopPetAudio();
        }
      }
    },
    [startPetAudio, startPetWebcam, stopPetAudio, stopPetWebcam]
  );

  // Connect to local Vite bridge WebSocket (role=pet)
  useEffect(() => {
    const sock = new PetBridgeSocket(
      'pet',
      (msg: PetBridgeMessage) => {
        if (msg.type === 'state:sync') {
          applySyncState(msg.state);
        } else if (msg.type === 'frame:params') {
          remoteFrameRef.current = msg.frame;
          if (msg.frame.source === 'manual' && !msg.frame.mouthOnly) {
            for (const [k, v] of Object.entries(msg.frame.params)) {
              if (typeof v === 'number') {
                manualParamsRef.current[k as ParamId] = v;
              }
            }
            targetParamsRef.current = null;
          }
        } else if (msg.type === 'tracking:command') {
          if (msg.action === 'start-webcam') {
            void startPetWebcam();
          } else if (msg.action === 'stop-webcam') {
            stopPetWebcam();
            if (trackingModeRef.current === 'webcam') {
              trackingModeRef.current = 'cursor';
              setTrackingMode('cursor');
            }
          } else if (msg.action === 'calibrate') {
            trackerRef.current.calibrateNeutral();
            showPetToast(t.toastCalibrated);
          } else if (msg.action === 'start-audio') {
            void startPetAudio();
          } else if (msg.action === 'stop-audio') {
            stopPetAudio();
          }
        } else if (msg.type === 'studio:connection') {
          if (!msg.connected) {
            remoteFrameRef.current = null;
          }
        }
      },
      (connected) => {
        if (connected) {
          publishStatusRef.current();
        }
      }
    );

    socketRef.current = sock;
    return () => {
      sock.dispose();
      socketRef.current = null;
    };
  }, [applySyncState, showPetToast, startPetAudio, startPetWebcam, stopPetAudio, stopPetWebcam, t.toastCalibrated]);

  // Local dev Agent Driver WebSocket bridge (role=pet)
  useEffect(() => {
    const engine = new AgentDriverEngine({
      role: 'pet',
      getCanvas: () => canvasRef.current,
      getCapabilities: () => {
        const pack =
          findCharacterPack(characterIdRef.current) ?? getCharacterPack(DEFAULT_CHARACTER_ID);
        const states = partStatesRef.current;
        return {
          role: 'pet',
          characterId: pack.id,
          availableCharacters: CHARACTER_PACKS.map((p) => p.id),
          expressions: EXPRESSION_PRESETS.map((e) => e.id),
          props: pack.props.map((prop) => ({
            id: prop.id,
            label: prop.label.en,
            labelZh: prop.label['zh-CN'],
            visible: Boolean(states[prop.id]?.visible),
          })),
          canRecord: typeof MediaRecorder !== 'undefined',
        };
      },
      onExpression: (expressionId) => {
        const preset = EXPRESSION_PRESETS.find((e) => e.id === expressionId);
        if (!preset) return;
        targetParamsRef.current = { ...manualParamsRef.current, ...preset.params };
      },
      onProps: (propsPatch) => {
        const next: PetPartStateMap = { ...partStatesRef.current };
        for (const [partId, isVisible] of Object.entries(propsPatch)) {
          next[partId] = { ...(next[partId] ?? { visible: false, opacity: 1 }), visible: isVisible };
        }
        partStatesRef.current = next;
        rendererRef.current?.updatePartState(next);
      },
      onCharacter: (charId) => {
        const matched = findCharacterPack(charId);
        if (!matched) return;
        handleSelectCharacterLocal(matched.id);
      },
    });

    agentDriverRef.current = engine;
    engine.connect();
    return () => {
      engine.dispose();
      if (agentDriverRef.current === engine) {
        agentDriverRef.current = null;
      }
    };
  }, [handleSelectCharacterLocal]);

  useEffect(() => {
    agentDriverRef.current?.notifyCapabilitiesChanged();
  }, [characterId]);

  // Dual-insured pixel-accurate passthrough evaluation + Ctrl-unlock readiness
  const setPassthrough = useCallback((passthrough: boolean, ctrlUnlockArmed = false) => {
    if (
      lastPassthroughRef.current === passthrough &&
      lastPassthroughCtrlArmedRef.current === ctrlUnlockArmed
    ) {
      return;
    }
    lastPassthroughRef.current = passthrough;
    lastPassthroughCtrlArmedRef.current = ctrlUnlockArmed;
    window.petAPI?.setMousePassthrough(passthrough, ctrlUnlockArmed);
  }, []);

  const scheduleHoverHide = useCallback(() => {
    if (hoverHideTimerRef.current !== null) return;
    hoverHideTimerRef.current = window.setTimeout(() => {
      hoverHideTimerRef.current = null;
      if (!isDraggingRef.current && !isResizingRef.current) {
        setHovered(false);
      }
    }, 260);
  }, []);

  const cancelHoverHide = useCallback(() => {
    if (hoverHideTimerRef.current !== null) {
      window.clearTimeout(hoverHideTimerRef.current);
      hoverHideTimerRef.current = null;
    }
  }, []);

  const evaluatePointerAt = useCallback(
    (x: number, y: number, insideBounds: boolean, ctrlPressed: boolean) => {
      if (isDraggingRef.current || isResizingRef.current) {
        cancelHoverHide();
        setPassthrough(false);
        return;
      }

      if (clickThroughLockedRef.current) {
        cancelHoverHide();
        if (hoveredRef.current) setHovered(false);
        // Only arm Ctrl+Click unlock when Ctrl is held AND cursor is over opaque character pixels
        if (!insideBounds || !ctrlPressed) {
          if (ctrlUnlockReadyRef.current) setCtrlUnlockReady(false);
          setPassthrough(true, false);
          return;
        }
        const overChar = Boolean(rendererRef.current?.isOpaqueAtClientPoint(x, y, 12));
        if (overChar) {
          if (!ctrlUnlockReadyRef.current) setCtrlUnlockReady(true);
          setPassthrough(false, true);
        } else {
          if (ctrlUnlockReadyRef.current) setCtrlUnlockReady(false);
          setPassthrough(true, false);
        }
        return;
      }

      if (ctrlUnlockReadyRef.current) setCtrlUnlockReady(false);

      if (!insideBounds) {
        setPassthrough(true);
        if (hoveredRef.current) scheduleHoverHide();
        return;
      }

      const overResizeGrip = hoveredRef.current && pointInElement(resizeGripRef.current, x, y, 8);
      const overCharacter =
        overResizeGrip || Boolean(rendererRef.current?.isOpaqueAtClientPoint(x, y, 12));

      if (overCharacter) {
        cancelHoverHide();
        if (!hoveredRef.current) setHovered(true);
        setPassthrough(false);
      } else {
        setPassthrough(true);
        if (hoveredRef.current) scheduleHoverHide();
      }
    },
    [cancelHoverHide, scheduleHoverHide, setPassthrough]
  );

  const cancelActiveGestures = useCallback(() => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      window.petAPI?.endDrag();
    }
    if (isResizingRef.current) {
      isResizingRef.current = false;
      window.petAPI?.endResize();
    }
  }, []);

  // Cancel active drag/resize if OS focus is lost mid-gesture (Alt+Tab, UAC, etc.)
  useEffect(() => {
    window.addEventListener('blur', cancelActiveGestures);
    return () => window.removeEventListener('blur', cancelActiveGestures);
  }, [cancelActiveGestures]);

  // Electron IPC listeners (global cursor tick + tray/main actions)
  useEffect(() => {
    const api = window.petAPI;
    if (!api) return;

    const offCursor = api.onCursorTick((tick) => {
      cursorTargetRef.current = tick.normalized;
      const pollingAvailable = tick.ctrlPollingAvailable !== false;
      hasNativeCtrlPollingRef.current = pollingAvailable;
      if (pollingAvailable) {
        ctrlPressedRef.current = Boolean(tick.ctrlPressed);
      } else if (!tick.local.insideBounds) {
        ctrlPressedRef.current = false;
      }
      evaluatePointerAt(
        tick.local.x,
        tick.local.y,
        tick.local.insideBounds,
        ctrlPressedRef.current
      );
    });

    const offAction = api.onMainAction((action: PetMainAction) => {
      if (action.type === 'select-character') {
        handleSelectCharacterLocal(action.characterId);
      } else if (action.type === 'toggle-webcam') {
        if (webcamActiveRef.current) {
          stopPetWebcam();
        } else {
          void startPetWebcam();
        }
      } else if (action.type === 'calibrate') {
        trackerRef.current.calibrateNeutral();
        showPetToast(t.toastCalibrated);
      } else if (action.type === 'toggle-audio') {
        if (audioActiveRef.current) {
          stopPetAudio();
        } else {
          void startPetAudio();
        }
      } else if (action.type === 'lock-changed') {
        cancelActiveGestures();
        ctrlPressedRef.current = false;
        lastPassthroughRef.current = true;
        lastPassthroughCtrlArmedRef.current = false;
        setCtrlUnlockReady(false);
        setClickThroughLocked(action.locked);
        if (action.locked) {
          setHovered(false);
          showPetToast('已开启穿透 · Ctrl+左键解锁');
        } else {
          showPetToast('已解除穿透 · 可拖动/右键菜单');
        }
      } else if (action.type === 'visibility-changed') {
        if (!action.visible) {
          cancelActiveGestures();
          if (clickThroughLockedRef.current) {
            ctrlPressedRef.current = false;
            lastPassthroughRef.current = true;
            lastPassthroughCtrlArmedRef.current = false;
          }
          setHovered(false);
          setCtrlUnlockReady(false);
        }
        setVisible(action.visible);
      } else if (action.type === 'before-quit') {
        cancelActiveGestures();
        stopPetWebcam();
        stopPetAudio();
      }
    });

    return () => {
      offCursor();
      offAction();
      cancelHoverHide();
    };
  }, [
    cancelActiveGestures,
    cancelHoverHide,
    evaluatePointerAt,
    handleSelectCharacterLocal,
    showPetToast,
    startPetAudio,
    startPetWebcam,
    stopPetAudio,
    stopPetWebcam,
    t.toastCalibrated,
  ]);

  // 60fps independent WebGL2 + Physics + Pet-side MediaPipe Face Tracking loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();
    let telemetryAccum = 0;

    const frame = (now: number) => {
      rafId = requestAnimationFrame(frame);
      const dt = Math.min((now - lastTime) / 1000, 0.05);
      lastTime = now;

      if (targetParamsRef.current) {
        const alpha = 1 - Math.exp(-11 * dt);
        let maxDiff = 0;
        for (const [k, targetVal] of Object.entries(targetParamsRef.current)) {
          const id = k as ParamId;
          const cur = manualParamsRef.current[id];
          const next = lerp(cur, targetVal, alpha);
          manualParamsRef.current[id] = next;
          maxDiff = Math.max(maxDiff, Math.abs(next - targetVal));
        }
        if (maxDiff < 0.004) {
          manualParamsRef.current = { ...targetParamsRef.current };
          targetParamsRef.current = null;
        }
      }

      const working: ParamValues = { ...manualParamsRef.current };
      const mode = trackingModeRef.current;
      let allowAutoBlink = true;

      // 1. Pet-side MediaPipe webcam face tracking with downward-gaze anti-squint & centering
      let faceApplied = false;
      if (trackerRef.current.isRunning()) {
        const { params: tracked, telemetry: tel } = trackerRef.current.step(
          trackingConfigRef.current,
          { petEyeCompensation: true }
        );
        if (tracked && tel.faceDetected) {
          allowAutoBlink = false;
          faceApplied = true;
          Object.assign(working, tracked);
        }
        telemetryAccum += dt;
        if (telemetryAccum >= 0.066) {
          telemetryAccum = 0;
          socketRef.current?.send({ type: 'pet:telemetry', telemetry: tel });
        }
      }

      // 2. Global cursor follow or demo curve when webcam isn't actively driving head
      if (!faceApplied) {
        if (mode === 'demo') {
          const tSec = now / 1000;
          working.ParamAngleX = Math.sin(tSec * 0.92) * 16 + Math.sin(tSec * 0.37) * 4;
          working.ParamAngleY = Math.sin(tSec * 1.2) * 8;
          working.ParamAngleZ = Math.cos(tSec * 0.78) * 7.5;
          working.ParamBodyAngleX = Math.sin(tSec * 0.92 - 0.35) * 7.5;
          working.ParamBodyAngleY = Math.sin(tSec * 1.2 - 0.4) * 3.5;
          working.ParamBodyAngleZ = Math.cos(tSec * 0.78 - 0.32) * 5.2;
          working.ParamArmL = Math.sin(tSec * 1.15) * 0.2;
          working.ParamArmR = Math.sin(tSec * 1.15 + 0.6) * 0.2;
          working.ParamEyeBallX = Math.sin(tSec * 1.35) * 0.7;
          working.ParamEyeBallY = Math.sin(tSec * 0.85) * 0.32;
          const talkGate = Math.max(0, Math.sin(tSec * 0.85));
          const syllable = Math.max(0, Math.sin(tSec * 5.2) * 0.5 + 0.5) * talkGate;
          working.ParamMouthOpenY = Math.max(working.ParamMouthOpenY, syllable * 0.68);
          working.ParamMouthFunnel = Math.max(
            working.ParamMouthFunnel,
            Math.max(0, Math.cos(tSec * 2.1)) * 0.4 * talkGate
          );
          working.ParamMouthForm = lerp(
            working.ParamMouthForm,
            0.35 + Math.sin(tSec * 1.7) * 0.5,
            talkGate * 0.6
          );
        } else if (mode !== 'manual') {
          const cAlpha = 1 - Math.exp(-8.5 * dt);
          cursorSmoothRef.current.x = lerp(
            cursorSmoothRef.current.x,
            cursorTargetRef.current.x,
            cAlpha
          );
          cursorSmoothRef.current.y = lerp(
            cursorSmoothRef.current.y,
            cursorTargetRef.current.y,
            cAlpha
          );
          const cx = cursorSmoothRef.current.x;
          const cy = cursorSmoothRef.current.y;

          working.ParamAngleX = cx * 24;
          working.ParamAngleY = cy * 18;
          working.ParamAngleZ = cx * -7.5;
          working.ParamBodyAngleX = cx * 9.5;
          working.ParamBodyAngleY = cy * 4.5;
          working.ParamBodyAngleZ = cx * -5.5;
          working.ParamEyeBallX = cx * 0.88;
          working.ParamEyeBallY = cy * 0.75;
          working.ParamArmL = -cx * 0.14 + cy * 0.08;
          working.ParamArmR = cx * 0.14 + cy * 0.08;
        }
      }

      // 3. Pet-side microphone audio lip-sync
      if (audioActiveRef.current) {
        const lip = audioRef.current.getMouthOpen();
        if (lip > 0.03) {
          working.ParamMouthOpenY = Math.max(working.ParamMouthOpenY, lip);
        }
      }

      // 4. Remote live frame from WebUI (TTS mouth highest priority; TTL 250ms)
      const remote = remoteFrameRef.current;
      if (remote && Date.now() - remote.ts <= 250) {
        if (remote.mouthOnly) {
          if (typeof remote.params.ParamMouthOpenY === 'number') {
            working.ParamMouthOpenY = remote.params.ParamMouthOpenY;
          }
          if (typeof remote.params.ParamMouthForm === 'number') {
            working.ParamMouthForm = remote.params.ParamMouthForm;
          }
          if (typeof remote.params.ParamMouthFunnel === 'number') {
            working.ParamMouthFunnel = remote.params.ParamMouthFunnel;
          }
          if (typeof remote.params.ParamMouthPucker === 'number') {
            working.ParamMouthPucker = remote.params.ParamMouthPucker;
          }
          if (typeof remote.params.ParamMouthTongueOut === 'number') {
            working.ParamMouthTongueOut = remote.params.ParamMouthTongueOut;
          }
          if (typeof remote.params.ParamMouthPress === 'number') {
            working.ParamMouthPress = remote.params.ParamMouthPress;
          }
          if (typeof remote.params.ParamMouthShrug === 'number') {
            working.ParamMouthShrug = remote.params.ParamMouthShrug;
          }
          if (typeof remote.params.ParamMouthUpperUp === 'number') {
            working.ParamMouthUpperUp = remote.params.ParamMouthUpperUp;
          }
          if (typeof remote.params.ParamMouthLowerDown === 'number') {
            working.ParamMouthLowerDown = remote.params.ParamMouthLowerDown;
          }
        } else {
          Object.assign(working, remote.params);
        }
      }

      // 5. Autonomous AI Agent driver (keyframes, lip-sync, semantic idle motion, blend-out)
      if (agentDriverRef.current?.sample(working, dt)) {
        if (agentDriverRef.current.isControllingEyes()) {
          allowAutoBlink = false;
        }
      }

      const finalParams = physicsRef.current.update(
        dt,
        working,
        physicsConfigRef.current,
        allowAutoBlink
      );
      rendererRef.current?.render(finalParams, petRenderOptionsRef.current);
    };

    rafId = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(rafId);
  }, []);

  // Pointer drag, Ctrl+Left-Click passthrough toggle, right-click menu & wheel zoom
  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const isCtrl = e.ctrlKey || ctrlPressedRef.current;
    const overChar = Boolean(rendererRef.current?.isOpaqueAtClientPoint(e.clientX, e.clientY, 12));

    // Ctrl + Left Click toggles click-through lock without triggering a drag or macOS context menu
    if (isCtrl && overChar) {
      e.preventDefault();
      suppressContextMenuUntilRef.current = performance.now() + 500;
      window.petAPI?.setClickThroughLocked(!clickThroughLockedRef.current);
      return;
    }

    if (clickThroughLockedRef.current || !overChar) return;
    isDraggingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    window.petAPI?.startDrag();
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current) {
      window.petAPI?.dragMove();
      return;
    }
    if (isResizingRef.current) {
      window.petAPI?.resizeMove();
      return;
    }
    const now = performance.now();
    const ctrlChanged = !hasNativeCtrlPollingRef.current && e.ctrlKey !== ctrlPressedRef.current;
    if (!ctrlChanged && now - lastPointerHitCheckRef.current < 20) return;
    lastPointerHitCheckRef.current = now;
    if (!hasNativeCtrlPollingRef.current) {
      ctrlPressedRef.current = e.ctrlKey;
    }
    evaluatePointerAt(e.clientX, e.clientY, true, e.ctrlKey || ctrlPressedRef.current);
  };

  const handleStagePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (isDraggingRef.current) {
      isDraggingRef.current = false;
      window.petAPI?.endDrag();
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
    }
  };

  const handleStageContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (
      shouldSuppressPetContextMenu({
        ctrlKey: e.ctrlKey,
        nowMs: performance.now(),
        suppressUntilMs: suppressContextMenuUntilRef.current,
      })
    ) {
      return;
    }
    if (clickThroughLockedRef.current) return;
    if (!rendererRef.current?.isOpaqueAtClientPoint(e.clientX, e.clientY, 12)) return;
    window.petAPI?.showContextMenu();
  };

  const handleStageWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (clickThroughLockedRef.current) return;
    if (!rendererRef.current?.isOpaqueAtClientPoint(e.clientX, e.clientY, 12)) return;
    window.petAPI?.wheelZoom(e.deltaY);
  };

  const handleResizePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || clickThroughLockedRef.current) return;
    e.stopPropagation();
    isResizingRef.current = true;
    e.currentTarget.setPointerCapture(e.pointerId);
    window.petAPI?.startResize();
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isResizingRef.current) return;
    e.stopPropagation();
    window.petAPI?.resizeMove();
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!isResizingRef.current) return;
    e.stopPropagation();
    isResizingRef.current = false;
    window.petAPI?.endResize();
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
  };

  const showResizeGrip = hovered && !clickThroughLocked && !loading;
  const badgeText = ctrlUnlockReady ? 'Ctrl + 左键 解锁穿透' : petToast;

  return (
    <div
      className={`relative w-screen h-screen overflow-hidden select-none bg-transparent ${
        ctrlUnlockReady
          ? 'cursor-pointer'
          : clickThroughLocked
            ? 'cursor-default'
            : 'cursor-grab active:cursor-grabbing'
      }`}
      onPointerDown={handleStagePointerDown}
      onPointerMove={handleStagePointerMove}
      onPointerUp={handleStagePointerUp}
      onPointerCancel={handleStagePointerUp}
      onLostPointerCapture={handleStagePointerUp}
      onContextMenu={handleStageContextMenu}
      onWheel={handleStageWheel}
    >
      <video ref={videoRef} playsInline muted className="hidden" />
      <canvas ref={canvasRef} className="w-full h-full block bg-transparent" />

      {/* Minimal non-interactive status badge (Ctrl-unlock readiness or 1.5s toast) */}
      {badgeText && (
        <div
          className="fixed bottom-3 left-1/2 -translate-x-1/2 z-30 px-3 py-1 rounded-full text-[11px] font-medium whitespace-nowrap pointer-events-none shadow-md"
          style={{
            background: 'rgba(15, 23, 42, 0.78)',
            color: '#f8fafc',
            backdropFilter: 'blur(10px)',
            border: '1px solid rgba(255, 255, 255, 0.16)',
          }}
        >
          {badgeText}
        </div>
      )}

      {/* Subtle Bottom-Right Proportional Resize Corner Handle (only when unlocked & hovered) */}
      <div
        ref={resizeGripRef}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        onLostPointerCapture={handleResizePointerUp}
        data-tooltip={t.petResizeHint}
        className={`fixed bottom-1.5 right-1.5 z-30 w-4 h-4 rounded flex items-end justify-end p-0.5 cursor-nwse-resize transition-opacity duration-200 ${
          showResizeGrip ? 'opacity-65 hover:opacity-100 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
        style={{
          background: 'rgba(15, 23, 42, 0.28)',
          border: '1px solid rgba(255, 255, 255, 0.22)',
        }}
      >
        <span
          className="block w-2 h-2 border-r-[1.5px] border-b-[1.5px] rounded-br-[1px]"
          style={{ borderColor: 'rgba(255, 255, 255, 0.85)' }}
        />
      </div>

      <span className="sr-only">{trackingMode}</span>
    </div>
  );
}

export default PetApp;
