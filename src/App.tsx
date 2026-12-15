import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Eye,
  EyeOff,
  Lock,
  Maximize2,
  PictureInPicture2,
  Redo2,
  RotateCcw,
  Sparkles,
  Undo2,
  Unlock,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  createDefaultParams,
  createDefaultTrackingConfig,
  EXPRESSION_PRESETS,
  PARAM_DEFINITIONS,
  mergeTrackingConfig,
  type CharacterId,
  type FaceTrackingConfig,
  type HoloCardSettings,
  type IPhoneBridgeStatus,
  type ParamDefinition,
  type ParamGroupId,
  type ParamId,
  type ParamValues,
  type PhysicsConfig,
  type PhysicsExternalForce,
  type RenderOptions,
  type RigCapabilities,
  type RigManifest,
  type SharedStudioControl,
  type TrackingMode,
  type TrackingSource,
  type TrackingTelemetry,
  type VowelPreset,
} from './types/live2d';
import {
  CHARACTER_PACKS,
  DEFAULT_CHARACTER_ID,
  findCharacterPack,
  getCharacterPack,
  getNextCharacterId,
  registerRemoteCharacterPacks,
  resolvePackCopy,
  resolvePropLabel,
  unregisterRemoteCharacterPacks,
} from './characters/registry';
import { loadCharacterRigWithFallback } from './characters/remoteRigLoader';
import { resolveCharacterSelection } from './characters/selection';
import { countWornOutfitAccessories, resolveOutfitAccessoryIds } from './characters/outfitAccessories';
import {
  closeMiniStageWindow,
  isDocumentPipSupported,
  openMiniStageWindow,
  shouldShowMiniStageButton,
  syncMiniStageTheme,
} from './bridge/miniStagePip';
import { Live2DPhysicsEngine } from './engine/physics';
import { Live2DWebGLRenderer } from './engine/webglRenderer';
import { AudioLipSyncAnalyzer, WebcamFaceTracker } from './engine/faceTracker';
import { DeviceGyroTracker } from './engine/gyroTracker';
import { IPhoneVtsTracker } from './engine/iphoneTracker';
import {
  evaluateIphoneStatusAutoMode,
  planTrackingSourceSwitch,
  readPrivacyWarnDismissed,
  resolveEffectiveTrackingSource,
  resolveInitialTrackingSource,
  resolveWebcamUiActive,
  restorePrivacyModeConfig,
  shouldPromptBeforeDisablingPrivacy,
  shouldResetTelemetryOnModeChange,
  shouldRestorePrivacyOnModeChange,
  writePrivacyWarnDismissed,
} from './engine/trackingSourceState';
import { getSpeechEngine, type MouthShape } from './engine/speech';
import { AgentDriverEngine } from './engine/agentDriver';
import { fitLookToRig, MAX_LOOK_BYTES, parsePreset, serializePreset } from './engine/lookPresetIo';
import { DesktopModeCapsule, TopToolbar } from './components/TopToolbar';
import type { HoloCardFrameInput } from './components/HoloCardStage';

// Loaded on demand so the WebGL2 Holo Card showcase, procedural textures, and offline exporter
// add zero bytes to the initial Studio bundle.
const LazyHoloCardStage = lazy(() =>
  import('./components/HoloCardStage').then((m) => ({ default: m.HoloCardStage }))
);
const LazySarCardStage = lazy(() => import('./sarCard/SarCardStage'));
import { useStudioMusic, validateMedia } from './hooks/useStudioMusic';
import { TrackingDock } from './components/TrackingDock';
import { InspectorPanel, type InspectorTab } from './components/InspectorPanel';
import type { HeadAngles } from './components/headDirections';
import { MiniStagePipView } from './components/MiniStagePipView';
import { MobileStudioChrome, type MobileSheetId } from './components/MobileStudioChrome';
import { WorkshopShelf } from './components/WorkshopShelf';
import { itemSlug } from './sarCard/sarPresets';
import { CommandPalette } from './components/CommandPalette';
import { CubismExportDialog, type CubismExportSummary } from './components/CubismExportDialog';
import { PrivacyConfirmDialog } from './components/PrivacyConfirmDialog';
import { CUBISM_EXPORT_COPY } from './export/cubismPrompt';
import { ShortcutHelpModal } from './components/ShortcutHelpModal';
import { REGION_FEEDBACK_COPY, RegionFeedback } from './components/RegionFeedback';
import { StudioQuickActions } from './components/StudioQuickActions';
import { SourceNotice, StudioTools, QQGroupDialog, WeChatContactDialog, ShareFallback } from './components/StudioTools';
import { StudioTour, TourInvite, TOUR_DONE_KEY } from './components/StudioTour';
import { filterParamDefinitionsForCapabilities } from './components/studioPanelModel';
import { useStudioExtras } from './components/studioI18nExtras';
import { useI18n } from './i18n/translations';
import { useOnlineCount } from './components/BrandLinkWithGuide';
import { useMobileKeyboard } from './hooks/useMobileKeyboard';
import { useSafariBleed } from './hooks/useSafariBleed';
import {
  MAX_GUESTS,
  addGuest,
  applyActorView,
  applyLookShift,
  createSoloCast,
  decodeCast,
  encodeCast,
  isRemoteCharacterFromRepo,
  loadStoredCast,
  mirrorParams,
  removeGuestsFromRepo,
  storeCast,
  type StageCast,
} from './stage/cast';
import { GuestActorCanvas } from './stage/GuestActorCanvas';
import type { GuestRuntimeRegistry } from './stage/guestRuntime';
import {
  findMd3Backdrop,
  parseMd3BackdropParam,
} from './stage/md3Backdrops';
import { isHomeView, stageHome } from './stage/stageLayout';
import { StageCastPanel } from './stage/StageCastPanel';
import { evaluateAgentKeyframes, getKeyframesDurationSec } from './engine/agentTimeline';
import type { AgentKeyframe } from './types/agentDriver';
import {
  ACCESSORY_REPO_STORAGE_KEY,
  inspectLoadableAccessories,
  parseGitHubRepoSpec,
  probeAccessoryImageWithFallback,
  resolveRepoAccessoryName,
} from './accessories/githubAccessoryRepo';
import { ACCESSORY_COPY } from './accessories/accessoryI18n';
import {
  MAX_WORN_ACCESSORIES,
  WORN_STORAGE_KEY,
  accessoryPartGeometry,
  accessoryPartId,
  augmentRigManifest,
  parseWorn,
  serializeWorn,
  wearAccessory,
  type WornAccessory,
} from './accessories/userAccessories';
import { ExtensionHubPanel } from './packages/ExtensionHubPanel';
import {
  fetchGitHubPackage,
  fetchSandboxPluginSource,
  parsePackageSpecList,
} from './packages/githubPackageRepo';
import {
  createInitialPackageAutoLoadController,
  resolveInitialPackageSpecs,
} from './packages/initialPackageAutoLoad';
import {
  PACKAGE_LIMITS,
  resolveLocalizedText,
  type DeclarativeExpressionPreset,
  type DeclarativeMotionPreset,
  type DeclarativeStageTheme,
  type LoadedGitHubPackage,
  type LoadedSandboxPlugin,
} from './packages/packageProtocol';
import { PluginConsentModal } from './plugins/PluginConsentModal';
import { PluginWidgetDock, type ActiveSandboxPluginInstance } from './plugins/PluginWidgetDock';
import { clearRepoPluginStorage } from './plugins/pluginSandboxBridge';
import { ACCESSORY_LIMITS } from './accessories/accessoryProtocol';
import { STAGE_COPY } from './stage/stageI18n';
import { PetBridgeSocket, fetchPetStatus, requestClosePet, requestOpenPet, requestPetCommand, UNAVAILABLE_PET_STATUS } from './bridge/petBridgeClient';
import {
  buildStudioShareUrl,
  readCardSettings,
  clearStoredAccessoryRepoOnUnload,
  resolveAccessoryRepoAfterUnload,
} from './bridge/shareUrl';
import type { PetBridgeMessage, PetCommandAction, PetRuntimeStatus, PetSyncState } from './types/petBridge';
import {
  ObsBridgeSocket,
  clearObsReceivedAccessoryCache,
  clearObsSentAccessoryCache,
  createBackgroundTicker,
  prepareAccessoriesForObsSync,
  probeObsBridge,
  restoreAccessoriesFromObsSync,
} from './bridge/obsBridgeClient';
import {
  OBS_FRAME_HEARTBEAT_MS,
  UNAVAILABLE_OBS_STATUS,
  buildObsTransparentUrl,
  decodeParamValues,
  encodeParamValues,
  paramsArrayChanged,
  resolveObsDriverTier,
  resolveObsViewLock,
  type ObsBridgeMessage,
  type ObsBridgeStatus,
  type ObsLiveFrame,
  type ObsPartStateMap,
  type ObsStageSnapshot,
} from './types/obsBridge';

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

const INITIAL_IPHONE_STATUS: IPhoneBridgeStatus = {
  connected: false,
  receiving: false,
  iphoneIp: '',
  iphonePort: 21412,
  listenPort: 11125,
  pps: 0,
  pcIps: [],
  lastError: null,
};

const EMPTY_CAPABILITIES: RigCapabilities = {
  ledGlow: false,
  whaleTail: false,
  headFins: false,
  catEars: false,
  starryEyes: false,
  bust: false,
  head9Axis: false,
};

const DEFAULT_PHYSICS_CONFIG: PhysicsConfig = {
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

const IPHONE_IP_STORAGE_KEY = 'live2d-studio-iphone-ip';
const TRACKING_SOURCE_STORAGE_KEY = 'live2d-studio-tracking-source';
const MAX_HISTORY = 30;

const speechEngine = getSpeechEngine();
const speechMouth: MouthShape = { open: 0, form: 0.25, funnel: 0, pucker: 0 };
const petSpeechMouth: MouthShape = { open: 0, form: 0.25, funnel: 0, pucker: 0 };

interface HistorySnapshot {
  label: string;
  params: ParamValues;
  activeExpressionId: string;
  activeVowelId: VowelPreset['id'] | null;
  partStates: Record<string, { visible: boolean; opacity: number }>;
  physicsConfig: PhysicsConfig;
}

interface ToastState {
  id: number;
  message: string;
  canUndo?: boolean;
}

const UNINIT = Symbol('uninitialized');
function useLazyRef<T>(factory: () => T): React.MutableRefObject<T> {
  const ref = useRef<T | typeof UNINIT>(UNINIT);
  if (ref.current === UNINIT) {
    ref.current = factory();
  }
  return ref as React.MutableRefObject<T>;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function getIsMobileViewport(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerWidth < 1024;
}

function homeView(guests = 0, rig?: RigManifest | null) {
  return stageHome(window.innerWidth, window.innerHeight, guests, rig);
}

function isLocalBridgeHost(): boolean {
  if (typeof window === 'undefined') return false;
  const host = window.location.hostname;
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host.startsWith('192.168.') ||
    host.startsWith('10.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(host)
  );
}

function clonePartStates(
  src: Record<string, { visible: boolean; opacity: number }>
): Record<string, { visible: boolean; opacity: number }> {
  const out: Record<string, { visible: boolean; opacity: number }> = {};
  for (const [k, v] of Object.entries(src)) {
    out[k] = { visible: v.visible, opacity: v.opacity };
  }
  return out;
}

const MIN_ZOOM = 0.3;
// No practical ceiling: 50x is only a guard against runaway wheel input and float precision loss.
const MAX_ZOOM = 50;
const ZOOM_BUTTON_STEP = 1.15;

// Pan lives in clip space while the model spans roughly +-zoom there, so the
// reachable range has to grow with zoom or the edges (face, feet) can never be
// dragged to the middle of the stage once zoomed in.
function panLimitFor(zoom: number): number {
  return Math.max(0.85, zoom);
}

function clampPan(value: number, zoom: number): number {
  const limit = panLimitFor(zoom);
  return Math.max(-limit, Math.min(limit, value));
}

function clampZoom(zoom: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, zoom));
}

// Zoom around the stage center: whatever sits in the middle stays there.
function zoomView<T extends { zoom: number; panX: number; panY: number }>(prev: T, rawZoom: number): T {
  const zoom = clampZoom(rawZoom);
  const k = zoom / prev.zoom;
  return {
    ...prev,
    zoom,
    panX: clampPan(prev.panX * k, zoom),
    panY: clampPan(prev.panY * k, zoom),
  };
}

// Zoom around a point given in clip space (-1..1, y up): the model point under it stays under it.
function zoomViewAt<T extends { zoom: number; panX: number; panY: number }>(
  prev: T,
  rawZoom: number,
  focusX: number,
  focusY: number
): T {
  const zoom = clampZoom(rawZoom);
  const k = zoom / prev.zoom;
  return {
    ...prev,
    zoom,
    panX: clampPan(focusX - (focusX - prev.panX) * k, zoom),
    panY: clampPan(focusY - (focusY - prev.panY) * k, zoom),
  };
}

// Client pixels -> clip space of the stage canvas.
function clientToClip(el: Element | null, clientX: number, clientY: number): [number, number] {
  const r = el?.getBoundingClientRect();
  if (!r || r.width <= 0 || r.height <= 0) return [0, 0];
  return [((clientX - r.left) / r.width) * 2 - 1, -(((clientY - r.top) / r.height) * 2 - 1)];
}

function parseInitialQuery() {
  if (typeof window === 'undefined') {
    return {
      obsMode: false,
      obsLockView: false,
      explicitWebcam: false,
      explicitDemo: false,
      charId: DEFAULT_CHARACTER_ID,
      mode: 'cursor' as TrackingMode,
      source: null as TrackingSource | null,
      zoom: null as number | null,
      panX: null as number | null,
      panY: null as number | null,
      backgroundStyle: null as RenderOptions['backgroundStyle'] | null,
      backgroundColorId: null as string | null,
      cast: null as StageCast | null,
      accessoriesRepo: null as string | null,
      packageRepos: [] as string[],
      rawCharParam: null as string | null,
      holoCard: false,
      sarCard: null as string | null,
    };
  }
  const sp = new URLSearchParams(window.location.search);
  const obsMode = sp.get('obs') === '1' || sp.get('obs') === 'true';
  const obsLockView = resolveObsViewLock(window.location.search);
  const holoCard =
    !obsMode && (sp.get('card') === '1' || sp.get('card') === 'true' || sp.get('holo') === '1');
  const rawCharParam = sp.get('char');
  const matchedPack = findCharacterPack(rawCharParam ?? undefined);
  const charId = matchedPack ? matchedPack.id : DEFAULT_CHARACTER_ID;
  const modeRaw = sp.get('mode');
  const mode: TrackingMode =
    modeRaw === 'demo' || (obsMode && modeRaw === 'webcam') || modeRaw === 'manual' || modeRaw === 'cursor'
      ? modeRaw
      : obsMode
        ? 'webcam'
        : 'cursor';
  const sourceRaw = sp.get('source');
  const source: TrackingSource | null =
    sourceRaw === 'webcam' ? 'webcam' : sourceRaw === 'iphone' ? 'iphone' : null;
  const explicitWebcam = modeRaw === 'webcam' && sourceRaw === 'webcam';
  const explicitDemo = modeRaw === 'demo';
  const z = parseFloat(sp.get('zoom') ?? '');
  const px = parseFloat(sp.get('panX') ?? '');
  const py = parseFloat(sp.get('panY') ?? '');
  const bg = sp.get('bg');
  const backgroundColorId = parseMd3BackdropParam(bg);
  const backgroundStyle: RenderOptions['backgroundStyle'] | null = backgroundColorId
    ? 'md3'
    : bg === 'dark' || bg === 'transparent' || bg === 'chroma' || bg === 'studio'
      ? bg
      : null;
  return {
    obsMode,
    obsLockView,
    explicitWebcam,
    explicitDemo,
    charId,
    mode,
    source,
    zoom: Number.isFinite(z) ? clampZoom(z) : null,
    panX: Number.isFinite(px) ? clampPan(px, Number.isFinite(z) ? clampZoom(z) : 1) : null,
    panY: Number.isFinite(py) ? clampPan(py, Number.isFinite(z) ? clampZoom(z) : 1) : null,
    backgroundStyle,
    backgroundColorId,
    cast: decodeCast(sp.get('cast')),
    accessoriesRepo: parseGitHubRepoSpec(sp.get('accessories'))?.spec ?? null,
    packageRepos: parsePackageSpecList(sp.get('pkg')).map((r) => r.spec),
    rawCharParam,
    holoCard,
    // ?pkg=owner/repo&sar=<card file name>: opens a published SAR card once its repo has loaded
    sarCard: /^[A-Za-z0-9._-]{1,80}$/.test(sp.get('sar') ?? '') ? sp.get('sar') : null,
  };
}

function loadStoredWornAccessories(): WornAccessory[] {
  try {
    return parseWorn(window.localStorage.getItem(WORN_STORAGE_KEY));
  } catch {
    return [];
  }
}

/** Pushes each worn accessory's current position / size to the renderer without reloading the rig. */
function applyAccessoryGeometry(
  renderer: Live2DWebGLRenderer,
  base: RigManifest,
  worn: readonly WornAccessory[]
): void {
  for (const item of worn) {
    const { bounds, pivot } = accessoryPartGeometry(base, item);
    renderer.updatePartGeometry(accessoryPartId(item.anchor, item.key), bounds, pivot);
  }
}

export function App() {
  const { locale, t, getPartLabel } = useI18n();
  const onlineCount = useOnlineCount();
  const onlineLabel = onlineCount == null ? null : t.onlineCount.replace('{n}', String(onlineCount));
  const extras = useStudioExtras(locale);
  const initialQueryRef = useLazyRef(parseInitialQuery);
  const isObsMode = initialQueryRef.current.obsMode;
  const [contact, setContact] = useState<'qq' | 'wechat' | null>(null);
  const [sourceOpen, setSourceOpen] = useState(() =>
    Boolean(import.meta.env.VITE_SOURCE_ZIP) && new URLSearchParams(window.location.search).get('download') === 'source'
  );
  const [toolsOpen, setToolsOpen] = useState(false);
  const [manualShare, setManualShare] = useState<{ url: string; title: string; note?: string } | null>(null);
  const handleOpenTools = useCallback(() => {
    setToolsOpen(true);
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
  }, []);
  const [tourOpen, setTourOpen] = useState(false);
  const backgroundLoadRef = useRef(0);

  // Session state machine: targetCharacterId is the requested pack; shownCharacterId tracks loaded rig
  const [targetCharacterId, setTargetCharacterId] = useState<CharacterId>(
    initialQueryRef.current.charId
  );
  const resumeLoadedRig = useRef<CharacterId | null>(null);
  const pendingSwitch = useRef<CharacterId | null>(null);
  const [shownCharacterId, setShownCharacterId] = useState<CharacterId | null>(null);
  const [contextRestoreTick, setContextRestoreTick] = useState(0);

  const [isMobile, setIsMobile] = useState<boolean>(getIsMobileViewport);
  useMobileKeyboard(isMobile && !isObsMode);
  const safariBleed = useSafariBleed(isMobile && !isObsMode);
  const [mobileSheet, setMobileSheet] = useState<MobileSheetId>(null);
  const [inspectorOpen, setInspectorOpen] = useState<boolean>(true);
  const [chromeHidden, setChromeHidden] = useState(false);
  const [parameterTarget, setParameterTarget] = useState<ParamDefinition | null>(null);
  const [inspectorTab, setInspectorTab] = useState<InspectorTab>('params');
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [privacyConfirmOpen, setPrivacyConfirmOpen] = useState<boolean>(false);
  const [theme, setTheme] = useState<'light' | 'dark'>('light');
  const [manifest, setManifest] = useState<RigManifest | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [trackingMode, setTrackingMode] = useState<TrackingMode>(initialQueryRef.current.mode);
  const [trackingSource, setTrackingSource] = useState<TrackingSource>(() => {
    let savedSource: string | null = null;
    try {
      savedSource = window.localStorage.getItem(TRACKING_SOURCE_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    return resolveInitialTrackingSource({
      querySource: initialQueryRef.current.source,
      obsMode: initialQueryRef.current.obsMode,
      isMobile: getIsMobileViewport(),
      savedSource,
    });
  });
  const [webcamRunning, setWebcamRunning] = useState<boolean>(false);
  const [mockTrackingActive, setMockTrackingActive] = useState<boolean>(false);
  const [iphoneBridgeAvailable, setIphoneBridgeAvailable] = useState<boolean | null>(null);
  const [iphoneStatus, setIphoneStatus] = useState<IPhoneBridgeStatus>(INITIAL_IPHONE_STATUS);
  const [iphoneIpInput, setIphoneIpInput] = useState<string>(() => {
    try {
      return window.localStorage.getItem(IPHONE_IP_STORAGE_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [iphonePortInput, setIphonePortInput] = useState<string>('21412');
  const [iphoneConnecting, setIphoneConnecting] = useState<boolean>(false);
  const [activeExpressionId, setActiveExpressionId] = useState<string>('default');
  const [activeVowelId, setActiveVowelId] = useState<VowelPreset['id'] | null>('REST');
  const [renderOptions, setRenderOptions] = useState<RenderOptions>(() => ({
    showMeshWireframe: false,
    showPivots: false,
    showBounds: false,
    head9AxisEnabled: true,
    backgroundStyle: initialQueryRef.current.obsMode
      ? 'transparent'
      : initialQueryRef.current.backgroundStyle ?? 'studio',
    backgroundColorId: initialQueryRef.current.backgroundColorId,
    zoom: initialQueryRef.current.zoom ?? homeView().zoom,
    panX: initialQueryRef.current.panX ?? 0,
    panY: initialQueryRef.current.panY ?? homeView().panY,
  }));

  const [physicsConfig, setPhysicsConfig] = useState<PhysicsConfig>(() => ({
    ...DEFAULT_PHYSICS_CONFIG,
  }));

  const [trackingConfig, setTrackingConfig] = useState<FaceTrackingConfig>(() =>
    createDefaultTrackingConfig()
  );

  const [partStates, setPartStates] = useState<Record<string, { visible: boolean; opacity: number }>>({});
  const [uiParams, setUiParams] = useState<ParamValues>(() => createDefaultParams());
  const [cameraStarting, setCameraStarting] = useState(false);
  const [gyroActive, setGyroActive] = useState(false);
  const [audioActive, setAudioActive] = useState(false);
  const [audioStarting, setAudioStarting] = useState(false);
  const audioStartId = useRef(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [historyMeta, setHistoryMeta] = useState({ canUndo: false, canRedo: false });
  const [telemetry, setTelemetry] = useState<TrackingTelemetry>(IDLE_TELEMETRY);
  const [petStatus, setPetStatus] = useState<PetRuntimeStatus>(UNAVAILABLE_PET_STATUS);
  const [petBridgeChecked, setPetBridgeChecked] = useState(false);
  const [petBusy, setPetBusy] = useState(false);
  const [obsBridgeStatus, setObsBridgeStatus] = useState<ObsBridgeStatus>(UNAVAILABLE_OBS_STATUS);
  const [obsBridgeChecked, setObsBridgeChecked] = useState(false);
  const [obsLockView, setObsLockView] = useState<boolean>(false);
  const [obsStudioConnected, setObsStudioConnected] = useState<boolean>(false);
  const [pipSupported] = useState<boolean>(() => isDocumentPipSupported());
  const [pipWindow, setPipWindow] = useState<Window | null>(null);
  const [miniStageBusy, setMiniStageBusy] = useState(false);
  const [holoCardOpen, setHoloCardOpen] = useState<boolean>(() => initialQueryRef.current.holoCard);
  const [sarCardOpen, setSarCardOpen] = useState(false);
  const [sarCardItem, setSarCardItem] = useState<string | undefined>(undefined);
  const [holoCardSettings, setHoloCardSettings] = useState<HoloCardSettings>(() =>
    readCardSettings(initialQueryRef.current.holoCard ? new URLSearchParams(window.location.search) : undefined)
  );

  const stageRef = useRef<HTMLElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const pipVideoRef = useRef<HTMLVideoElement | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const pipWindowRef = useRef<Window | null>(null);
  pipWindowRef.current = pipWindow;
  const miniStageOpen = pipWindow !== null;
  const miniStageOpenRef = useRef(miniStageOpen);
  miniStageOpenRef.current = miniStageOpen;
  const miniStageRenderRef = useRef<((params: ParamValues) => void) | null>(null);
  const miniStageCleanupRef = useRef<(() => void) | null>(null);
  const holoCardOpenRef = useRef(holoCardOpen);
  holoCardOpenRef.current = holoCardOpen;
  const holoCardRenderRef = useRef<((input: HoloCardFrameInput) => void) | null>(null);

  const rendererRef = useRef<Live2DWebGLRenderer | null>(null);

  // Stage cast: the main character plus guest characters sharing the stage (see src/stage/cast.ts).
  // A cast in the URL wins (share links, OBS browser sources); OBS never reads local storage.
  const [stageCast, setStageCast] = useState<StageCast>(
    () =>
      initialQueryRef.current.cast ??
      (initialQueryRef.current.obsMode ? null : loadStoredCast()) ??
      createSoloCast()
  );
  const stageCastRef = useRef(stageCast);
  stageCastRef.current = stageCast;
  const [guestFailures, setGuestFailures] = useState<ReadonlySet<string>>(() => new Set());
  const [guestRetries, setGuestRetries] = useState<Record<string, number>>({});
  const [castPanelOpen, setCastPanelOpen] = useState(false);
  const [accessoryPanelOpen, setAccessoryPanelOpen] = useState(false);
  const [activeAccessoryRepo, setActiveAccessoryRepo] = useState<string>(() => {
    if (initialQueryRef.current.accessoriesRepo) return initialQueryRef.current.accessoriesRepo;
    try {
      const saved = window.localStorage.getItem(ACCESSORY_REPO_STORAGE_KEY);
      return parseGitHubRepoSpec(saved)?.spec ?? '';
    } catch {
      return '';
    }
  });
  const [wornAccessories, setWornAccessories] = useState<WornAccessory[]>(loadStoredWornAccessories);
  const wornAccessoriesRef = useRef(wornAccessories);
  wornAccessoriesRef.current = wornAccessories;
  const [loadedPackages, setLoadedPackages] = useState<LoadedGitHubPackage[]>([]);
  const loadedPackagesRef = useRef(loadedPackages);
  loadedPackagesRef.current = loadedPackages;
  const [loadingPackage, setLoadingPackage] = useState(false);
  const [packageError, setPackageError] = useState<{ spec: string; detail?: string } | null>(null);
  const [activeStageTheme, setActiveStageTheme] = useState<DeclarativeStageTheme | null>(null);
  const visibleStageTheme = renderOptions.backgroundStyle === 'md3' ? null : activeStageTheme;
  const stageThemeLabel = visibleStageTheme
    ? resolveLocalizedText(visibleStageTheme.label, visibleStageTheme.labels, locale)
    : undefined;
  const pendingStageTheme = useLazyRef(() => new URLSearchParams(window.location.search).get('stageTheme'));
  const [activeMotionKey, setActiveMotionKey] = useState<string | null>(null);
  const activePluginMotionRef = useRef<{
    key: string;
    keyframes: AgentKeyframe[];
    durationSec: number;
    loop: boolean;
    elapsed: number;
  } | null>(null);
  const sandboxParamOverridesRef = useRef<Map<string, Partial<Record<ParamId, number>>>>(new Map());
  const [pendingConsentPlugin, setPendingConsentPlugin] = useState<LoadedSandboxPlugin | null>(null);
  const [activeSandboxPlugins, setActiveSandboxPlugins] = useState<ActiveSandboxPluginInstance[]>([]);
  /** The rig exactly as authored; `manifest` is this plus the user's worn accessories. */
  const baseManifestRef = useRef<RigManifest | null>(null);
  const manifestRef = useRef(manifest);
  manifestRef.current = manifest;
  const messagesRef = useRef(t);
  messagesRef.current = t;
  const localeRef = useRef(locale);
  localeRef.current = locale;
  const accessoryCopyRef = useRef(ACCESSORY_COPY[locale]);
  accessoryCopyRef.current = ACCESSORY_COPY[locale];
  const activePackageLoadsRef = useRef(0);
  const initialPackageAutoLoadRef = useLazyRef(() =>
    createInitialPackageAutoLoadController(resolveInitialPackageSpecs(initialQueryRef.current))
  );
  const wornBlobUrlsRef = useRef<Set<string>>(new Set());
  const guestRuntimesRef = useLazyRef<GuestRuntimeRegistry>(() => new Map());
  const mainHeldParamsRef = useLazyRef(createDefaultParams);
  const mainScratchParamsRef = useLazyRef(createDefaultParams);
  const mainViewRef = useLazyRef<RenderOptions>(() => ({
    showMeshWireframe: false,
    showPivots: false,
    showBounds: false,
    head9AxisEnabled: true,
    backgroundStyle: 'studio',
    zoom: 1,
    panX: 0,
    panY: 0,
  }));
  const stageViewRef = useLazyRef<RenderOptions>(() => ({
    showMeshWireframe: false,
    showPivots: false,
    showBounds: false,
    head9AxisEnabled: true,
    backgroundStyle: 'studio',
    zoom: 1,
    panX: 0,
    panY: 0,
  }));
  useEffect(() => {
    if (!isObsMode) storeCast(stageCast);
  }, [isObsMode, stageCast]);
  // Fit newly arranged groups, but leave custom framing and explicit link coordinates alone.
  const castGuestCount = stageCast.guests.length;
  const prevCastGuestCountRef = useRef(initialQueryRef.current.zoom !== null ? castGuestCount : 0);
  const soloViewRef = useRef<ReturnType<typeof homeView> | null>(null);
  useEffect(() => {
    const previous = prevCastGuestCountRef.current;
    prevCastGuestCountRef.current = castGuestCount;
    if (previous === castGuestCount || isObsMode) return;
    const { zoom, panX, panY } = renderOptionsRef.current;
    if (!previous) soloViewRef.current = { zoom, panX, panY };
    const rig = baseManifestRef.current;
    const atHome = isHomeView({ zoom, panX, panY }, homeView(previous, rig));
    const nextView = !castGuestCount && soloViewRef.current ? soloViewRef.current : homeView(castGuestCount, rig);
    if (atHome || (!previous && zoom > nextView.zoom)) {
      setRenderOptions((opts) => ({ ...opts, ...nextView }));
    }
    if (!castGuestCount) soloViewRef.current = null;
  }, [castGuestCount, isObsMode]);
  const [regionFeedbackOpen, setRegionFeedbackOpen] = useState(false);
  const closeRegionFeedback = useCallback(() => setRegionFeedbackOpen(false), []);
  const regionFeedbackOpenRef = useRef(false);
  const mobileFeedback = isMobile && regionFeedbackOpen && !chromeHidden;
  const mobileFeedbackView = useMemo(() => mobileFeedback
    ? { ...renderOptions, zoom: 0.96, panX: 0, panY: 0 }
    : null, [mobileFeedback, renderOptions]);
  const mobileFeedbackViewRef = useRef(mobileFeedbackView);
  mobileFeedbackViewRef.current = mobileFeedbackView;

  const openFeedback = useCallback(() => {
    setMobileSheet(null);
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
    setChromeHidden(false);
    setRegionFeedbackOpen(true);
  }, []);
  const [regionFeedbackCount, setRegionFeedbackCount] = useState(0);
  const physicsRef = useLazyRef(() => new Live2DPhysicsEngine());
  const trackerRef = useLazyRef(() => new WebcamFaceTracker());
  const gyroTrackerRef = useLazyRef(() => new DeviceGyroTracker());
  const gyroStartSeqRef = useRef(0);
  const iphoneTrackerRef = useLazyRef(() => new IPhoneVtsTracker());
  const syncedControlRef = useRef<SharedStudioControl | null>(null);
  const lastAppliedCalibrateSeqRef = useRef<number>(0);
  const cameraStartRef = useRef<Promise<void> | null>(null);
  const audioRef = useLazyRef(() => new AudioLipSyncAnalyzer());
  const petSocketRef = useRef<PetBridgeSocket | null>(null);
  const obsSocketRef = useRef<ObsBridgeSocket | null>(null);
  const obsCountRef = useRef<number>(0);
  const obsIsPrimaryRef = useRef<boolean>(true);
  const obsStudioConnectedRef = useRef<boolean>(false);
  const obsRemoteFrameRef = useRef<ObsLiveFrame | null>(null);
  const obsLastFrameAtRef = useRef<number>(0);
  const obsSyncedPartStatesRef = useRef<ObsPartStateMap | null>(null);
  const obsLastAppliedKeysRef = useRef<{
    partStates: string | null;
    physics: string | null;
    tracking: string | null;
    cast: string | null;
    accessories: string | null;
  }>({
    partStates: null,
    physics: null,
    tracking: null,
    cast: null,
    accessories: null,
  });
  const obsLoadedRemoteSpecsRef = useRef<Set<string>>(new Set());
  const obsPackageLoadPromisesRef = useRef<Map<string, Promise<boolean>>>(new Map());
  const obsWasMirroringRef = useRef<boolean>(false);
  const obsActivePresetParamsRef = useRef<Partial<ParamValues> | null>(null);
  const obsDecodedFinalRef = useLazyRef(createDefaultParams);
  const obsDecodedControlRef = useLazyRef(createDefaultParams);
  const obsEncodeFinalBufRef = useRef<number[]>([]);
  const obsEncodeControlBufRef = useRef<number[]>([]);
  const obsLastSentFinalRef = useRef<number[] | null>(null);
  const obsLastSentControlRef = useRef<number[] | null>(null);
  const obsLastSentAtRef = useRef<number>(0);
  const obsStateSyncSeqRef = useRef<number>(0);
  const obsStateApplySeqRef = useRef<number>(0);
  const obsSyncBackgroundTickerRef = useRef<(() => void) | null>(null);
  const obsViewThrottleTimerRef = useRef<number | null>(null);
  const obsLastViewPushAtRef = useRef<number>(0);
  const obsLockViewRef = useRef<boolean>(false);
  const obsLockedViewRef = useRef<{ zoom: number; panX: number; panY: number } | null>(null);
  const agentDriverRef = useRef<AgentDriverEngine | null>(null);

  const manualParamsRef = useLazyRef(createDefaultParams);
  const workingParamsRef = useLazyRef(createDefaultParams);
  const targetExprRef = useRef<Partial<ParamValues> | null>(null);
  const liveParamsRef = useLazyRef(createDefaultParams);
  const cursorTargetRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  useEffect(() => {
    regionFeedbackOpenRef.current = regionFeedbackOpen;
    // Face front while annotating, so the box lines up with the parts' rest positions.
    if (regionFeedbackOpen) cursorTargetRef.current = { x: 0, y: 0 };
  }, [regionFeedbackOpen]);
  const cursorSmoothRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });
  const isDraggingRef = useRef(false);
  const dragStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const touchGestureRef = useRef<{
    mode: 'none' | 'single' | 'pinch';
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    startDist: number;
    startZoom: number;
    lastTapTime: number;
  }>({
    mode: 'none',
    startX: 0,
    startY: 0,
    startPanX: 0,
    startPanY: 0,
    startDist: 1,
    startZoom: 1,
    lastTapTime: 0,
  });

  const sheetAutoOffsetRef = useRef({ panY: 0, zoomAdd: 0 });
  const mockTrackingRef = useRef<{
    enabled: boolean;
    params: Partial<ParamValues>;
    telemetry: TrackingTelemetry;
    landmarks: Array<{ x: number; y: number; z: number }>;
  } | null>(null);

  const undoStackRef = useRef<HistorySnapshot[]>([]);
  const redoStackRef = useRef<HistorySnapshot[]>([]);
  const toastTimerRef = useRef<number | undefined>(undefined);
  const toastIdRef = useRef(0);

  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;
  const mobileSheetRef = useRef(mobileSheet);
  mobileSheetRef.current = mobileSheet;
  const trackingModeRef = useRef(trackingMode);
  trackingModeRef.current = trackingMode;
  const targetCharacterIdRef = useRef(targetCharacterId);
  targetCharacterIdRef.current = targetCharacterId;
  const trackingSourceRef = useRef(trackingSource);
  trackingSourceRef.current = trackingSource;
  const telemetryActiveRef = useRef(telemetry.active);
  telemetryActiveRef.current = telemetry.active;
  const iphoneStatusRef = useRef(iphoneStatus);
  iphoneStatusRef.current = iphoneStatus;
  const physicsConfigRef = useRef(physicsConfig);
  physicsConfigRef.current = physicsConfig;
  const trackingConfigRef = useRef(trackingConfig);
  trackingConfigRef.current = trackingConfig;
  const renderOptionsRef = useRef(renderOptions);
  renderOptionsRef.current = renderOptions;
  const audioActiveRef = useRef(audioActive);
  audioActiveRef.current = audioActive;
  const petStatusRef = useRef(petStatus);
  petStatusRef.current = petStatus;
  const petOpenRef = useRef(petStatus.open);
  petOpenRef.current = petStatus.open;
  const suppressNextCharSyncRef = useRef(false);
  const prevPetOpenForSyncRef = useRef(false);
  const partStatesRef = useRef(partStates);
  partStatesRef.current = partStates;
  const activeExpressionRef = useRef(activeExpressionId);
  activeExpressionRef.current = activeExpressionId;
  const activeVowelRef = useRef(activeVowelId);
  activeVowelRef.current = activeVowelId;

  const selection = resolveCharacterSelection(targetCharacterId, shownCharacterId, loadError !== null);
  const { isInitialLoading, isSwitchingCharacter } = selection;
  const requestedPack = useMemo(
    () => findCharacterPack(targetCharacterId) ?? getCharacterPack(DEFAULT_CHARACTER_ID),
    [targetCharacterId]
  );
  const activePack = findCharacterPack(selection.activeId) ?? requestedPack;
  const activeCopy = useMemo(() => resolvePackCopy(activePack, locale), [activePack, locale]);
  const capabilities = manifest?.capabilities ?? EMPTY_CAPABILITIES;
  const outfitAccessoryIds = useMemo(
    () => (manifest ? resolveOutfitAccessoryIds(manifest, activePack.props.map((p) => p.id)) : []),
    [activePack.props, manifest]
  );
  const effectiveTrackingSource = resolveEffectiveTrackingSource({
    trackingSource,
    isMobile,
    isObsMode,
  });
  const webcamActive = resolveWebcamUiActive({
    petOpen: petStatus.open,
    petWebcamActive: petStatus.webcamActive,
    webcamRunning,
    mockTrackingActive,
  });

  const showToast = useCallback((message: string, opts?: { canUndo?: boolean }) => {
    window.clearTimeout(toastTimerRef.current);
    const id = ++toastIdRef.current;
    setToast({ id, message, canUndo: opts?.canUndo });
    toastTimerRef.current = window.setTimeout(() => {
      setToast((cur) => (cur?.id === id ? null : cur));
    }, opts?.canUndo || message.length > 30 ? 4800 : 2600);
  }, []);

  const {
    bgmRef, musicFileRef, musicChoice, customMusicUrl, handleChangeMusic, handlePickMusic, handleMusicFile,
  } = useStudioMusic(isObsMode, showToast);

  const pushSharedControl = useCallback(
    (patch: Partial<SharedStudioControl>) => {
      if (isObsMode) return;
      void iphoneTrackerRef.current.pushControl(patch);
    },
    [iphoneTrackerRef, isObsMode]
  );

  const applyTrackingConfigPatch = useCallback(
    (patch: Partial<FaceTrackingConfig>) => {
      const next = mergeTrackingConfig(trackingConfigRef.current, patch);
      trackingConfigRef.current = next;
      setTrackingConfig(next);
      pushSharedControl({ trackingConfig: next });
    },
    [pushSharedControl]
  );

  const restorePrivacyMode = useCallback(() => {
    setPrivacyConfirmOpen(false);
    const cur = trackingConfigRef.current;
    const next = restorePrivacyModeConfig(cur);
    if (next === cur) return;
    trackingConfigRef.current = next;
    setTrackingConfig(next);
    pushSharedControl({ trackingConfig: next });
  }, [pushSharedControl]);

  // Capture one undo step per drag or held arrow key, independent of event rate.
  const rangeEditRef = useRef<string | null>(null);
  useEffect(() => {
    const begin = (event: PointerEvent | KeyboardEvent) => {
      if (event instanceof KeyboardEvent && event.repeat) return;
      rangeEditRef.current = event.target instanceof HTMLInputElement && event.target.type === 'range' ? '' : null;
    };
    const end = () => { rangeEditRef.current = null; };
    window.addEventListener('pointerdown', begin, true);
    window.addEventListener('keydown', begin, true);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    window.addEventListener('keyup', end);
    window.addEventListener('blur', end);
    return () => {
      window.removeEventListener('pointerdown', begin, true);
      window.removeEventListener('keydown', begin, true);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      window.removeEventListener('keyup', end);
      window.removeEventListener('blur', end);
    };
  }, []);

  const syncHistoryMeta = useCallback(() => {
    setHistoryMeta({
      canUndo: undoStackRef.current.length > 0,
      canRedo: redoStackRef.current.length > 0,
    });
  }, []);

  const captureHistorySnapshot = useCallback((label: string): HistorySnapshot => {
    return {
      label,
      // Save the chosen pose, even while its easing animation is in progress.
      params: { ...manualParamsRef.current, ...targetExprRef.current },
      activeExpressionId: activeExpressionRef.current,
      activeVowelId: activeVowelRef.current,
      partStates: clonePartStates(partStatesRef.current),
      physicsConfig: { ...physicsConfigRef.current },
    };
  }, [manualParamsRef]);

  const pushHistory = useCallback(
    (label: string, rangeKey?: string) => {
      if (rangeKey && rangeEditRef.current !== null) {
        if (rangeEditRef.current === rangeKey) return;
        rangeEditRef.current = rangeKey;
      } else {
        rangeEditRef.current = null;
      }
      undoStackRef.current.push(captureHistorySnapshot(label));
      if (undoStackRef.current.length > MAX_HISTORY) {
        undoStackRef.current.shift();
      }
      redoStackRef.current = [];
      syncHistoryMeta();
    },
    [captureHistorySnapshot, syncHistoryMeta]
  );

  const applyHistorySnapshot = useCallback((snap: HistorySnapshot) => {
    targetExprRef.current = null;
    manualParamsRef.current = { ...snap.params };
    setUiParams({ ...snap.params });
    setActiveExpressionId(snap.activeExpressionId);
    setActiveVowelId(snap.activeVowelId);
    setPartStates(clonePartStates(snap.partStates));
    setPhysicsConfig({ ...snap.physicsConfig });
    rangeEditRef.current = null;
    physicsRef.current.reset();
    pushSharedControl({
      expressionId: snap.activeExpressionId,
      partVisibility: Object.fromEntries(Object.entries(snap.partStates).map(([id, state]) => [id, state.visible])),
    });
  }, [manualParamsRef, physicsRef, pushSharedControl]);

  const handleUndo = useCallback(() => {
    const prev = undoStackRef.current.pop();
    if (!prev) {
      showToast(t.nothingToUndo);
      return;
    }
    redoStackRef.current.push(captureHistorySnapshot(prev.label));
    applyHistorySnapshot(prev);
    syncHistoryMeta();
    showToast(`${t.toastUndone}: ${prev.label}`);
  }, [applyHistorySnapshot, captureHistorySnapshot, showToast, syncHistoryMeta, t.nothingToUndo, t.toastUndone]);

  const handleRedo = useCallback(() => {
    const next = redoStackRef.current.pop();
    if (!next) {
      showToast(t.nothingToRedo);
      return;
    }
    undoStackRef.current.push(captureHistorySnapshot(next.label));
    applyHistorySnapshot(next);
    syncHistoryMeta();
    showToast(`${t.toastRedone}: ${next.label}`);
  }, [applyHistorySnapshot, captureHistorySnapshot, showToast, syncHistoryMeta, t.nothingToRedo, t.toastRedone]);

  const buildPetSyncState = useCallback(
    (overrides?: Partial<PetSyncState>): PetSyncState => ({
      characterId: activePack.id,
      characters: CHARACTER_PACKS.map((c) => ({
        id: c.id,
        name: resolvePackCopy(c, locale).name,
        rigUrl: c.rigUrl,
      })),
      trackingMode,
      activeExpressionId,
      trackingConfig,
      physicsConfig,
      partStates,
      manualParams: { ...manualParamsRef.current },
      head9AxisEnabled: renderOptions.head9AxisEnabled ?? true,
      ...overrides,
    }),
    [
      activeExpressionId,
      locale,
      manualParamsRef,
      partStates,
      physicsConfig,
      activePack.id,
      renderOptions.head9AxisEnabled,
      trackingConfig,
      trackingMode,
    ]
  );

  useEffect(() => {
    if (isObsMode) return;
    let cancelled = false;

    void fetchPetStatus().then((status) => {
      if (cancelled || !status.available) return;
      setPetStatus(status);
      if (status.open) {
        const matched = findCharacterPack(status.characterId);
        if (matched && matched.id !== targetCharacterIdRef.current) {
          suppressNextCharSyncRef.current = true;
          setTargetCharacterId(matched.id);
        }
        if (status.webcamActive) {
          setTrackingMode('webcam');
        }
      }

      const sock = new PetBridgeSocket('studio', (msg: PetBridgeMessage) => {
        if (msg.type === 'pet:status') {
          const prev = petStatusRef.current;
          setPetStatus(msg.status);
          if (prev.open && !msg.status.open) {
            setTelemetry(IDLE_TELEMETRY);
            restorePrivacyMode();
          } else if (msg.status.open && prev.webcamActive !== msg.status.webcamActive) {
            if (msg.status.webcamActive) {
              setTrackingMode('webcam');
            } else {
              setTelemetry(IDLE_TELEMETRY);
              restorePrivacyMode();
              if (trackingModeRef.current === 'webcam') {
                setTrackingMode('cursor');
              }
            }
          }
        } else if (msg.type === 'pet:character-changed') {
          const matched = findCharacterPack(msg.characterId);
          if (matched && matched.id !== targetCharacterIdRef.current) {
            suppressNextCharSyncRef.current = true;
            setTargetCharacterId(matched.id);
          }
        } else if (msg.type === 'pet:telemetry') {
          if (petOpenRef.current) {
            setTelemetry(msg.telemetry);
          }
        }
      });
      petSocketRef.current = sock;
    }).finally(() => {
      if (!cancelled) {
        setPetBridgeChecked(true);
      }
    });

    return () => {
      cancelled = true;
      petSocketRef.current?.dispose();
      petSocketRef.current = null;
    };
  }, [isObsMode, restorePrivacyMode]);

  useEffect(() => {
    const wasOpen = prevPetOpenForSyncRef.current;
    prevPetOpenForSyncRef.current = petStatus.open;
    if (!petStatus.open || !wasOpen || !petSocketRef.current) return;
    if (suppressNextCharSyncRef.current) {
      suppressNextCharSyncRef.current = false;
      return;
    }
    petSocketRef.current.send({
      type: 'state:sync',
      state: buildPetSyncState(),
    });
  }, [
    activeExpressionId,
    buildPetSyncState,
    partStates,
    petStatus.open,
    physicsConfig,
    renderOptions.head9AxisEnabled,
    trackingConfig,
    trackingMode,
  ]);

  useEffect(() => {
    if (!petStatus.open) return;
    let lastTs = performance.now();
    const timer = window.setInterval(() => {
      const now = performance.now();
      const dt = Math.min((now - lastTs) / 1000, 0.08);
      lastTs = now;
      if (speechEngine.sampleMouth(petSpeechMouth, dt)) {
        petSocketRef.current?.send({
          type: 'frame:params',
          frame: {
            source: 'speech',
            mouthOnly: true,
            params: {
              ParamMouthOpenY: petSpeechMouth.open,
              ParamMouthForm: petSpeechMouth.form,
              ParamMouthFunnel: petSpeechMouth.funnel,
              ParamMouthPucker: petSpeechMouth.pucker,
              ParamMouthTongueOut: 0,
              ParamMouthPress: 0,
              ParamMouthShrug: 0,
              ParamMouthUpperUp: 0,
              ParamMouthLowerDown: 0,
            },
            ts: Date.now(),
          },
        });
      }
    }, 33);
    return () => window.clearInterval(timer);
  }, [petStatus.open]);

  // Responsive breakpoint listener (switches cleanly between desktop >=1024px & mobile <1024px)
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 1023px)');
    const orientation = window.matchMedia('(orientation: landscape)');
    const reframe = () => {
      soloViewRef.current = null;
      if (!isObsMode) setRenderOptions((prev) => ({
        ...prev, ...homeView(stageCastRef.current.guests.length, baseManifestRef.current),
      }));
    };
    const rotate = () => {
      if (mq.matches) reframe();
    };
    const onChange = (e: MediaQueryListEvent) => {
      isMobileRef.current = e.matches;
      setIsMobile(e.matches);
      if (
        e.matches &&
        !isObsMode &&
        !petOpenRef.current &&
        !trackerRef.current.isRunning() &&
        !mockTrackingRef.current?.enabled
      ) {
        setTelemetry((prev) => (prev.error ? prev : IDLE_TELEMETRY));
        if (trackingModeRef.current === 'webcam') {
          trackingModeRef.current = 'cursor';
          setTrackingMode('cursor');
        }
      }
      if (!e.matches) setMobileSheet(null);
      reframe();
    };
    mq.addEventListener('change', onChange);
    orientation.addEventListener('change', rotate);
    return () => {
      mq.removeEventListener('change', onChange);
      orientation.removeEventListener('change', rotate);
    };
  }, [isObsMode, trackerRef]);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    document.documentElement.style.colorScheme = theme;
    const color = theme === 'dark' ? '#0e131f' : '#f4f6fb';
    document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
      meta.setAttribute('content', color);
    });
    if (pipWindow && !pipWindow.closed) {
      syncMiniStageTheme(pipWindow, theme, document.documentElement.lang);
    }
  }, [theme, pipWindow]);

  // Keep browser document.title (and open Mini Stage title/lang) synced with active character pack & locale
  useEffect(() => {
    document.title = activeCopy.studioTitle;
    if (pipWindow && !pipWindow.closed) {
      pipWindow.document.title = `${activeCopy.studioTitle} · ${t.miniStageMode}`;
      syncMiniStageTheme(pipWindow, theme, document.documentElement.lang);
    }
  }, [activeCopy.studioTitle, pipWindow, t.miniStageMode, theme]);

  // Ensure open Mini Stage is cleanly closed if main tab reloads or unmounts
  useEffect(() => {
    const onBeforeUnload = () => {
      closeMiniStageWindow(pipWindowRef.current);
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload);
      closeMiniStageWindow(pipWindowRef.current);
    };
  }, []);

  // Pure native Alpha transparent background when opened inside OBS Browser Source (?obs=1)
  useEffect(() => {
    if (!isObsMode) return;
    document.documentElement.style.background = 'transparent';
    document.body.style.background = 'transparent';
    const root = document.getElementById('root');
    if (root) root.style.background = 'transparent';
  }, [isObsMode]);

  // Initialize persistent WebGL2 renderer once (with context-loss recovery)
  useEffect(() => {
    if (canvasRef.current && !rendererRef.current) {
      try {
        rendererRef.current = new Live2DWebGLRenderer(canvasRef.current, {
          onContextRestored: () => {
            setContextRestoreTick((n) => n + 1);
          },
        });
      } catch (err) {
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    }
    return () => {
      window.clearTimeout(toastTimerRef.current);
      rendererRef.current?.dispose();
      rendererRef.current = null;
      cameraStartRef.current = null;
      trackerRef.current.stop();
      gyroTrackerRef.current.stop();
      ++audioStartId.current;
      audioRef.current.stop();
      speechEngine.stop();
    };
  }, [audioRef, gyroTrackerRef, trackerRef]);

  // Load or hot-swap active Live2D character rig
  useEffect(() => {
    // Cancelling a pending or failed swap keeps the loaded rig, edits and history intact.
    const resume = resumeLoadedRig.current;
    resumeLoadedRig.current = null;
    if (resume === targetCharacterId && baseManifestRef.current?.packId === resume) return;
    const foundPack = findCharacterPack(targetCharacterId);
    if (!foundPack) {
      if (targetCharacterId !== DEFAULT_CHARACTER_ID) {
        setTargetCharacterId(DEFAULT_CHARACTER_ID);
      }
      return;
    }
    const pack = foundPack;

    const controller = new AbortController();
    async function loadCharacter() {
      // Preserve a WebGL initialization error; a successful manifest fetch cannot fix it.
      if (!rendererRef.current) return;
      setLoadError(null);
      try {
        let resolvedWearable: WornAccessory[] | null = null;
        const getWearableAccessories = async (): Promise<WornAccessory[]> => {
          if (resolvedWearable) return resolvedWearable;
          // A deleted / hidden community accessory must never take the whole character down with it.
          const wantedAccessories = wornAccessoriesRef.current;
          const { wearable, expiredKeys } = await inspectLoadableAccessories(wantedAccessories, {
            signal: controller.signal,
          });
          if (controller.signal.aborted || !rendererRef.current) return wearable;
          if (expiredKeys.length > 0) {
            const dropped = new Set(expiredKeys);
            setWornAccessories((prev) => prev.filter((w) => !dropped.has(w.key)));
            showToast(accessoryCopyRef.current.expired);
          }
          resolvedWearable = wearable;
          return wearable;
        };

        const loaded = await loadCharacterRigWithFallback({
          pack,
          signal: controller.signal,
          shouldAbort: () => !rendererRef.current,
          prepareManifest: async (candidate) => augmentRigManifest(candidate, await getWearableAccessories()),
          loadIntoRenderer: async (candidateManifest) => {
            const renderer = rendererRef.current;
            if (!renderer) return;
            await renderer.loadRig(candidateManifest, pack.render, controller.signal);
          },
        });
        if (!loaded || controller.signal.aborted || !rendererRef.current) return;

        const { baseData, manifest: data } = loaded;
        const wearable = resolvedWearable ?? [];
        const initialParts: Record<string, { visible: boolean; opacity: number }> = {};
        for (const p of data.parts) {
          initialParts[p.id] = { visible: p.visible, opacity: p.opacity };
        }
        if (isObsMode && syncedControlRef.current?.partVisibility) {
          for (const [partId, visible] of Object.entries(syncedControlRef.current.partVisibility)) {
            if (initialParts[partId]) {
              initialParts[partId] = { ...initialParts[partId], visible };
            }
          }
        }
        if (isObsMode && obsSyncedPartStatesRef.current) {
          for (const [partId, state] of Object.entries(obsSyncedPartStatesRef.current)) {
            if (initialParts[partId] && state) {
              initialParts[partId] = {
                visible: typeof state.visible === 'boolean' ? state.visible : initialParts[partId].visible,
                opacity: typeof state.opacity === 'number' && Number.isFinite(state.opacity)
                  ? state.opacity
                  : initialParts[partId].opacity,
              };
            }
          }
        }

        if (rendererRef.current) {
          rendererRef.current.updatePartState(initialParts);
          applyAccessoryGeometry(rendererRef.current, baseData, wearable);
        }

        if (!controller.signal.aborted) {
          // The canvas size is only known after loading. Refit an untouched stage
          // without overwriting a shared view, an OBS view or the user's own pose framing.
          const previous = baseManifestRef.current;
          const query = initialQueryRef.current;
          const linkedView = !previous && (query.zoom != null || query.panX != null || query.panY != null);
          if (!isObsMode && !linkedView) {
            const guests = stageCastRef.current.guests.length;
            const before = homeView(guests, previous);
            const after = homeView(guests, baseData);
            if (before.zoom !== after.zoom) {
              setRenderOptions((view) => isHomeView(view, before) ? { ...view, ...after } : view);
            }
            if (soloViewRef.current && isHomeView(soloViewRef.current, homeView(0, previous))) {
              soloViewRef.current = homeView(0, baseData);
            }
          }
          baseManifestRef.current = baseData;
          setManifest(data);
          setPartStates(initialParts);
          physicsRef.current.reset();
          rangeEditRef.current = null;
          undoStackRef.current = [];
          redoStackRef.current = [];
          syncHistoryMeta();
          setShownCharacterId(pack.id);
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          setLoadError(err instanceof Error ? err.message : String(err));
        }
      }
    }
    void loadCharacter();
    return () => controller.abort();
  }, [contextRestoreTick, isObsMode, physicsRef, showToast, syncHistoryMeta, targetCharacterId]);

  useEffect(() => {
    if (pendingSwitch.current !== shownCharacterId || !shownCharacterId || shownCharacterId !== targetCharacterId || loadError) return;
    pendingSwitch.current = null;
    pushSharedControl({ characterId: shownCharacterId });
    showToast(`${t.characterSwitched} ${activeCopy.name}`);
  }, [activeCopy.name, loadError, pushSharedControl, showToast, shownCharacterId, t.characterSwitched, targetCharacterId]);

  // Wear / take off user accessories on the loaded rig. Only a change of pictures rebuilds parts;
  // moving or resizing is applied in place by the effect below.
  const wornStructureKey = wornAccessories.map((w) => `${accessoryPartId(w.anchor, w.key)}@${w.src}`).join(',');
  useEffect(() => {
    const base = baseManifestRef.current;
    const renderer = rendererRef.current;
    if (!base || !renderer || shownCharacterId !== base.packId || targetCharacterId !== base.packId) return;
    const controller = new AbortController();
    const wanted = wornAccessoriesRef.current;
    void (async () => {
      const { wearable, expiredKeys } = await inspectLoadableAccessories(wanted, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      if (expiredKeys.length > 0) {
        const dropped = new Set(expiredKeys);
        setWornAccessories((prev) => prev.filter((w) => !dropped.has(w.key)));
        showToast(accessoryCopyRef.current.expired);
        return;
      }
      const next = augmentRigManifest(base, wearable);
      if (manifestRef.current?.contentHash === next.contentHash) return;
      const pack = findCharacterPack(base.packId);
      if (!pack) return;
      try {
        await renderer.loadRig(next, pack.render, controller.signal);
      } catch {
        return;
      }
      if (
        controller.signal.aborted ||
        rendererRef.current !== renderer ||
        baseManifestRef.current !== base ||
        targetCharacterIdRef.current !== base.packId
      ) {
        return;
      }
      const states: Record<string, { visible: boolean; opacity: number }> = {};
      for (const p of next.parts) {
        states[p.id] = partStatesRef.current[p.id] ?? { visible: p.visible, opacity: p.opacity };
      }
      renderer.updatePartState(states);
      applyAccessoryGeometry(renderer, base, wornAccessoriesRef.current);
      setManifest(next);
      setPartStates(states);
    })();
    return () => controller.abort();
  }, [rendererRef, shownCharacterId, showToast, targetCharacterId, wornStructureKey]);

  useEffect(() => {
    const base = baseManifestRef.current;
    if (base && rendererRef.current) applyAccessoryGeometry(rendererRef.current, base, wornAccessories);

    // Local try-on drafts are blob URLs: free each one as soon as nothing wears it any more.
    const live = new Set(wornAccessories.map((w) => w.src).filter((src) => src.startsWith('blob:')));
    for (const url of wornBlobUrlsRef.current) {
      if (!live.has(url)) URL.revokeObjectURL(url);
    }
    wornBlobUrlsRef.current = live;

    if (!isObsMode) {
      try {
        window.localStorage.setItem(WORN_STORAGE_KEY, serializeWorn(wornAccessories));
      } catch {
        /* storage blocked: accessories last for this visit only */
      }
    }
  }, [isObsMode, rendererRef, wornAccessories]);

  const loadGitHubPackageRepo = useCallback(
    async (
      rawSpec: string,
      opts?: { autoWear?: boolean; autoSelectCharacter?: boolean; signal?: AbortSignal; fromPanel?: boolean }
    ) => {
      const signal = opts?.signal;
      if (signal?.aborted) return false;
      activePackageLoadsRef.current += 1;
      setLoadingPackage(true);
      setPackageError(null);
      try {
        const pkg = await fetchGitHubPackage(rawSpec, undefined, signal);
        if (signal?.aborted) return false;
        if (pkg.characters.length > 0) {
          registerRemoteCharacterPacks(pkg.characters);
          if (opts?.autoSelectCharacter) {
            const rawChar = initialQueryRef.current.rawCharParam;
            const matched =
              (rawChar && pkg.characters.find((c) => c.id === rawChar || c.id.endsWith(`:${rawChar}`))) ||
              (!rawChar ? pkg.characters[0] : null);
            if (matched) {
              setTargetCharacterId(matched.id);
            }
          }
        }
        setLoadedPackages((prev) => {
          const filtered = prev.filter((p) => p.repo.spec !== pkg.repo.spec);
          return [...filtered, pkg].slice(-PACKAGE_LIMITS.maxRepos);
        });
        setActiveAccessoryRepo(pkg.repo.spec);
        if (pendingStageTheme.current && !opts?.fromPanel) {
          const theme = pkg.plugins.flatMap((plugin) => plugin.kind === 'declarative' ? plugin.themes : [])
            .find((candidate) => candidate.key === pendingStageTheme.current);
          if (theme) {
            setActiveStageTheme(theme);
            pendingStageTheme.current = null;
          }
        }

        if (opts?.autoWear && pkg.accessories.length > 0) {
          const resolved: WornAccessory[] = [];
          for (const item of pkg.accessories.slice(0, MAX_WORN_ACCESSORIES)) {
            if (signal?.aborted) return false;
            try {
              const { src: resolvedSrc, width, height } = await probeAccessoryImageWithFallback(item.src);
              if (signal?.aborted) return false;
              resolved.push({
                key: item.key,
                libraryId: null,
                name: resolveRepoAccessoryName(item, localeRef.current),
                anchor: item.anchor,
                placement: item.placement,
                src: resolvedSrc,
                width: Math.min(width, ACCESSORY_LIMITS.maxDimension),
                height: Math.min(height, ACCESSORY_LIMITS.maxDimension),
              });
            } catch {
              // Skip unreachable individual PNG
            }
          }
          if (signal?.aborted) return false;
          if (resolved.length > 0) {
            setWornAccessories((prev) => {
              let next = prev;
              for (const acc of resolved) {
                next = wearAccessory(next, acc) ?? next;
              }
              return next;
            });
          }
        }
        if (signal?.aborted) return false;
        showToast(`${pkg.name} (${pkg.repo.spec})`);
        return true;
      } catch (err) {
        if (signal?.aborted) return false;
        const valid = !!parseGitHubRepoSpec(rawSpec);
        if (opts?.fromPanel) {
          setPackageError({ spec: rawSpec, detail: valid ? String(err) : undefined });
        } else {
          showToast(valid ? messagesRef.current.repoFailed : messagesRef.current.repoInvalid);
        }
        return false;
      } finally {
        activePackageLoadsRef.current = Math.max(0, activePackageLoadsRef.current - 1);
        if (activePackageLoadsRef.current === 0) {
          setLoadingPackage(false);
        }
      }
    },
    [initialQueryRef, pendingStageTheme, showToast]
  );
  const loadGitHubPackageRepoRef = useRef(loadGitHubPackageRepo);
  loadGitHubPackageRepoRef.current = loadGitHubPackageRepo;

  const handleUnloadPackageRepo = useCallback(
    (repoSpec: string) => {
      const pkg = loadedPackagesRef.current.find((item) => item.repo.spec === repoSpec);
      if (pkg?.accessories.length) {
        const keys = new Set(pkg.accessories.map((item) => item.key));
        setWornAccessories((prev) => prev.filter((item) => !keys.has(item.key)));
      }
      setStageCast((prev) => removeGuestsFromRepo(prev, repoSpec));
      setLoadedPackages((prev) => prev.filter((p) => p.repo.spec !== repoSpec));
      setActiveAccessoryRepo((prev) => resolveAccessoryRepoAfterUnload(prev, repoSpec));
      clearStoredAccessoryRepoOnUnload(
        () => window.localStorage,
        ACCESSORY_REPO_STORAGE_KEY,
        repoSpec,
        (raw) => parseGitHubRepoSpec(raw)?.spec ?? null
      );
      clearRepoPluginStorage(() => window.localStorage, repoSpec);
      setActiveSandboxPlugins((prev) => {
        const kept: ActiveSandboxPluginInstance[] = [];
        for (const inst of prev) {
          if (inst.plugin.repoSpec === repoSpec) {
            sandboxParamOverridesRef.current.delete(inst.plugin.key);
          } else {
            kept.push(inst);
          }
        }
        return kept;
      });
      setPendingConsentPlugin((prev) => (prev?.repoSpec === repoSpec ? null : prev));
      setActiveStageTheme((prev) => (prev?.repoSpec === repoSpec ? null : prev));
      if (activePluginMotionRef.current?.key.startsWith(`${repoSpec}:`)) {
        activePluginMotionRef.current = null;
        setActiveMotionKey(null);
      }
      setTargetCharacterId((prev) =>
        isRemoteCharacterFromRepo(prev, repoSpec) ? DEFAULT_CHARACTER_ID : prev
      );
      unregisterRemoteCharacterPacks(repoSpec);
    },
    []
  );

  // Auto-load GitHub packages from `?pkg=owner/repo` and legacy `?accessories=owner/repo` once on mount.
  // One-shot + localeRef ensures switching UI language never re-fetches repos, switches character, or resets accessories.
  useEffect(() => {
    return initialPackageAutoLoadRef.current.start((spec, opts) =>
      loadGitHubPackageRepoRef.current(spec, opts)
    );
  }, [initialPackageAutoLoadRef]);

  // The OBS / stream window mirrors what the studio tab is wearing (localStorage fallback when WS mirror is offline).
  useEffect(() => {
    if (!isObsMode) return;
    const onStorage = (e: StorageEvent) => {
      if (obsStudioConnectedRef.current) return;
      if (e.key === WORN_STORAGE_KEY) setWornAccessories(parseWorn(e.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => window.removeEventListener('storage', onStorage);
  }, [isObsMode]);

  useEffect(() => {
    rendererRef.current?.updatePartState(partStates);
  }, [partStates]);

  // Mouse pointer look-at on desktop (touch devices drive cursorTarget directly from canvas touch handlers)
  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      // While a feedback box is being drawn the model must hold still under it.
      if (regionFeedbackOpenRef.current) return;
      const nx = (e.clientX / window.innerWidth) * 2 - 1;
      const ny = -((e.clientY / window.innerHeight) * 2 - 1);
      cursorTargetRef.current = {
        x: Math.max(-1, Math.min(1, nx)),
        y: Math.max(-1, Math.min(1, ny)),
      };
    };
    window.addEventListener('pointermove', onPointerMove);
    return () => window.removeEventListener('pointermove', onPointerMove);
  }, []);

  // Optional showcase demo bridge (inert unless explicitly invoked)
  useEffect(() => {
    const win = window as unknown as Record<string, unknown>;
    win.__studioDemo = {
      setMockTracking: (
        payload: {
          enabled: boolean;
          params?: Partial<ParamValues>;
          telemetry?: TrackingTelemetry;
          landmarks?: Array<{ x: number; y: number; z: number }>;
        } | null
      ) => {
        if (!payload || !payload.enabled) {
          mockTrackingRef.current = null;
          setMockTrackingActive(false);
          setTelemetry((prev) => ({ ...prev, active: false, faceDetected: false, fps: 0 }));
          return;
        }
        mockTrackingRef.current = {
          enabled: true,
          params: payload.params ?? {},
          telemetry: payload.telemetry ?? {
            active: true,
            fps: 30,
            faceDetected: true,
            confidence: 0.98,
            headYaw: 0,
            headPitch: 0,
            headRoll: 0,
            jawOpen: 0,
            eyeBlinkL: 0,
            eyeBlinkR: 0,
          },
          landmarks: payload.landmarks ?? [],
        };
        setMockTrackingActive(true);
        trackingModeRef.current = 'webcam';
        setTrackingMode('webcam');
        const nextMockCfg = mergeTrackingConfig(trackingConfigRef.current, {
          privacyMode: true,
          showLandmarks: true,
        });
        trackingConfigRef.current = nextMockCfg;
        setTrackingConfig(nextMockCfg);
      },
      setRenderView: (zoom: number, panX = 0, panY = -0.06) => {
        setRenderOptions((p) => ({ ...p, zoom, panX, panY }));
      },
      setCursorTarget: (x: number, y: number) => {
        cursorTargetRef.current = { x, y };
      },
    };
    return () => {
      delete win.__studioDemo;
    };
  }, []);

  const drawLandmarksOverlay = useCallback(
    (landmarks: Array<{ x: number; y: number; z: number }>, privacyMode: boolean) => {
      const cv = overlayCanvasRef.current;
      if (!cv) return;
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      ctx.clearRect(0, 0, cv.width, cv.height);
      if (!landmarks.length) return;

      const drawContour = (indices: number[], color: string, lineWidth: number, closed = false) => {
        ctx.beginPath();
        let started = false;
        for (const idx of indices) {
          const lm = landmarks[idx];
          if (!lm) continue;
          const x = lm.x * cv.width;
          const y = lm.y * cv.height;
          if (!started) {
            ctx.moveTo(x, y);
            started = true;
          } else {
            ctx.lineTo(x, y);
          }
        }
        if (closed) ctx.closePath();
        ctx.strokeStyle = color;
        ctx.lineWidth = lineWidth;
        ctx.stroke();
      };

      if (privacyMode) {
        const faceOval = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
        const leftEye = [33, 246, 161, 160, 159, 158, 157, 173, 133, 155, 154, 153, 145, 144, 163, 7];
        const rightEye = [362, 398, 384, 385, 386, 387, 388, 466, 263, 249, 390, 373, 374, 380, 381, 382];
        const leftBrow = [70, 63, 105, 66, 107];
        const rightBrow = [300, 293, 334, 296, 336];
        const outerLip = [61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291, 375, 321, 405, 314, 17, 84, 181, 91, 146];
        const noseBridge = [168, 6, 197, 195, 5, 4, 1];

        drawContour(faceOval, 'rgba(95, 211, 243, 0.45)', 1.2, true);
        drawContour(leftBrow, 'rgba(118, 204, 248, 0.85)', 1.5, false);
        drawContour(rightBrow, 'rgba(118, 204, 248, 0.85)', 1.5, false);
        drawContour(leftEye, 'rgba(110, 242, 76, 0.92)', 1.4, true);
        drawContour(rightEye, 'rgba(110, 242, 76, 0.92)', 1.4, true);
        drawContour(outerLip, 'rgba(95, 211, 243, 0.9)', 1.4, true);
        drawContour(noseBridge, 'rgba(95, 211, 243, 0.55)', 1.1, false);
      }

      ctx.fillStyle = privacyMode ? 'rgba(95, 211, 243, 0.5)' : 'rgba(95, 211, 243, 0.78)';
      const step = privacyMode ? 4 : 3;
      for (let i = 0; i < landmarks.length; i += step) {
        const lm = landmarks[i];
        ctx.beginPath();
        ctx.arc(lm.x * cv.width, lm.y * cv.height, privacyMode ? 1.1 : 1.2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#6EF24C';
      const keyIndices = [33, 133, 159, 145, 362, 263, 386, 374, 13, 14, 61, 291, 1, 468, 473];
      for (const idx of keyIndices) {
        const lm = landmarks[idx];
        if (!lm) continue;
        ctx.beginPath();
        ctx.arc(lm.x * cv.width, lm.y * cv.height, privacyMode ? 2.4 : 2.1, 0, Math.PI * 2);
        ctx.fill();
      }
    },
    []
  );

  // Main 60-120 FPS animation loop (zero per-frame React FPS state re-renders, zero working-object alloc)
  useEffect(() => {
    const activeWin = pipWindow && !pipWindow.closed ? pipWindow : window;
    let rafId = 0;
    let lastTime = activeWin.performance.now();
    let uiSyncAccum = 0;
    let lastDetectedState = false;
    let hadLiveTelemetry = false;

    const stepFrame = (now: number, isBackgroundTick = false) => {
      const dt = Math.max(0, Math.min((now - lastTime) / 1000, 0.05));
      lastTime = Math.max(lastTime, now);

      if (isObsMode) {
        const obsNow = performance.now();
        const obsTier = resolveObsDriverTier({
          studioConnected: obsStudioConnectedRef.current,
          lastStudioFrameAgeMs:
            obsLastFrameAtRef.current > 0 ? obsNow - obsLastFrameAtRef.current : Infinity,
          iphoneReceiving: iphoneTrackerRef.current.isReceiving(),
          explicitWebcam: initialQueryRef.current.explicitWebcam,
          explicitDemo: initialQueryRef.current.explicitDemo,
        });
        if (obsTier === 'studio-mirror' && obsRemoteFrameRef.current) {
          obsWasMirroringRef.current = true;
          const remoteFrame = obsRemoteFrameRef.current;
          const mirroredFinal = decodeParamValues(remoteFrame.params, obsDecodedFinalRef.current);
          liveParamsRef.current = mirroredFinal;

          const baseOpts = renderOptionsRef.current;
          const cast = stageCastRef.current;
          if (cast.guests.length > 0) {
            rendererRef.current?.render(
              mirroredFinal,
              applyActorView(baseOpts, cast.main, mainViewRef.current)
            );
            const guestControl = remoteFrame.control
              ? decodeParamValues(remoteFrame.control, obsDecodedControlRef.current)
              : mirroredFinal;
            const stageView = stageViewRef.current;
            stageView.head9AxisEnabled = baseOpts.head9AxisEnabled;
            stageView.zoom = baseOpts.zoom;
            stageView.panX = baseOpts.panX;
            stageView.panY = baseOpts.panY;
            const guestBlink = remoteFrame.allowAutoBlink ?? true;
            const guestLookAtCursor = remoteFrame.lookAtCursor ?? false;
            for (let i = 0; i < cast.guests.length; i++) {
              const guest = cast.guests[i];
              guestRuntimesRef.current.get(guest.key)?.step(
                dt,
                guestControl,
                guest,
                stageView,
                physicsConfigRef.current,
                guestBlink,
                undefined,
                guestLookAtCursor
              );
            }
          } else {
            rendererRef.current?.render(mirroredFinal, baseOpts);
          }
          return;
        }
        if (obsWasMirroringRef.current) {
          obsWasMirroringRef.current = false;
          // Smoothly blend from the last mirrored pose into the active expression idle pose
          // instead of snapping abruptly to neutral defaults when Studio disconnects.
          Object.assign(manualParamsRef.current, obsDecodedFinalRef.current);
          targetExprRef.current = {
            ...createDefaultParams(),
            ...(obsActivePresetParamsRef.current ?? {}),
          };
        }
      }

      if (targetExprRef.current) {
        const alpha = 1 - Math.exp(-11 * dt);
        let maxDiff = 0;
        for (const [k, targetVal] of Object.entries(targetExprRef.current)) {
          const id = k as ParamId;
          const cur = manualParamsRef.current[id];
          const next = lerp(cur, targetVal as number, alpha);
          manualParamsRef.current[id] = next;
          maxDiff = Math.max(maxDiff, Math.abs(next - (targetVal as number)));
        }
        if (maxDiff < 0.004) {
          for (const [k, targetVal] of Object.entries(targetExprRef.current)) {
            manualParamsRef.current[k as ParamId] = targetVal as number;
          }
          targetExprRef.current = null;
        }
      }

      const mode = trackingModeRef.current;
      const working = workingParamsRef.current;
      Object.assign(working, manualParamsRef.current);
      let allowAutoBlink = true;
      let externalForce: PhysicsExternalForce | undefined;

      if (mode === 'cursor') {
        const cAlpha = 1 - Math.exp(-8.5 * dt);
        cursorSmoothRef.current.x = lerp(cursorSmoothRef.current.x, cursorTargetRef.current.x, cAlpha);
        cursorSmoothRef.current.y = lerp(cursorSmoothRef.current.y, cursorTargetRef.current.y, cAlpha);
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
      } else if (mode === 'gyro' && gyroTrackerRef.current.isRunning()) {
        const gyroSample = gyroTrackerRef.current.step(
          dt,
          trackingConfigRef.current.headSensitivity
        );
        Object.assign(working, gyroSample.params);
        externalForce = gyroSample.externalForce;
      } else if (mode === 'demo') {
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
        working.ParamMouthFunnel = Math.max(working.ParamMouthFunnel, Math.max(0, Math.cos(tSec * 2.1)) * 0.4 * talkGate);
        working.ParamMouthForm = lerp(working.ParamMouthForm, 0.35 + Math.sin(tSec * 1.7) * 0.5, talkGate * 0.6);
      }

      let latestTelemetry: TrackingTelemetry | null = null;
      const effectiveSource = resolveEffectiveTrackingSource({
        trackingSource: trackingSourceRef.current,
        isMobile: isMobileRef.current,
        isObsMode,
      });
      const useIphoneNow =
        iphoneTrackerRef.current.isReceiving() &&
        (isObsMode || (mode === 'webcam' && effectiveSource === 'iphone'));
      const iphoneWaiting =
        !isObsMode &&
        mode === 'webcam' &&
        effectiveSource === 'iphone' &&
        iphoneStatusRef.current.connected;

      if (mode === 'webcam' && mockTrackingRef.current?.enabled) {
        const mock = mockTrackingRef.current;
        latestTelemetry = mock.telemetry;
        allowAutoBlink = false;
        Object.assign(working, mock.params);
        drawLandmarksOverlay(mock.landmarks, trackingConfigRef.current.privacyMode);
      } else if (useIphoneNow || iphoneWaiting) {
        const { params: tracked, telemetry: tel } = iphoneTrackerRef.current.step(
          trackingConfigRef.current
        );
        latestTelemetry = tel;
        if (tracked && tel.faceDetected) {
          allowAutoBlink = false;
          const baseCheek = working.ParamCheek;
          Object.assign(working, tracked);
          working.ParamCheek = Math.max(baseCheek, tracked.ParamCheek ?? 0);
        }
      } else if (mode === 'webcam' && trackerRef.current.isRunning()) {
        const { params: tracked, telemetry: tel } = trackerRef.current.step(
          trackingConfigRef.current,
          miniStageOpenRef.current ? { petEyeCompensation: true } : undefined
        );
        latestTelemetry = tel;
        if (tracked && tel.faceDetected) {
          allowAutoBlink = false;
          Object.assign(working, tracked);
        }
        drawLandmarksOverlay(
          trackerRef.current.getLandmarks(),
          trackingConfigRef.current.privacyMode
        );
      }

      if (audioActiveRef.current) {
        const lip = audioRef.current.getMouthOpen();
        if (lip > 0.03) {
          working.ParamMouthOpenY = Math.max(working.ParamMouthOpenY, lip);
        }
      }

      const isPetOpen = petOpenRef.current;

      // Speech synthesis viseme override takes priority over face/audio/manual mouth values
      if (!isPetOpen && speechEngine.sampleMouth(speechMouth, dt)) {
        working.ParamMouthOpenY = speechMouth.open;
        working.ParamMouthForm = speechMouth.form;
        working.ParamMouthFunnel = speechMouth.funnel;
        working.ParamMouthPucker = speechMouth.pucker;
        working.ParamMouthTongueOut = 0;
        working.ParamMouthPress = 0;
        working.ParamMouthShrug = 0;
        working.ParamMouthUpperUp = 0;
        working.ParamMouthLowerDown = 0;
      }

      // Autonomous AI Agent driver (keyframes, lip-sync, semantic idle motion, blend-out)
      if (!isPetOpen && agentDriverRef.current?.sample(working, dt)) {
        if (agentDriverRef.current.isControllingEyes()) {
          allowAutoBlink = false;
        }
      }

      // Active declarative / sandbox plugin motion timeline
      const pluginMotion = activePluginMotionRef.current;
      if (!isPetOpen && pluginMotion) {
        pluginMotion.elapsed += dt;
        const tSample = pluginMotion.loop
          ? pluginMotion.elapsed % Math.max(0.05, pluginMotion.durationSec)
          : pluginMotion.elapsed;
        const sampled = evaluateAgentKeyframes(pluginMotion.keyframes, tSample);
        for (const [k, v] of Object.entries(sampled)) {
          if (typeof v === 'number') working[k as ParamId] = v;
        }
        if (!pluginMotion.loop && pluginMotion.elapsed >= pluginMotion.durationSec) {
          activePluginMotionRef.current = null;
          setActiveMotionKey(null);
        }
      }

      // Active approved sandbox plugin parameter overrides (bounded & auto-cleared on stop)
      if (!isPetOpen && sandboxParamOverridesRef.current.size > 0) {
        for (const patch of sandboxParamOverridesRef.current.values()) {
          for (const [k, v] of Object.entries(patch)) {
            if (typeof v === 'number') working[k as ParamId] = v;
          }
        }
      }

      if (isPetOpen) {
        uiSyncAccum += dt;
        if (uiSyncAccum >= 0.08) {
          uiSyncAccum = 0;
          setUiParams({ ...manualParamsRef.current });
        }
        return;
      }

      // Stage cast: `working` is the one live control frame. Linked actors follow it together;
      // an unlinked actor replays the frame it last followed and keeps its own idle blink.
      const cast = stageCastRef.current;
      const castActive = cast.guests.length > 0;
      const lookAtCursor = mode === 'cursor';
      let mainInput = working;
      let mainAutoBlink = allowAutoBlink;
      if (castActive) {
        if (cast.main.linked) {
          const scratch = mainScratchParamsRef.current;
          if (cast.main.mirror) mirrorParams(working, scratch);
          else Object.assign(scratch, working);
          if (lookAtCursor) {
            const shift = cast.main.offsetX * renderOptionsRef.current.zoom;
            applyLookShift(scratch, cast.main.mirror ? -shift : shift);
          }
          Object.assign(mainHeldParamsRef.current, scratch);
          mainInput = scratch;
        } else {
          mainInput = mainHeldParamsRef.current;
          mainAutoBlink = true;
        }
      }

      const finalParams = physicsRef.current.update(
        dt,
        mainInput,
        physicsConfigRef.current,
        mainAutoBlink,
        castActive && !cast.main.linked ? undefined : externalForce
      );
      liveParamsRef.current = finalParams;

      if (!isObsMode && obsCountRef.current > 0 && obsIsPrimaryRef.current && obsSocketRef.current?.isOpen()) {
        const encodedFinal = encodeParamValues(finalParams, obsEncodeFinalBufRef.current);
        const encodedControl = castActive
          ? encodeParamValues(working, obsEncodeControlBufRef.current)
          : undefined;
        const changed =
          paramsArrayChanged(obsLastSentFinalRef.current, encodedFinal) ||
          (castActive &&
            encodedControl !== undefined &&
            paramsArrayChanged(obsLastSentControlRef.current, encodedControl)) ||
          (!castActive && obsLastSentControlRef.current !== null);
        if (changed || now - obsLastSentAtRef.current >= OBS_FRAME_HEARTBEAT_MS) {
          obsLastSentAtRef.current = now;
          obsLastSentFinalRef.current = encodedFinal.slice();
          obsLastSentControlRef.current = encodedControl ? encodedControl.slice() : null;
          obsSocketRef.current.sendFrame({
            params: encodedFinal,
            ...(encodedControl
              ? { control: encodedControl, allowAutoBlink, lookAtCursor }
              : {}),
            ts: Date.now(),
          });
        }
      }

      if (isBackgroundTick && document.hidden && !miniStageOpenRef.current) {
        return;
      }

      const sheetOpen = isMobileRef.current && mobileSheetRef.current !== null && window.innerHeight >= window.innerWidth;
      const targetPanYOffset = sheetOpen
        ? mobileSheetRef.current === 'expr' || mobileSheetRef.current === 'params'
          ? 0.1
          : 0.08
        : 0;
      const camAlpha = 1 - Math.exp(-9 * dt);
      sheetAutoOffsetRef.current.panY = lerp(sheetAutoOffsetRef.current.panY, targetPanYOffset, camAlpha);

      const baseOpts = renderOptionsRef.current;
      const effectiveOpts: RenderOptions =
        sheetOpen || Math.abs(sheetAutoOffsetRef.current.panY) > 0.002
          ? {
              ...baseOpts,
              zoom: baseOpts.zoom + sheetAutoOffsetRef.current.zoomAdd,
              panY: baseOpts.panY + sheetAutoOffsetRef.current.panY,
            }
          : baseOpts;

      if (miniStageOpenRef.current) {
        miniStageRenderRef.current?.(finalParams);
      } else if (holoCardOpenRef.current) {
        // Always fit 100% of the Live2D rig cleanly inside clip space across every viewport size
        // (desktop, split-screen <1024px, tablet, and mobile) so tall hair/ears/ahoge are never clipped;
        // HoloCardStage's alpha-bbox normalizer then frames the tight silhouette isotropically to 5:7.
        const cardLiveOpts: RenderOptions = {
          ...effectiveOpts,
          backgroundStyle: 'transparent',
          zoom: 0.94,
          panX: 0,
          panY: 0,
        };
        rendererRef.current?.render(finalParams, cardLiveOpts);
        holoCardRenderRef.current?.({
          dtSec: dt,
          timeSec: now / 1000,
          mode,
          params: finalParams,
          pointerNormX: cursorSmoothRef.current.x,
          pointerNormY: cursorSmoothRef.current.y,
          live2dCanvas: canvasRef.current,
        });
      } else if (mobileFeedbackViewRef.current) {
        // Keep the annotated character clear of the mobile note sheet without moving the shared stage.
        rendererRef.current?.render(finalParams, mobileFeedbackViewRef.current);
      } else if (castActive) {
        rendererRef.current?.render(
          finalParams,
          applyActorView(effectiveOpts, cast.main, mainViewRef.current)
        );
        // Guests never draw debug overlays; they share the stage zoom / pan.
        const stageView = stageViewRef.current;
        stageView.head9AxisEnabled = effectiveOpts.head9AxisEnabled;
        stageView.zoom = effectiveOpts.zoom;
        stageView.panX = effectiveOpts.panX;
        stageView.panY = effectiveOpts.panY;
        for (let i = 0; i < cast.guests.length; i++) {
          const guest = cast.guests[i];
          guestRuntimesRef.current.get(guest.key)?.step(
            dt,
            working,
            guest,
            stageView,
            physicsConfigRef.current,
            allowAutoBlink,
            externalForce,
            lookAtCursor
          );
        }
      } else {
        rendererRef.current?.render(finalParams, effectiveOpts);
      }

      uiSyncAccum += dt;
      const detectedChanged =
        latestTelemetry !== null && latestTelemetry.faceDetected !== lastDetectedState;
      const telemetryDropped = latestTelemetry === null && hadLiveTelemetry;
      if (uiSyncAccum >= 0.066 || detectedChanged || telemetryDropped) {
        if (uiSyncAccum >= 0.066) {
          uiSyncAccum = 0;
          // While the main character holds its pose, the panel must keep showing the frame
          // that is still being edited (it drives the linked guests).
          setUiParams(castActive && !cast.main.linked ? { ...working } : { ...finalParams });
        }
        if (latestTelemetry) {
          hadLiveTelemetry = true;
          lastDetectedState = latestTelemetry.faceDetected;
          setTelemetry(latestTelemetry);
        } else if (hadLiveTelemetry) {
          hadLiveTelemetry = false;
          lastDetectedState = false;
          setTelemetry((prev) => (prev.error ? prev : IDLE_TELEMETRY));
        }
      }
    };

    const rafTick = (now: number) => {
      rafId = activeWin.requestAnimationFrame(rafTick);
      stepFrame(now, false);
    };

    const bgTicker = !isObsMode
      ? createBackgroundTicker(() => {
          if (document.hidden && obsCountRef.current > 0 && obsIsPrimaryRef.current) {
            stepFrame(activeWin.performance.now(), true);
          }
        }, 20)
      : null;

    const syncBackgroundTicker = () => {
      if (!bgTicker) return;
      if (document.hidden && obsCountRef.current > 0 && obsIsPrimaryRef.current) {
        bgTicker.start();
      } else {
        bgTicker.stop();
      }
    };
    obsSyncBackgroundTickerRef.current = syncBackgroundTicker;
    document.addEventListener('visibilitychange', syncBackgroundTicker);
    syncBackgroundTicker();

    rafId = activeWin.requestAnimationFrame(rafTick);
    return () => {
      document.removeEventListener('visibilitychange', syncBackgroundTicker);
      if (obsSyncBackgroundTickerRef.current === syncBackgroundTicker) {
        obsSyncBackgroundTickerRef.current = null;
      }
      bgTicker?.dispose();
      try {
        activeWin.cancelAnimationFrame(rafId);
      } catch {
        // Ignore if PiP window was already torn down
      }
    };
  }, [audioRef, drawLandmarksOverlay, guestRuntimesRef, gyroTrackerRef, initialQueryRef, iphoneTrackerRef, isObsMode, liveParamsRef, mainHeldParamsRef, mainScratchParamsRef, mainViewRef, manualParamsRef, obsDecodedControlRef, obsDecodedFinalRef, physicsRef, pipWindow, stageViewRef, trackerRef, workingParamsRef]);

  const clearCamera = useCallback(() => {
    cameraStartRef.current = null;
    trackerRef.current.stop();
    setWebcamRunning(false);
    setCameraStarting(false);
    restorePrivacyMode();
  }, [restorePrivacyMode, trackerRef]);

  const showCameraError = useCallback((err: unknown) => {
    const name = err instanceof Error ? err.name : '';
    const error = name === 'NotAllowedError' || name === 'SecurityError' ? t.cameraPermission
      : name === 'NotFoundError' || name === 'OverconstrainedError' ? t.cameraMissing
      : name === 'NotReadableError' || name === 'AbortError' ? t.cameraInterrupted
      : !navigator.mediaDevices?.getUserMedia ? t.cameraUnsupported : t.toastCameraFailed;
    clearCamera();
    if (!isObsMode && trackingModeRef.current === 'webcam') {
      trackingModeRef.current = 'cursor';
      setTrackingMode('cursor');
    }
    setTelemetry({ ...IDLE_TELEMETRY, error });
    if (isMobileRef.current ? mobileSheetRef.current !== 'tracking' : !document.querySelector('[data-camera-panel]')) {
      showToast(error);
    }
  }, [clearCamera, isObsMode, showToast, t]);

  useEffect(() => {
    const video = miniStageOpen ? (pipVideoRef.current ?? videoRef.current) : videoRef.current;
    const tracker = trackerRef.current;
    if (!video || (!tracker.isRunning() && !cameraStartRef.current)) return;
    void tracker.attachVideo(video).catch((err: unknown) => {
      const currentTarget = miniStageOpenRef.current
        ? (pipVideoRef.current ?? videoRef.current)
        : videoRef.current;
      if (currentTarget !== video) return;
      showCameraError(err);
    });
  }, [isMobile, miniStageOpen, holoCardOpen, showCameraError, trackerRef]);

  const startWebcam = useCallback(async () => {
    const video = miniStageOpenRef.current
      ? (pipVideoRef.current ?? videoRef.current)
      : videoRef.current;
    if (!video || cameraStartRef.current) return;
    const tracker = trackerRef.current;
    const start = tracker.start(video, t.cameraUnsupported, () => {
      showCameraError(new DOMException('Camera disconnected', 'NotReadableError'));
    });
    cameraStartRef.current = start;
    setCameraStarting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined }));
    try {
      await start;
      if (cameraStartRef.current !== start || !tracker.isRunning()) return;
      if (!isObsMode && trackingSourceRef.current !== 'webcam') {
        trackingSourceRef.current = 'webcam';
        setTrackingSource('webcam');
      }
      trackingModeRef.current = 'webcam';
      setWebcamRunning(true);
      setTrackingMode('webcam');
      setTelemetry({ ...IDLE_TELEMETRY, active: true });
      showToast(t.toastTrackingOn);
    } catch (err) {
      if (cameraStartRef.current === start) showCameraError(err);
    } finally {
      if (cameraStartRef.current === start) {
        cameraStartRef.current = null;
        setCameraStarting(false);
      }
    }
  }, [isObsMode, showCameraError, showToast, t.cameraUnsupported, t.toastTrackingOn, trackerRef]);

  const stopWebcam = useCallback((nextMode: TrackingMode = 'cursor') => {
    clearCamera();
    setTelemetry(IDLE_TELEMETRY);
    trackingModeRef.current = nextMode;
    setTrackingMode(nextMode);
    showToast(t.toastTrackingOff);
  }, [clearCamera, showToast, t.toastTrackingOff]);

  const handleToggleCamera = useCallback(() => {
    if (petOpenRef.current) {
      const nextStop = petStatusRef.current.webcamActive;
      petSocketRef.current?.send({
        type: 'tracking:command',
        action: nextStop ? 'stop-webcam' : 'start-webcam',
      });
      if (!nextStop) {
        setTrackingMode('webcam');
      } else {
        restorePrivacyMode();
        if (trackingModeRef.current === 'webcam') {
          setTrackingMode('cursor');
        }
      }
      return;
    }
    if (trackerRef.current.isRunning() || cameraStartRef.current) {
      stopWebcam();
    } else {
      void startWebcam();
    }
  }, [restorePrivacyMode, startWebcam, stopWebcam, trackerRef]);

  const retryCharacterLoad = useCallback(() => {
    if (rendererRef.current) setContextRestoreTick((n) => n + 1);
    else window.location.reload();
  }, []);

  const handleSelectCharacter = useCallback(
    (id: CharacterId) => {
      if (id === targetCharacterId) {
        if (loadError) retryCharacterLoad();
        return;
      }
      const nextPack = findCharacterPack(id);
      if (!nextPack) return;
      window.clearTimeout(toastTimerRef.current);
      setToast(null);
      // Selecting the visible pack cancels a pending or failed replacement in place.
      const resume = nextPack.id === shownCharacterId;
      resumeLoadedRig.current = resume ? nextPack.id : null;
      pendingSwitch.current = resume ? null : nextPack.id;
      setTargetCharacterId(nextPack.id);
      setLoadError(null);
    },
    [targetCharacterId, shownCharacterId, loadError, retryCharacterLoad]
  );

  const handleChangeRenderOptions = useCallback((patch: Partial<RenderOptions>) => {
    if (patch.backgroundStyle) {
      ++backgroundLoadRef.current;
      pendingStageTheme.current = null;
      setActiveStageTheme(null);
    }
    setRenderOptions((prev) => ({ ...prev, ...patch }));
  }, []);

  const handleToggleHead9Axis = useCallback(() => {
    setRenderOptions((prev) => ({ ...prev, head9AxisEnabled: !(prev.head9AxisEnabled ?? true) }));
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((prev) => (prev === 'light' ? 'dark' : 'light'));
  }, []);

  const handleChangeTrackingConfig = useCallback(
    (patch: Partial<FaceTrackingConfig>) => {
      if (
        shouldPromptBeforeDisablingPrivacy({
          currentPrivacyMode: trackingConfigRef.current.privacyMode,
          requestedPrivacyMode: patch.privacyMode,
          warnDismissed: readPrivacyWarnDismissed(),
        })
      ) {
        setPrivacyConfirmOpen(true);
        return;
      }
      applyTrackingConfigPatch(patch);
    },
    [applyTrackingConfigPatch]
  );

  const handleCancelPrivacyOff = useCallback(() => {
    setPrivacyConfirmOpen(false);
  }, []);

  const handleConfirmPrivacyOff = useCallback(
    (dontShowAgain: boolean) => {
      if (dontShowAgain) {
        writePrivacyWarnDismissed();
      }
      setPrivacyConfirmOpen(false);
      applyTrackingConfigPatch({ privacyMode: false });
    },
    [applyTrackingConfigPatch]
  );

  const handleChangePartState = useCallback(
    (id: string, patch: { visible?: boolean; opacity?: number }) => {
      const part = manifestRef.current?.parts.find((p) => p.id === id);
      if (!part) return;
      pushHistory(getPartLabel(part), patch.opacity !== undefined ? 'part/' + id : undefined);
      const nextPart = { ...(partStatesRef.current[id] ?? { visible: true, opacity: 1 }), ...patch };
      if (typeof patch.visible === 'boolean') pushSharedControl({ partVisibility: { [id]: patch.visible } });
      setPartStates((prev) => ({ ...prev, [id]: nextPart }));
    },
    [getPartLabel, pushHistory, pushSharedControl]
  );

  const handleTogglePartGroup = useCallback(
    (groupLabel: string, partIds: string[], visible: boolean) => {
      pushHistory(groupLabel);
      const visPatch = Object.fromEntries(partIds.map((id) => [id, visible]));
      setPartStates((prev) => {
        const next = { ...prev };
        for (const id of partIds) {
          next[id] = { ...(next[id] ?? { visible: true, opacity: 1 }), visible };
        }
        return next;
      });
      pushSharedControl({ partVisibility: visPatch });
      showToast(`${visible ? extras.toastGroupShown : extras.toastGroupHidden}: ${groupLabel}`, { canUndo: true });
    },
    [extras.toastGroupHidden, extras.toastGroupShown, pushHistory, pushSharedControl, showToast]
  );

  const handleToggleProp = useCallback(
    (propId: string) => {
      const prop = activePack.props.find((p) => p.id === propId);
      const label = prop ? resolvePropLabel(prop, locale) : propId;
      const curVisible = !!partStatesRef.current[propId]?.visible;
      const nextVisible = !curVisible;
      pushHistory(label);
      setPartStates((prev) => ({
        ...prev,
        [propId]: { ...(prev[propId] ?? { visible: false, opacity: 1 }), visible: nextVisible },
      }));
      pushSharedControl({ partVisibility: { [propId]: nextVisible } });
      showToast(
        `${nextVisible ? extras.toastPropEnabled : extras.toastPropDisabled}: ${prop ? `${prop.icon} ` : ''}${label}`,
        { canUndo: true }
      );
    },
    [activePack.props, extras.toastPropDisabled, extras.toastPropEnabled, locale, pushHistory, pushSharedControl, showToast]
  );

  const handleToggleAllProps = useCallback(
    (visible: boolean) => {
      if (activePack.props.length === 0) return;
      pushHistory(extras.propsTitle);
      const visPatch: Record<string, boolean> = {};
      setPartStates((prev) => {
        const next = { ...prev };
        for (const prop of activePack.props) {
          next[prop.id] = { ...(next[prop.id] ?? { visible: false, opacity: 1 }), visible };
          visPatch[prop.id] = visible;
        }
        return next;
      });
      pushSharedControl({ partVisibility: visPatch });
      showToast(visible ? extras.toastPropsAllOn : extras.toastPropsAllOff, { canUndo: true });
    },
    [activePack.props, extras.propsTitle, extras.toastPropsAllOff, extras.toastPropsAllOn, pushHistory, pushSharedControl, showToast]
  );

  /** One tap takes every outfit accessory off; tapping again once all are off puts them back. */
  const handleToggleOutfitAccessories = useCallback(() => {
    if (outfitAccessoryIds.length === 0) return;
    const visible = countWornOutfitAccessories(outfitAccessoryIds, partStatesRef.current) === 0;
    pushHistory(extras.outfitAccessoriesTitle);
    const visPatch: Record<string, boolean> = {};
    for (const id of outfitAccessoryIds) visPatch[id] = visible;
    setPartStates((prev) => {
      const next = { ...prev };
      for (const id of outfitAccessoryIds) {
        next[id] = { ...(next[id] ?? { visible: true, opacity: 1 }), visible };
      }
      return next;
    });
    pushSharedControl({ partVisibility: visPatch });
    showToast(visible ? extras.toastOutfitAccessoriesOn : extras.toastOutfitAccessoriesOff, { canUndo: true });
  }, [
    extras.outfitAccessoriesTitle,
    extras.toastOutfitAccessoriesOff,
    extras.toastOutfitAccessoriesOn,
    outfitAccessoryIds,
    pushHistory,
    pushSharedControl,
    showToast,
  ]);

  const handleResetParts = useCallback(() => {
    if (!manifest) return;
    pushHistory(extras.resetLayers);
    const resetMap: Record<string, { visible: boolean; opacity: number }> = {};
    const visPatch: Record<string, boolean> = {};
    for (const p of manifest.parts) {
      resetMap[p.id] = { visible: p.visible, opacity: p.opacity };
      visPatch[p.id] = p.visible;
    }
    setPartStates(resetMap);
    pushSharedControl({ partVisibility: visPatch });
    showToast(extras.toastLayersReset, { canUndo: true });
  }, [extras.resetLayers, extras.toastLayersReset, manifest, pushHistory, pushSharedControl, showToast]);

  const handleChangePhysics = useCallback((patch: Partial<PhysicsConfig>) => {
    const [key, value] = Object.entries(patch)[0];
    pushHistory(t.tabPhysics, typeof value === 'number' ? 'physics/' + key : undefined);
    setPhysicsConfig((prev) => ({ ...prev, ...patch }));
  }, [pushHistory, t.tabPhysics]);

  const handleResetPhysics = useCallback(() => {
    pushHistory(extras.resetPhysics);
    setPhysicsConfig({ ...DEFAULT_PHYSICS_CONFIG });
    physicsRef.current.reset();
    showToast(extras.toastPhysicsReset, { canUndo: true });
  }, [extras.resetPhysics, extras.toastPhysicsReset, physicsRef, pushHistory, showToast]);

  const handleChangeTrackingSource = useCallback(
    (src: TrackingSource) => {
      trackingSourceRef.current = src;
      setTrackingSource(src);
      try {
        window.localStorage.setItem(TRACKING_SOURCE_STORAGE_KEY, src);
      } catch {
        // ignore storage errors
      }
      const plan = planTrackingSourceSwitch({
        nextSource: src,
        webcamRunning: trackerRef.current.isRunning(),
        webcamStarting: Boolean(cameraStartRef.current),
        iphoneConnected: iphoneStatusRef.current.connected,
        petOpen: petOpenRef.current,
      });
      if (plan.stopWebcam) {
        clearCamera();
      } else if (src === 'iphone') {
        restorePrivacyMode();
      }
      if (plan.resetTelemetry) {
        setTelemetry(IDLE_TELEMETRY);
      }
    },
    [clearCamera, restorePrivacyMode, trackerRef]
  );

  const stopGyro = useCallback(
    (showNotice = false) => {
      gyroStartSeqRef.current += 1;
      const wasRunning = gyroTrackerRef.current.isRunning();
      gyroTrackerRef.current.stop();
      setGyroActive(false);
      if (showNotice && wasRunning) {
        showToast(t.toastGyroOff);
      }
    },
    [gyroTrackerRef, showToast, t.toastGyroOff]
  );

  const handleChangeMode = useCallback(
    (mode: TrackingMode) => {
      if (petOpenRef.current) {
        const nextMode = mode === 'gyro' ? 'cursor' : mode;
        setTrackingMode(nextMode);
        if (nextMode === 'webcam' && !petStatusRef.current.webcamActive) {
          petSocketRef.current?.send({ type: 'tracking:command', action: 'start-webcam' });
        } else if (shouldRestorePrivacyOnModeChange(nextMode)) {
          if (petStatusRef.current.webcamActive) {
            petSocketRef.current?.send({ type: 'tracking:command', action: 'stop-webcam' });
          }
          restorePrivacyMode();
        }
        return;
      }

      if (mode === 'gyro') {
        if (trackingModeRef.current === 'gyro' && gyroTrackerRef.current.isRunning()) {
          gyroTrackerRef.current.calibrateNeutral();
          showToast(t.toastGyroCalibrated);
          return;
        }
        if (trackerRef.current.isRunning() || cameraStartRef.current) {
          clearCamera();
          setTelemetry(IDLE_TELEMETRY);
          trackingModeRef.current = 'cursor';
          setTrackingMode('cursor');
        } else {
          restorePrivacyMode();
        }
        const seq = ++gyroStartSeqRef.current;
        void gyroTrackerRef.current
          .start({
            onUnavailable: () => {
              if (gyroStartSeqRef.current !== seq) return;
              setGyroActive(false);
              if (trackingModeRef.current === 'gyro') {
                trackingModeRef.current = 'cursor';
                setTrackingMode('cursor');
              }
              showToast(t.toastGyroUnsupported);
            },
          })
          .then((res) => {
            if (gyroStartSeqRef.current !== seq) {
              if (res.ok) gyroTrackerRef.current.stop();
              return;
            }
            if (!res.ok) {
              setGyroActive(false);
              if (res.reason === 'insecure_context') {
                showToast(t.toastGyroHttpsRequired);
              } else if (res.reason === 'denied') {
                showToast(t.toastGyroDenied);
              } else {
                showToast(t.toastGyroUnsupported);
              }
              return;
            }
            if (
              shouldResetTelemetryOnModeChange({
                nextMode: 'gyro',
                petOpen: petOpenRef.current,
                webcamRunning: trackerRef.current.isRunning(),
                webcamStarting: Boolean(cameraStartRef.current),
                telemetryActive: telemetryActiveRef.current,
              })
            ) {
              setTelemetry(IDLE_TELEMETRY);
            }
            setGyroActive(true);
            trackingModeRef.current = 'gyro';
            setTrackingMode('gyro');
            showToast(t.toastGyroOn);
          });
        return;
      }

      stopGyro(false);

      if (shouldRestorePrivacyOnModeChange(mode) && (trackerRef.current.isRunning() || cameraStartRef.current)) {
        stopWebcam(mode);
        return;
      }
      if (shouldRestorePrivacyOnModeChange(mode)) {
        restorePrivacyMode();
      }
      if (
        shouldResetTelemetryOnModeChange({
          nextMode: mode,
          petOpen: petOpenRef.current,
          webcamRunning: trackerRef.current.isRunning(),
          webcamStarting: Boolean(cameraStartRef.current),
          telemetryActive: telemetryActiveRef.current,
        })
      ) {
        setTelemetry(IDLE_TELEMETRY);
      }
      trackingModeRef.current = mode;
      setTrackingMode(mode);
      const effectiveSource = resolveEffectiveTrackingSource({
        trackingSource: trackingSourceRef.current,
        isMobile: isMobileRef.current,
        isObsMode,
      });
      if (mode === 'webcam' && effectiveSource === 'webcam' && !trackerRef.current.isRunning()) {
        if (isMobileRef.current) {
          setMobileSheet('tracking');
        }
        void startWebcam();
      }
    },
    [
      clearCamera,
      gyroTrackerRef,
      isObsMode,
      restorePrivacyMode,
      showToast,
      startWebcam,
      stopGyro,
      stopWebcam,
      t.toastGyroCalibrated,
      t.toastGyroDenied,
      t.toastGyroHttpsRequired,
      t.toastGyroOn,
      t.toastGyroUnsupported,
      trackerRef,
    ]
  );

  const handleStartPrivacyTracking = useCallback(() => {
    handleChangeTrackingSource('webcam');
    applyTrackingConfigPatch({ privacyMode: true });
    handleChangeMode('webcam');
  }, [applyTrackingConfigPatch, handleChangeMode, handleChangeTrackingSource]);

  const handleSelectExpression = useCallback(
    (id: string) => {
      const preset = EXPRESSION_PRESETS.find((e) => e.id === id);
      pushHistory(t.exprNames[id] ?? preset?.nameZh ?? id);
      Object.assign(manualParamsRef.current, targetExprRef.current);
      setActiveExpressionId(id);
      setActiveVowelId(null);
      if (preset) {
        targetExprRef.current = { ...preset.params };
        if (petOpenRef.current) {
          for (const [k, v] of Object.entries(preset.params)) {
            if (typeof v === 'number') manualParamsRef.current[k as ParamId] = v;
          }
        }
      }
      pushSharedControl({ expressionId: id });
    },
    [manualParamsRef, pushHistory, pushSharedControl, t.exprNames]
  );

  const handleSelectVowel = useCallback((vowel: VowelPreset) => {
    pushHistory(t.vowels + ' · ' + (vowel.id === 'REST' ? t.vowelRest : vowel.id));
    setActiveVowelId(vowel.id);
    targetExprRef.current = { ...targetExprRef.current, ...vowel.params };
    if (petOpenRef.current) {
      for (const [k, v] of Object.entries(vowel.params)) {
        if (typeof v === 'number') manualParamsRef.current[k as ParamId] = v;
      }
    }
  }, [manualParamsRef, pushHistory, t.vowelRest, t.vowels]);

  const applyManualParams = useCallback((params: Partial<ParamValues>) => {
    const expression = targetExprRef.current;
    Object.assign(manualParamsRef.current, expression, params);
    targetExprRef.current = null;
    setUiParams((prev) => ({ ...prev, ...expression, ...params }));
    if (petOpenRef.current) {
      petSocketRef.current?.send({
        type: 'frame:params',
        frame: {
          source: 'manual',
          mouthOnly: false,
          params,
          ts: Date.now(),
        },
      });
    }
  }, [manualParamsRef]);

  const handleChangeHead = useCallback((angles: HeadAngles) => {
    const current = { ...manualParamsRef.current, ...targetExprRef.current };
    if (current.ParamAngleX === angles.ParamAngleX && current.ParamAngleY === angles.ParamAngleY) return;
    pushHistory(t.paramGroups.head);
    applyManualParams(angles);
  }, [applyManualParams, manualParamsRef, pushHistory, t.paramGroups.head]);

  const handleChangeParam = useCallback((id: ParamId, value: number) => {
    pushHistory(t.paramLabels[id] ?? id, 'param/' + id);
    if (id.startsWith('ParamMouth')) setActiveVowelId(null);
    applyManualParams({ [id]: value });
    if (
      (trackingModeRef.current === 'cursor' ||
        trackingModeRef.current === 'gyro' ||
        trackingModeRef.current === 'demo') &&
      (id.startsWith('ParamAngle') ||
        id.startsWith('ParamBody') ||
        id.startsWith('ParamEyeBall') ||
        id.startsWith('ParamArm'))
    ) {
      handleChangeMode('manual');
    }
  }, [applyManualParams, handleChangeMode, pushHistory, t.paramLabels]);

  const handleResetParamGroup = useCallback((groupId: ParamGroupId) => {
    pushHistory(t.reset);
    const defs = filterParamDefinitionsForCapabilities(groupId, capabilities);
    for (const def of defs) {
      manualParamsRef.current[def.id] = def.defaultValue;
    }
    if (targetExprRef.current) {
      const target = { ...targetExprRef.current };
      for (const def of defs) delete target[def.id];
      targetExprRef.current = Object.keys(target).length > 0 ? target : null;
    }
    if (groupId === 'physics') physicsRef.current.reset();
    setUiParams((prev) => {
      const next = { ...prev };
      for (const def of defs) next[def.id] = def.defaultValue;
      return next;
    });
    showToast(t.toastParamsReset, { canUndo: true });
  }, [capabilities, manualParamsRef, physicsRef, pushHistory, showToast, t.reset, t.toastParamsReset]);

  const handleResetParams = useCallback(() => {
    pushHistory(t.reset);
    const def = createDefaultParams();
    manualParamsRef.current = def;
    targetExprRef.current = null;
    physicsRef.current.reset();
    setActiveExpressionId('default');
    setActiveVowelId('REST');
    setUiParams(def);
    if (petOpenRef.current) {
      petSocketRef.current?.send({
        type: 'state:sync',
        state: buildPetSyncState({
          activeExpressionId: 'default',
          manualParams: def,
        }),
      });
    }
    showToast(t.toastParamsReset, { canUndo: true });
  }, [buildPetSyncState, manualParamsRef, physicsRef, pushHistory, showToast, t.reset, t.toastParamsReset]);

  const handleResetView = useCallback(() => {
    setRenderOptions((p) => ({
      ...p,
      ...homeView(stageCastRef.current.guests.length, baseManifestRef.current),
    }));
    if (trackingModeRef.current === 'gyro' && gyroTrackerRef.current.isRunning()) {
      gyroTrackerRef.current.calibrateNeutral();
      showToast(t.toastGyroCalibrated);
    }
  }, [gyroTrackerRef, showToast, t.toastGyroCalibrated]);

  const handleToggleAudioLipSync = useCallback(async () => {
    if (petOpenRef.current) {
      const nextStop = petStatusRef.current.audioActive;
      petSocketRef.current?.send({
        type: 'tracking:command',
        action: nextStop ? 'stop-audio' : 'start-audio',
      });
      return;
    }
    const id = ++audioStartId.current;
    if (audioActive || audioStarting) {
      audioRef.current.stop();
      setAudioStarting(false);
      setAudioActive(false);
      showToast(t.toastAudioOff);
      return;
    }
    setAudioStarting(true);
    const unavailable = () => {
      if (id !== audioStartId.current) return;
      setAudioActive(false);
      showToast(t.micRetry);
    };
    try {
      await audioRef.current.start(unavailable);
      if (id !== audioStartId.current || !audioRef.current.isRunning()) return;
      setAudioActive(true);
      showToast(t.toastAudioOn);
    } catch {
      unavailable();
    } finally {
      if (id === audioStartId.current) setAudioStarting(false);
    }
  }, [audioActive, audioStarting, audioRef, showToast, t.toastAudioOff, t.toastAudioOn, t.micRetry]);

  const handleCalibrate = useCallback(() => {
    if (petOpenRef.current) {
      petSocketRef.current?.send({ type: 'tracking:command', action: 'calibrate' });
      showToast(t.toastCalibrated);
      return;
    }
    trackerRef.current.calibrateNeutral();
    gyroTrackerRef.current.calibrateNeutral();
    iphoneTrackerRef.current.calibrateNeutral();
    pushSharedControl({ calibrateSeq: Date.now() });
    showToast(t.toastCalibrated);
  }, [gyroTrackerRef, iphoneTrackerRef, pushSharedControl, showToast, t.toastCalibrated, trackerRef]);

  const handleTogglePet = useCallback(async () => {
    if (petBusy || !petStatusRef.current.available) return;
    setPetBusy(true);
    try {
      if (petStatusRef.current.open) {
        const res = await requestClosePet();
        if (res.status) setPetStatus(res.status);
        setTelemetry(IDLE_TELEMETRY);
        restorePrivacyMode();
        showToast(t.toastPetClosed);
      } else {
        const hadWebcam = trackerRef.current.isRunning() || Boolean(cameraStartRef.current);
        const hadAudio = audioActiveRef.current;
        if (hadWebcam) {
          clearCamera();
        }
        if (gyroTrackerRef.current.isRunning()) {
          stopGyro(false);
        }
        if (hadAudio) {
          audioRef.current.stop();
          setAudioActive(false);
        }
        const initialState = buildPetSyncState({
          webcamEnabled: hadWebcam,
          audioLipSyncEnabled: hadAudio,
          ...(hadWebcam
            ? { trackingConfig: restorePrivacyModeConfig(trackingConfigRef.current) }
            : {}),
        });
        const res = await requestOpenPet(initialState);
        if (res.ok && res.status) {
          setHoloCardOpen(false);
          setPetStatus(res.status);
          showToast(t.toastPetOpened);
        } else {
          if (hadWebcam) setTelemetry(IDLE_TELEMETRY);
          if (res.error?.includes('ELECTRON_NOT_INSTALLED')) {
            showToast(t.toastPetElectronMissing);
          } else {
            showToast(t.toastPetFailed);
          }
        }
      }
    } finally {
      setPetBusy(false);
    }
  }, [
    audioRef,
    buildPetSyncState,
    clearCamera,
    petBusy,
    restorePrivacyMode,
    showToast,
    t.toastPetClosed,
    t.toastPetElectronMissing,
    t.toastPetFailed,
    t.toastPetOpened,
    gyroTrackerRef,
    stopGyro,
    trackerRef,
  ]);

  const handlePetCommand = useCallback(async (action: PetCommandAction) => {
    const res = await requestPetCommand(action);
    if (res.status) {
      setPetStatus(res.status);
    }
  }, []);

  const handleRecallMiniStage = useCallback(() => {
    if (miniStageCleanupRef.current) {
      miniStageCleanupRef.current();
    } else if (pipWindowRef.current) {
      closeMiniStageWindow(pipWindowRef.current);
      setPipWindow(null);
      showToast(t.toastMiniStageClosed);
    }
  }, [showToast, t.toastMiniStageClosed]);

  const handleToggleMiniStage = useCallback(async () => {
    if (miniStageBusy || petStatusRef.current.available) return;
    if (pipWindowRef.current) {
      handleRecallMiniStage();
      return;
    }
    if (!isDocumentPipSupported(window)) return;

    setMiniStageBusy(true);
    try {
      const win = await openMiniStageWindow({
        title: `${activeCopy.studioTitle} · ${t.miniStageMode}`,
        theme,
        lang: document.documentElement.lang,
      });

      let cleaned = false;
      const finalizeClose = (notify: boolean) => {
        if (cleaned) return;
        cleaned = true;
        win.removeEventListener('pagehide', onPageHide);
        if (miniStageCleanupRef.current === closeAndNotify) {
          miniStageCleanupRef.current = null;
        }
        setPipWindow((cur) => (cur === win ? null : cur));
        if (notify) {
          showToast(t.toastMiniStageClosed);
        }
      };
      const onPageHide = () => finalizeClose(true);
      const closeAndNotify = () => {
        closeMiniStageWindow(win);
        finalizeClose(true);
      };

      win.addEventListener('pagehide', onPageHide);
      miniStageCleanupRef.current = closeAndNotify;
      setHoloCardOpen(false);
      setRegionFeedbackOpen(false);
      setPipWindow(win);
      showToast(t.toastMiniStageOpened);
    } catch {
      showToast(t.toastMiniStageFailed);
    } finally {
      setMiniStageBusy(false);
    }
  }, [
    activeCopy.studioTitle,
    handleRecallMiniStage,
    miniStageBusy,
    showToast,
    t.miniStageMode,
    t.toastMiniStageClosed,
    t.toastMiniStageFailed,
    t.toastMiniStageOpened,
    theme,
  ]);

  const handleMiniStageLookAt = useCallback((nx: number, ny: number) => {
    cursorTargetRef.current = { x: nx, y: ny };
  }, []);

  const handleToggleIphoneConnect = useCallback(async () => {
    if (iphoneStatusRef.current.connected) {
      setIphoneConnecting(true);
      try {
        const st = await iphoneTrackerRef.current.disconnectPhone();
        setIphoneStatus(st);
        setTelemetry(IDLE_TELEMETRY);
        showToast(t.toastIphoneDisconnected);
      } finally {
        setIphoneConnecting(false);
      }
      return;
    }

    const cleanIp = iphoneIpInput.trim();
    if (!cleanIp) {
      showToast(t.toastIphoneNeedIp);
      return;
    }
    try {
      window.localStorage.setItem(IPHONE_IP_STORAGE_KEY, cleanIp);
    } catch {
      // ignore storage errors
    }

    setIphoneConnecting(true);
    setTelemetry((prev) => ({ ...prev, error: undefined }));
    try {
      clearCamera();
      const portNum = Number(iphonePortInput.trim()) || 21412;
      const st = await iphoneTrackerRef.current.connectPhone(cleanIp, portNum);
      setIphoneBridgeAvailable(true);
      setIphoneStatus(st);
      trackingSourceRef.current = 'iphone';
      setTrackingSource('iphone');
      trackingModeRef.current = 'webcam';
      setTrackingMode('webcam');
      const partVis: Record<string, boolean> = {};
      for (const [id, ps] of Object.entries(partStatesRef.current)) {
        partVis[id] = ps.visible;
      }
      pushSharedControl({
        characterId: activePack.id,
        expressionId: activeExpressionRef.current,
        partVisibility: partVis,
        trackingConfig: trackingConfigRef.current,
      });
      showToast(t.toastIphoneRequested);
    } catch (err) {
      const code = err instanceof Error ? err.message : '';
      const msg =
        code === 'INVALID_IPV4'
          ? t.toastIphoneInvalidIp
          : code === 'BRIDGE_UNAVAILABLE'
            ? t.iphoneBridgeLocalOnly
            : code && code !== 'CONNECT_FAILED'
              ? code
              : t.toastIphoneConnectFailed;
      if (code === 'BRIDGE_UNAVAILABLE') {
        setIphoneBridgeAvailable(false);
      }
      setTelemetry({ ...IDLE_TELEMETRY, error: msg });
      showToast(msg);
    } finally {
      setIphoneConnecting(false);
    }
  }, [
    clearCamera,
    iphoneIpInput,
    iphonePortInput,
    iphoneTrackerRef,
    pushSharedControl,
    showToast,
    t.iphoneBridgeLocalOnly,
    t.toastIphoneConnectFailed,
    t.toastIphoneDisconnected,
    t.toastIphoneInvalidIp,
    t.toastIphoneNeedIp,
    t.toastIphoneRequested,
    activePack.id,
  ]);

  const copyStudioLink = useCallback(async (url: string, title: string, success: string, note?: string) => {
    try {
      await navigator.clipboard.writeText(url);
      showToast(note ? success + ' · ' + note : success);
    } catch {
      setManualShare({ url, title, note });
    }
  }, [showToast]);

  const handleCopyShareUrl = useCallback(() => {
    const shareUrl = buildStudioShareUrl({
      baseHref: window.location.href,
      characterId: activePack.id,
      trackingMode,
      zoom: renderOptions.zoom,
      panX: renderOptions.panX,
      panY: renderOptions.panY,
      backgroundStyle: renderOptions.backgroundStyle,
      backgroundColorId: renderOptions.backgroundColorId,
      stageThemeKey: visibleStageTheme?.key,
      encodedCast: stageCast.guests.length > 0 ? encodeCast(stageCast) : null,
      loadedPackageSpecs: loadedPackages.map((p) => p.repo.spec),
      activeAccessoryRepo,
      holoCardOpen,
      holoCardSettings,
    });
    const importedCard = holoCardOpen && (holoCardSettings.subjectMode === 'imported' || holoCardSettings.bgPreset === 'custom');
    const localMedia = importedCard || renderOptions.backgroundStyle === 'image' || musicChoice === 'custom' || wornAccessories.length > 0;
    void copyStudioLink(shareUrl, t.shareLink, t.toastShareCopied, localMedia ? t.shareLocalNote : undefined);
  }, [
    activeAccessoryRepo,
    visibleStageTheme,
    holoCardOpen,
    holoCardSettings,
    loadedPackages,
    renderOptions.backgroundColorId,
    renderOptions.backgroundStyle,
    renderOptions.panX,
    renderOptions.panY,
    renderOptions.zoom,
    copyStudioLink,
    stageCast,
    t.shareLink,
    t.toastShareCopied,
    t.shareLocalNote,
    musicChoice,
    wornAccessories.length,
    activePack.id,
    trackingMode,
  ]);

  const handleToggleObsLockView = useCallback(() => {
    const next = !obsLockViewRef.current;
    obsLockViewRef.current = next;
    if (next) {
      const opts = renderOptionsRef.current;
      obsLockedViewRef.current = { zoom: opts.zoom, panX: opts.panX, panY: opts.panY };
      if (obsSocketRef.current?.isOpen() && obsIsPrimaryRef.current) {
        void pushObsSnapshotRef.current();
      }
    } else {
      obsLockedViewRef.current = null;
    }
    setObsLockView(next);
  }, []);

  const handleCopyObsUrl = useCallback(() => {
    const obsUrl = buildObsTransparentUrl({
      origin: window.location.origin,
      pathname: window.location.pathname,
      characterId: activePack.id,
    });
    void copyStudioLink(obsUrl, t.copyObsUrl, t.toastObsUrlCopied);
  }, [copyStudioLink, t.copyObsUrl, t.toastObsUrlCopied, activePack.id]);

  // Probe & subscribe to the local Vite iPhone UDP -> SSE bridge (gracefully skipped on static hosts)
  const shouldProbeBridge = isObsMode || effectiveTrackingSource === 'iphone' || isLocalBridgeHost();
  useEffect(() => {
    if (!shouldProbeBridge) return;
    let cancelled = false;
    let prevIphoneReceiving = false;
    const tracker = iphoneTrackerRef.current;

    async function initBridge() {
      const probed = await tracker.probeBridge();
      if (cancelled) return;
      if (!probed) {
        setIphoneBridgeAvailable(false);
        return;
      }
      setIphoneBridgeAvailable(true);
      setIphoneStatus(probed);
      if (probed.iphoneIp) {
        setIphoneIpInput((cur) => cur || probed.iphoneIp);
      }

      tracker.subscribe({
        onStatus: (st) => {
          setIphoneStatus(st);
          if (st.iphoneIp) {
            setIphoneIpInput((cur) => cur || st.iphoneIp);
          }
          const effectiveSource = resolveEffectiveTrackingSource({
            trackingSource: trackingSourceRef.current,
            isMobile: isMobileRef.current,
            isObsMode,
          });
          const autoMode = evaluateIphoneStatusAutoMode({
            isObsMode,
            petOpen: petOpenRef.current,
            effectiveSource,
            trackingMode: trackingModeRef.current,
            receiving: st.receiving,
            wasIphoneReceiving: prevIphoneReceiving,
          });
          prevIphoneReceiving = autoMode.nextIphoneReceiving;
          if (autoMode.shouldEnterWebcamMode) {
            trackingModeRef.current = 'webcam';
            setTrackingMode('webcam');
          }
          if (
            !st.connected &&
            !petOpenRef.current &&
            effectiveSource === 'iphone' &&
            !trackerRef.current.isRunning()
          ) {
            setTelemetry((prev) => (prev.error ? prev : IDLE_TELEMETRY));
          }
        },
        onControl: (ctrl) => {
          syncedControlRef.current = ctrl;
          if (!isObsMode || obsStudioConnectedRef.current) return;
          const syncedPack = findCharacterPack(ctrl.characterId);
          if (syncedPack) {
            setTargetCharacterId(syncedPack.id);
          }
          if (ctrl.expressionId) {
            setActiveExpressionId(ctrl.expressionId);
            setActiveVowelId(null);
            const preset = EXPRESSION_PRESETS.find((e) => e.id === ctrl.expressionId);
            if (preset) {
              targetExprRef.current = { ...preset.params };
            }
          }
          if (ctrl.partVisibility && typeof ctrl.partVisibility === 'object') {
            const visPatch = ctrl.partVisibility;
            setPartStates((prev) => {
              const next = { ...prev };
              for (const [partId, visible] of Object.entries(visPatch)) {
                next[partId] = { ...(next[partId] ?? { visible: true, opacity: 1 }), visible };
              }
              return next;
            });
          }
          if (ctrl.trackingConfig) {
            const nextCtrlCfg = mergeTrackingConfig(trackingConfigRef.current, ctrl.trackingConfig);
            trackingConfigRef.current = nextCtrlCfg;
            setTrackingConfig(nextCtrlCfg);
          }
          if (ctrl.calibrateSeq && ctrl.calibrateSeq > lastAppliedCalibrateSeqRef.current) {
            lastAppliedCalibrateSeqRef.current = ctrl.calibrateSeq;
            tracker.calibrateNeutral();
          }
        },
        onHotkey: (hk) => {
          if (hk >= 1 && hk <= EXPRESSION_PRESETS.length) {
            const preset = EXPRESSION_PRESETS[hk - 1];
            if (preset) {
              setActiveExpressionId(preset.id);
              setActiveVowelId(null);
              targetExprRef.current = { ...preset.params };
              if (!isObsMode) {
                pushSharedControl({ expressionId: preset.id });
              }
            }
          }
        },
      });
    }

    void initBridge();
    return () => {
      cancelled = true;
      tracker.unsubscribe();
    };
  }, [iphoneTrackerRef, isObsMode, pushSharedControl, shouldProbeBridge, trackerRef]);

  const shownCharacterIdRef = useRef(shownCharacterId);
  shownCharacterIdRef.current = shownCharacterId;

  // Build & push full Studio snapshot to the local OBS mirror bridge
  const pushObsSnapshot = useCallback(async () => {
    if (isObsMode) return;
    const sock = obsSocketRef.current;
    if (!sock) return;
    const seq = ++obsStateSyncSeqRef.current;
    const resolvedAccessories = await prepareAccessoriesForObsSync(wornAccessoriesRef.current);
    if (seq !== obsStateSyncSeqRef.current) return;
    const opts = renderOptionsRef.current;
    const syncedView =
      obsLockViewRef.current && obsLockedViewRef.current
        ? obsLockedViewRef.current
        : {
            zoom: opts.zoom,
            panX: opts.panX,
            panY: opts.panY,
          };
    const charId = shownCharacterIdRef.current ?? targetCharacterIdRef.current;
    const partStatesReady = charId === shownCharacterIdRef.current;
    const snapshot: ObsStageSnapshot = {
      characterId: charId,
      packageRepos: loadedPackagesRef.current.map((p) => p.repo.spec),
      activeExpressionId: activeExpressionRef.current,
      ...(partStatesReady ? { partStates: partStatesRef.current } : {}),
      physicsConfig: physicsConfigRef.current,
      trackingConfig: trackingConfigRef.current,
      stageCast: stageCastRef.current,
      wornAccessories: resolvedAccessories,
      head9AxisEnabled: opts.head9AxisEnabled ?? true,
      view: syncedView,
      updatedAt: Date.now(),
    };
    sock.sendState(snapshot);
  }, [isObsMode]);

  const pushObsSnapshotRef = useRef(pushObsSnapshot);
  pushObsSnapshotRef.current = pushObsSnapshot;

  // Apply synced Studio snapshot on the OBS browser source side
  const applyObsSnapshot = useCallback(
    async (state: ObsStageSnapshot) => {
      if (!isObsMode) return;
      const seq = ++obsStateApplySeqRef.current;

      if (Array.isArray(state.packageRepos) && state.packageRepos.length > 0) {
        for (const spec of state.packageRepos) {
          if (!spec || obsLoadedRemoteSpecsRef.current.has(spec)) continue;
          let pending = obsPackageLoadPromisesRef.current.get(spec);
          if (!pending) {
            pending = loadGitHubPackageRepo(spec, {
              autoWear: false,
              autoSelectCharacter: false,
            })
              .then((ok) => {
                if (ok) obsLoadedRemoteSpecsRef.current.add(spec);
                return ok;
              })
              .finally(() => {
                if (obsPackageLoadPromisesRef.current.get(spec) === pending) {
                  obsPackageLoadPromisesRef.current.delete(spec);
                }
              });
            obsPackageLoadPromisesRef.current.set(spec, pending);
          }
          await pending;
          if (seq !== obsStateApplySeqRef.current) return;
        }
      }

      const syncedPack = findCharacterPack(state.characterId);
      const characterChanged = Boolean(syncedPack && syncedPack.id !== targetCharacterIdRef.current);
      if (characterChanged) {
        obsSyncedPartStatesRef.current = null;
        obsLastAppliedKeysRef.current.partStates = null;
      }
      if (syncedPack) {
        setTargetCharacterId(syncedPack.id);
      }
      if (state.activeExpressionId) {
        setActiveExpressionId(state.activeExpressionId);
        const preset = EXPRESSION_PRESETS.find((e) => e.id === state.activeExpressionId);
        obsActivePresetParamsRef.current = preset ? { ...preset.params } : null;
        if (!obsWasMirroringRef.current && preset) {
          targetExprRef.current = { ...preset.params };
        }
      }
      if (state.partStates && typeof state.partStates === 'object') {
        const partsKey = JSON.stringify(state.partStates);
        if (partsKey !== obsLastAppliedKeysRef.current.partStates) {
          obsLastAppliedKeysRef.current.partStates = partsKey;
          obsSyncedPartStatesRef.current = state.partStates;
          setPartStates(state.partStates);
        }
      }
      if (state.physicsConfig && typeof state.physicsConfig === 'object') {
        const physicsKey = JSON.stringify(state.physicsConfig);
        if (physicsKey !== obsLastAppliedKeysRef.current.physics) {
          obsLastAppliedKeysRef.current.physics = physicsKey;
          setPhysicsConfig(state.physicsConfig);
        }
      }
      if (state.trackingConfig && typeof state.trackingConfig === 'object') {
        const mergedCfg = mergeTrackingConfig(trackingConfigRef.current, state.trackingConfig);
        const trackingKey = JSON.stringify(mergedCfg);
        if (trackingKey !== obsLastAppliedKeysRef.current.tracking) {
          obsLastAppliedKeysRef.current.tracking = trackingKey;
          trackingConfigRef.current = mergedCfg;
          setTrackingConfig(mergedCfg);
        }
      }
      if (state.stageCast && typeof state.stageCast === 'object') {
        const safeGuests = Array.isArray(state.stageCast.guests)
          ? state.stageCast.guests.filter((g) => Boolean(findCharacterPack(g.characterId)))
          : [];
        const nextCast = {
          main: state.stageCast.main ?? createSoloCast().main,
          guests: safeGuests,
        };
        const castKey = JSON.stringify(nextCast);
        if (castKey !== obsLastAppliedKeysRef.current.cast) {
          obsLastAppliedKeysRef.current.cast = castKey;
          setStageCast(nextCast);
        }
      }
      if (Array.isArray(state.wornAccessories)) {
        const accSig = state.wornAccessories
          .map(
            (w) =>
              `${w.key}|${w.anchor}|${w.placement?.x ?? 0}|${w.placement?.y ?? 0}|${w.placement?.size ?? 1}|${w.width}|${w.height}|${w.src.length}|${w.src.slice(0, 64)}|${w.src.slice(-32)}`
          )
          .join(';');
        if (accSig !== obsLastAppliedKeysRef.current.accessories) {
          const restored = await restoreAccessoriesFromObsSync(state.wornAccessories);
          if (seq !== obsStateApplySeqRef.current) return;
          obsLastAppliedKeysRef.current.accessories = accSig;
          setWornAccessories(restored);
        }
      }
      if (typeof state.head9AxisEnabled === 'boolean') {
        const nextHead9Axis = state.head9AxisEnabled;
        setRenderOptions((prev) =>
          prev.head9AxisEnabled === nextHead9Axis
            ? prev
            : { ...prev, head9AxisEnabled: nextHead9Axis }
        );
      }
      if (!initialQueryRef.current.obsLockView && state.view) {
        const nextZoom = clampZoom(state.view.zoom);
        const nextPanX = clampPan(state.view.panX, nextZoom);
        const nextPanY = clampPan(state.view.panY, nextZoom);
        setRenderOptions((prev) =>
          Math.abs(prev.zoom - nextZoom) < 1e-4 &&
          Math.abs(prev.panX - nextPanX) < 1e-4 &&
          Math.abs(prev.panY - nextPanY) < 1e-4
            ? prev
            : { ...prev, zoom: nextZoom, panX: nextPanX, panY: nextPanY }
        );
      }
    },
    [initialQueryRef, isObsMode, loadGitHubPackageRepo]
  );

  const applyObsSnapshotRef = useRef(applyObsSnapshot);
  applyObsSnapshotRef.current = applyObsSnapshot;

  // Probe & connect to the local Vite OBS live mirror WebSocket bridge (skipped silently on static hosts)
  useEffect(() => {
    let cancelled = false;
    let sock: ObsBridgeSocket | null = null;

    async function initObsBridge() {
      if (!isLocalBridgeHost()) {
        setObsBridgeStatus(UNAVAILABLE_OBS_STATUS);
        setObsBridgeChecked(true);
        return;
      }
      const status = await probeObsBridge();
      if (cancelled) return;
      if (!status) {
        setObsBridgeStatus(UNAVAILABLE_OBS_STATUS);
        setObsBridgeChecked(true);
        return;
      }
      setObsBridgeStatus(status);
      obsCountRef.current = status.obsCount;
      if (!isObsMode) {
        setObsBridgeChecked(true);
      }

      sock = new ObsBridgeSocket(
        isObsMode ? 'obs' : 'studio',
        (msg: ObsBridgeMessage) => {
          if (cancelled) return;
          if (!isObsMode) {
            if (msg.type === 'obs:status') {
              const prevCount = obsCountRef.current;
              const prevPrimary = obsIsPrimaryRef.current;
              const nextPrimary = msg.status.isPrimary !== false;
              obsCountRef.current = msg.status.obsCount;
              obsIsPrimaryRef.current = nextPrimary;
              setObsBridgeStatus(msg.status);
              if (nextPrimary && (msg.status.obsCount > prevCount || !prevPrimary)) {
                obsLastSentFinalRef.current = null;
                obsLastSentControlRef.current = null;
                if (msg.status.obsCount > prevCount) {
                  void pushObsSnapshotRef.current();
                }
              }
              obsSyncBackgroundTickerRef.current?.();
            }
            return;
          }

          if (msg.type === 'studio:connection') {
            obsStudioConnectedRef.current = msg.connected;
            setObsStudioConnected(msg.connected);
            setObsBridgeChecked(true);
            if (!msg.connected) {
              obsLastFrameAtRef.current = 0;
            } else if (trackerRef.current.isRunning() || cameraStartRef.current) {
              clearCamera();
            }
          } else if (msg.type === 'state:sync') {
            void applyObsSnapshotRef.current(msg.state);
          } else if (msg.type === 'frame:params') {
            obsRemoteFrameRef.current = msg.frame;
            obsLastFrameAtRef.current = performance.now();
          }
        },
        (connected) => {
          if (cancelled) return;
          if (!isObsMode) {
            if (connected) {
              obsLastSentFinalRef.current = null;
              obsLastSentControlRef.current = null;
              void pushObsSnapshotRef.current();
            } else {
              obsCountRef.current = 0;
              obsIsPrimaryRef.current = false;
              setObsBridgeStatus((prev) =>
                prev.available ? { ...prev, obsCount: 0, isPrimary: false } : prev
              );
              obsSyncBackgroundTickerRef.current?.();
            }
          } else if (!connected) {
            obsStudioConnectedRef.current = false;
            obsLastFrameAtRef.current = 0;
            setObsStudioConnected(false);
            setObsBridgeChecked(true);
          }
        }
      );
      obsSocketRef.current = sock;
    }

    void initObsBridge();
    return () => {
      cancelled = true;
      sock?.dispose();
      if (obsSocketRef.current === sock) {
        obsSocketRef.current = null;
      }
      obsCountRef.current = 0;
      obsIsPrimaryRef.current = false;
      obsStudioConnectedRef.current = false;
      obsSyncBackgroundTickerRef.current?.();
      if (isObsMode) {
        clearObsReceivedAccessoryCache();
      } else {
        clearObsSentAccessoryCache();
      }
    };
  }, [clearCamera, isObsMode, trackerRef]);

  // Push discrete Studio stage changes to the local OBS bridge cache/clients
  useEffect(() => {
    if (isObsMode || !obsBridgeStatus.available) return;
    void pushObsSnapshot();
  }, [
    activeExpressionId,
    isObsMode,
    loadedPackages,
    obsBridgeStatus.available,
    partStates,
    physicsConfig,
    pushObsSnapshot,
    renderOptions.head9AxisEnabled,
    shownCharacterId,
    stageCast,
    targetCharacterId,
    trackingConfig,
    wornAccessories,
  ]);

  // Sync zoom/pan framing updates: 30Hz throttle while OBS is watching, 250ms trailing debounce when idle.
  // When `obsLockView` is enabled, live framing changes are held back so Studio inspection zoom never moves OBS.
  useEffect(() => {
    if (isObsMode || !obsBridgeStatus.available || obsLockView) return;
    if (obsCountRef.current === 0) {
      if (obsViewThrottleTimerRef.current !== null) {
        window.clearTimeout(obsViewThrottleTimerRef.current);
      }
      obsViewThrottleTimerRef.current = window.setTimeout(() => {
        obsViewThrottleTimerRef.current = null;
        obsLastViewPushAtRef.current = performance.now();
        void pushObsSnapshot();
      }, 250);
      return () => {
        if (obsViewThrottleTimerRef.current !== null) {
          window.clearTimeout(obsViewThrottleTimerRef.current);
          obsViewThrottleTimerRef.current = null;
        }
      };
    }
    const now = performance.now();
    const elapsed = now - obsLastViewPushAtRef.current;
    if (elapsed >= 33) {
      obsLastViewPushAtRef.current = now;
      void pushObsSnapshot();
      return;
    }
    if (obsViewThrottleTimerRef.current !== null) {
      window.clearTimeout(obsViewThrottleTimerRef.current);
    }
    obsViewThrottleTimerRef.current = window.setTimeout(() => {
      obsViewThrottleTimerRef.current = null;
      obsLastViewPushAtRef.current = performance.now();
      void pushObsSnapshot();
    }, 33 - elapsed);
    return () => {
      if (obsViewThrottleTimerRef.current !== null) {
        window.clearTimeout(obsViewThrottleTimerRef.current);
        obsViewThrottleTimerRef.current = null;
      }
    };
  }, [
    isObsMode,
    obsBridgeStatus.available,
    obsLockView,
    pushObsSnapshot,
    renderOptions.panX,
    renderOptions.panY,
    renderOptions.zoom,
  ]);

  const activePackRef = useRef(activePack);
  activePackRef.current = activePack;

  // Local dev Agent Driver WebSocket bridge (Issue #54: AI Agent as Live2D Nakanohito).
  // When OBS is actively mirrored by Studio (or still probing the OBS bridge), let Studio be
  // the sole Agent Driver client so speech/audio never double-plays across both pages.
  useEffect(() => {
    if (isObsMode && (!obsBridgeChecked || obsStudioConnected)) {
      return;
    }
    const engine = new AgentDriverEngine({
      role: 'studio',
      getCanvas: () => canvasRef.current,
      getCapabilities: () => {
        const pack = activePackRef.current;
        const states = partStatesRef.current;
        return {
          role: 'studio',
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
        setActiveExpressionId(preset.id);
        setActiveVowelId(null);
        targetExprRef.current = { ...preset.params };
        if (petOpenRef.current) {
          for (const [k, v] of Object.entries(preset.params)) {
            if (typeof v === 'number') manualParamsRef.current[k as ParamId] = v;
          }
        }
        pushSharedControl({ expressionId: preset.id });
      },
      onProps: (propsPatch) => {
        setPartStates((prev) => {
          const next = { ...prev };
          for (const [partId, visible] of Object.entries(propsPatch)) {
            next[partId] = { ...(next[partId] ?? { visible: false, opacity: 1 }), visible };
          }
          return next;
        });
        pushSharedControl({ partVisibility: propsPatch });
      },
      onCharacter: (charId) => {
        const matched = findCharacterPack(charId);
        if (!matched) return;
        setTargetCharacterId(matched.id);
        pushSharedControl({ characterId: matched.id });
      },
    });

    agentDriverRef.current = engine;
    engine.setPaused(petOpenRef.current);
    engine.connect();
    return () => {
      engine.dispose();
      if (agentDriverRef.current === engine) {
        agentDriverRef.current = null;
      }
    };
  }, [isObsMode, manualParamsRef, obsBridgeChecked, obsStudioConnected, pushSharedControl]);

  useEffect(() => {
    agentDriverRef.current?.setPaused(petStatus.open);
  }, [petStatus.open]);

  useEffect(() => {
    agentDriverRef.current?.notifyCapabilitiesChanged();
  }, [activePack.id, partStates]);

  const handleSnapshot = useCallback(() => {
    const dataUrl = rendererRef.current?.captureSnapshot();
    const mainCanvas = canvasRef.current;
    if (!dataUrl || !mainCanvas) return showToast(t.snapshotFailed);
    const filename = `${activePack.id}-live2d-${Date.now()}.png`;
    const download = (href: string) => {
      const a = document.createElement('a');
      a.href = href;
      a.download = filename;
      a.click();
      showToast(t.toastSnapshotSaved);
    };
    const backdropUrl = visibleStageTheme
      ? visibleStageTheme.backgroundImageUrl
      : renderOptions.backgroundStyle === 'image' ? renderOptions.backgroundImageUrl : null;
    const guests = stageCast.guests;
    const solid = visibleStageTheme
      ? visibleStageTheme.backgroundCss?.startsWith('#') ? visibleStageTheme.backgroundCss : undefined
      : renderOptions.backgroundStyle === 'md3'
      ? findMd3Backdrop(renderOptions.backgroundColorId)?.color
      : renderOptions.backgroundStyle === 'chroma' ? '#00b140' : undefined;
    if (!solid && !backdropUrl && guests.length === 0) {
      download(dataUrl);
      return;
    }
    // Every actor canvas covers the whole stage at the same pixel size, so they stack 1:1.
    const compose = (backdrop: HTMLImageElement | null) => {
      const out = document.createElement('canvas');
      out.width = mainCanvas.width;
      out.height = mainCanvas.height;
      const ctx = out.getContext('2d');
      if (!ctx) return showToast(t.snapshotFailed);
      if (solid) {
        ctx.fillStyle = solid;
        ctx.fillRect(0, 0, out.width, out.height);
      }
      if (backdrop && backdrop.width > 0 && backdrop.height > 0) {
        const scale = Math.max(out.width / backdrop.width, out.height / backdrop.height);
        const w = backdrop.width * scale;
        const h = backdrop.height * scale;
        ctx.drawImage(backdrop, (out.width - w) / 2, (out.height - h) / 2, w, h);
      }
      const drawGuests = (front: boolean) => {
        for (const guest of guests) {
          if (guest.front !== front) continue;
          const el = stageRef.current?.querySelector<HTMLCanvasElement>(
            `canvas[data-stage-guest="${guest.key}"]`
          );
          if (el && el.width > 0 && el.height > 0) ctx.drawImage(el, 0, 0, out.width, out.height);
        }
      };
      drawGuests(false);
      ctx.drawImage(mainCanvas, 0, 0);
      drawGuests(true);
      download(out.toDataURL('image/png'));
    };
    if (!backdropUrl) {
      compose(null);
      return;
    }
    const backdrop = new Image();
    backdrop.crossOrigin = 'anonymous';
    backdrop.onload = () => compose(backdrop);
    backdrop.onerror = () => showToast(t.snapshotFailed);
    backdrop.src = backdropUrl;
  }, [
    activePack.id,
    visibleStageTheme,
    renderOptions.backgroundImageUrl,
    renderOptions.backgroundStyle,
    showToast,
    stageCast.guests,
    renderOptions.backgroundColorId,
    t.snapshotFailed,
    t.toastSnapshotSaved,
  ]);

  const handleExportRigJson = useCallback(() => {
    if (!manifest) return;
    const payload = {
      ...manifest,
      currentParams: liveParamsRef.current,
      physicsConfig,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePack.id}-live2d-rig.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t.toastExported);
  }, [activePack.id, liveParamsRef, manifest, physicsConfig, showToast, t.toastExported]);

  const lookFileRef = useRef<HTMLInputElement>(null);

  const handleExportLook = useCallback(() => {
    const json = serializePreset(captureHistorySnapshot('exported look'));
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${activePack.id}-look-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(t.toastLookExported);
  }, [activePack.id, captureHistorySnapshot, showToast, t.toastLookExported]);

  const handleImportLook = useCallback(() => {
    lookFileRef.current?.click();
  }, []);

  const handleLookFile = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      try {
        if (file.size > MAX_LOOK_BYTES) throw new Error('Oversized look');
        const rig = manifestRef.current;
        const look = parsePreset(await file.text());
        if (!rig || rig !== manifestRef.current) throw new Error('Rig not ready');
        const current = captureHistorySnapshot(t.importLook);
        const { preset, adapted } = fitLookToRig(look, current, PARAM_DEFINITIONS);
        pushHistory(t.importLook);
        applyHistorySnapshot(preset);
        showToast(adapted ? t.lookAdapted : t.toastLookImported, { canUndo: true });
      } catch {
        showToast(t.toastImportFailed);
      }
    },
    [applyHistorySnapshot, captureHistorySnapshot, pushHistory, showToast, t.importLook, t.lookAdapted, t.toastLookImported, t.toastImportFailed]
  );

  const [cubismExportBusy, setCubismExportBusy] = useState(false);
  const [cubismExportResult, setCubismExportResult] = useState<CubismExportSummary | null>(null);
  const cubismExportBusyRef = useRef(false);

  const handleExportCubism = useCallback(async () => {
    if (!manifest || cubismExportBusyRef.current) return;
    const copy = CUBISM_EXPORT_COPY[locale];
    cubismExportBusyRef.current = true;
    setCubismExportBusy(true);
    showToast(copy.working);
    try {
      // Loaded on demand: the PSD / ZIP encoders are only needed for this action.
      const { exportCubismPackage } = await import('./export/cubismExport');
      const result = await exportCubismPackage({ manifest, characterName: manifest.modelName, locale });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      setCubismExportResult({
        prompt: result.prompt,
        layerCount: result.layerCount,
        expressionCount: result.expressionCount,
      });
    } catch (err) {
      console.error('[cubism-export]', err);
      showToast(`${copy.failed}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      cubismExportBusyRef.current = false;
      setCubismExportBusy(false);
    }
  }, [locale, manifest, showToast]);

  const handleCloseCubismExport = useCallback(() => setCubismExportResult(null), []);

  const handleToggleInspector = useCallback(() => {
    setInspectorOpen((v) => !v);
  }, []);
  const handleToggleChrome = useCallback(() => {
    setRegionFeedbackOpen(false);
    setToast(null);
    setChromeHidden((v) => !v);
  }, []);
  const handleExitHoloCard = useCallback(() => {
    setHoloCardOpen(false);
    // Imported blobs are released when the card unmounts.
    setHoloCardSettings((prev) => ({
      ...prev, immersive: false, subjectMode: 'live2d',
      bgPreset: prev.bgPreset === 'custom' ? 'prism_cosmos' : prev.bgPreset,
    }));
  }, []);
  const handleToggleHoloCard = useCallback(() => {
    if (holoCardOpenRef.current) return handleExitHoloCard();
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
    setRegionFeedbackOpen(false);
    setMobileSheet(null);
    setHoloCardOpen(true);
  }, [handleExitHoloCard]);
  const handleToggleSarCard = useCallback(() => {
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
    setSarCardItem(undefined);
    setSarCardOpen((v) => !v);
  }, []);
  const handleOpenSarCard = useCallback((itemId?: string) => {
    setSarCardItem(itemId);
    setSarCardOpen(true);
  }, []);

  // SAR cards from packages loaded with ?pkg= (langcore.json `sarCards`); the card library inside the card page
  // shows them next to its own repos.
  const sarRemoteItems = useMemo(() => loadedPackages.flatMap((p) => p.sarCards ?? []), [loadedPackages]);
  const sarLinkPendingRef = useRef(initialQueryRef.current.sarCard);
  useEffect(() => {
    const slug = sarLinkPendingRef.current;
    if (!slug) return;
    const hit = sarRemoteItems.find((it) => it.source && itemSlug(it.source.file) === slug);
    if (!hit) return;
    sarLinkPendingRef.current = null;
    handleOpenSarCard(hit.id);
  }, [sarRemoteItems, handleOpenSarCard]);
  const handleCloseSarCard = useCallback(() => setSarCardOpen(false), []);
  const handleChangeHoloCardSettings = useCallback((patch: Partial<HoloCardSettings>) => {
    setHoloCardSettings((prev) => ({ ...prev, ...patch }));
  }, []);
  const backgroundFileRef = useRef<HTMLInputElement>(null);
  const backgroundObjectUrlRef = useRef<string | null>(null);

  const handlePickBackground = useCallback(() => {
    backgroundFileRef.current?.click();
  }, []);

  const handleBackgroundFile = useCallback(async (file: File | undefined) => {
    if (!file) return;
    const id = ++backgroundLoadRef.current;
    const url = URL.createObjectURL(file);
    const valid = await validateMedia(url, 'image');
    if (id !== backgroundLoadRef.current || !valid) {
      URL.revokeObjectURL(url);
      if (id === backgroundLoadRef.current) showToast(t.invalidBackground);
      return;
    }
    if (backgroundObjectUrlRef.current) URL.revokeObjectURL(backgroundObjectUrlRef.current);
    backgroundObjectUrlRef.current = url;
    pendingStageTheme.current = null;
    setActiveStageTheme(null);
    setRenderOptions((prev) => ({ ...prev, backgroundStyle: 'image', backgroundImageUrl: url }));
  }, [pendingStageTheme, showToast, t.invalidBackground]);

  useEffect(() => () => {
    ++backgroundLoadRef.current;
    if (backgroundObjectUrlRef.current) URL.revokeObjectURL(backgroundObjectUrlRef.current);
  }, []);

  // The background that was showing before the MD3 colour took over; "restore" goes back to it.
  const backgroundBeforeMd3Ref = useRef<RenderOptions['backgroundStyle']>('studio');

  const handleSelectMd3Background = useCallback((id: string) => {
    ++backgroundLoadRef.current;
    pendingStageTheme.current = null;
    const current = renderOptionsRef.current;
    if (current.backgroundStyle !== 'md3') backgroundBeforeMd3Ref.current = current.backgroundStyle;
    setRenderOptions((prev) => ({
      ...prev,
      backgroundStyle: 'md3',
      backgroundColorId: id,
    }));
  }, []);

  const handleRestoreBackground = useCallback(() => {
    ++backgroundLoadRef.current;
    setRenderOptions((prev) => {
      if (prev.backgroundStyle !== 'md3') return prev;
      const before = backgroundBeforeMd3Ref.current;
      return {
        ...prev,
        backgroundStyle: before === 'image' && !prev.backgroundImageUrl ? 'studio' : before,
      };
    });
  }, []);

  const handleOpenEditor = useCallback((tab: InspectorTab, parameter?: ParamDefinition) => {
    setChromeHidden(false);
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
    setRegionFeedbackOpen(false);
    if (isMobileRef.current) setMobileSheet(tab);
    else {
      setInspectorOpen(true);
      setInspectorTab(tab);
    }
    setParameterTarget(parameter ?? null);
  }, []);

  useEffect(() => {
    if (!parameterTarget) return;
    const frame = requestAnimationFrame(() => {
      const row = document.querySelector<HTMLElement>(`[data-parameter="${parameterTarget.id}"]`);
      // Only scroll the editor. Scrolling the full ancestor chain moves the iOS stage as well.
      const editor = row?.closest<HTMLElement>('.studio-scroll');
      if (row && editor) {
        const item = row.getBoundingClientRect();
        const panel = editor.getBoundingClientRect();
        editor.scrollTop += item.top - panel.top + (item.height - panel.height) / 2;
      }
      (row?.querySelector<HTMLInputElement>('input:enabled') ?? row)?.focus({ preventScroll: true });
      setParameterTarget(null);
    });
    return () => cancelAnimationFrame(frame);
  }, [parameterTarget]);

  const handleOpenCommandPalette = useCallback(() => setCommandPaletteOpen(true), []);
  const handleOpenQQ = useCallback(() => setContact('qq'), []);
  const handleOpenWeChat = useCallback(() => setContact('wechat'), []);
  const handleCloseCommandPalette = useCallback(() => setCommandPaletteOpen(false), []);
  const handleOpenShortcuts = useCallback(() => setShortcutsOpen(true), []);
  const handleCloseShortcuts = useCallback(() => setShortcutsOpen(false), []);
  const handleReplayTour = useCallback(() => {
    setMobileSheet(null);
    setCastPanelOpen(false);
    setAccessoryPanelOpen(false);
    setRegionFeedbackOpen(false);
    setHoloCardOpen(false);
    setChromeHidden(false);
    setTourOpen(true);
  }, []);
  const handleCloseTour = useCallback((markDone: boolean) => {
    setTourOpen(false);
    if (!markDone) return;
    try {
      window.localStorage.setItem(TOUR_DONE_KEY, '1');
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;

    const onWheel = (e: WheelEvent) => {
      const onAnnotation = e.target instanceof Element && e.target.closest('[data-feedback-canvas]');
      if (e.target !== canvasRef.current && (!onAnnotation || isMobileRef.current)) return;
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.07 : 0.93;
      const [fx, fy] = clientToClip(canvasRef.current ?? stage, e.clientX, e.clientY);
      setRenderOptions((prev) => zoomViewAt(prev, prev.zoom * factor, fx, fy));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  // Desktop drag pan (guarded strictly to canvas clicks so HUD buttons inside <main> never start drags)
  const handleStageMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0 || e.target !== canvasRef.current) return;
    isDraggingRef.current = true;
    dragStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: renderOptions.panX,
      panY: renderOptions.panY,
    };
  };

  const handleStageMouseMove = (e: React.MouseEvent) => {
    if (!isDraggingRef.current) return;
    const dx = ((e.clientX - dragStartRef.current.x) / window.innerWidth) * 2;
    const dy = -((e.clientY - dragStartRef.current.y) / window.innerHeight) * 2;
    setRenderOptions((prev) => ({
      ...prev,
      panX: clampPan(dragStartRef.current.panX + dx, prev.zoom),
      panY: clampPan(dragStartRef.current.panY + dy, prev.zoom),
    }));
  };

  const handleStageMouseUp = () => {
    isDraggingRef.current = false;
  };

  const handleStageDoubleClick = (e: React.MouseEvent) => {
    if (e.target !== canvasRef.current) return;
    handleResetView();
  };

  // Mobile native multi-touch gestures: 1-finger follow/pan, 2-finger pinch-zoom & pan, double-tap reset
  const handleStageTouchStart = (e: React.TouchEvent) => {
    if (e.target !== canvasRef.current) return;
    const g = touchGestureRef.current;
    if (e.touches.length === 1) {
      const touch = e.touches[0];
      const now = Date.now();
      if (now - g.lastTapTime < 280 && Math.hypot(touch.clientX - g.startX, touch.clientY - g.startY) < 24) {
        handleResetView();
        g.lastTapTime = 0;
        g.mode = 'none';
        return;
      }
      g.lastTapTime = now;
      g.mode = 'single';
      g.startX = touch.clientX;
      g.startY = touch.clientY;
      g.startPanX = renderOptionsRef.current.panX;
      g.startPanY = renderOptionsRef.current.panY;

      if (trackingModeRef.current === 'cursor') {
        const nx = (touch.clientX / window.innerWidth) * 2 - 1;
        const ny = -((touch.clientY / window.innerHeight) * 2 - 1);
        cursorTargetRef.current = {
          x: Math.max(-1, Math.min(1, nx)),
          y: Math.max(-1, Math.min(1, ny)),
        };
      }
    } else if (e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      g.lastTapTime = 0;
      g.mode = 'pinch';
      g.startDist = Math.max(10, dist);
      g.startZoom = renderOptionsRef.current.zoom;
      g.startX = (t0.clientX + t1.clientX) * 0.5;
      g.startY = (t0.clientY + t1.clientY) * 0.5;
      g.startPanX = renderOptionsRef.current.panX;
      g.startPanY = renderOptionsRef.current.panY;
    }
  };

  const handleStageTouchMove = (e: React.TouchEvent) => {
    const g = touchGestureRef.current;
    if (g.mode === 'single' && e.touches.length === 1) {
      const touch = e.touches[0];
      if (Math.hypot(touch.clientX - g.startX, touch.clientY - g.startY) > 12) g.lastTapTime = 0;
      if (trackingModeRef.current === 'cursor') {
        const nx = (touch.clientX / window.innerWidth) * 2 - 1;
        const ny = -((touch.clientY / window.innerHeight) * 2 - 1);
        cursorTargetRef.current = {
          x: Math.max(-1, Math.min(1, nx)),
          y: Math.max(-1, Math.min(1, ny)),
        };
      } else {
        const dx = ((touch.clientX - g.startX) / (canvasRef.current?.clientWidth || window.innerWidth)) * 2;
        const dy = -((touch.clientY - g.startY) / window.innerHeight) * 2;
        setRenderOptions((prev) => ({
          ...prev,
          panX: clampPan(g.startPanX + dx, prev.zoom),
          panY: clampPan(g.startPanY + dy, prev.zoom),
        }));
      }
    } else if (g.mode === 'pinch' && e.touches.length === 2) {
      const [t0, t1] = [e.touches[0], e.touches[1]];
      const dist = Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY);
      const midX = (t0.clientX + t1.clientX) * 0.5;
      const midY = (t0.clientY + t1.clientY) * 0.5;
      const nextZoom = clampZoom(g.startZoom * (dist / g.startDist));
      const k = nextZoom / g.startZoom;
      // Keep the model point that was under the fingers at gesture start under their midpoint now.
      const [sx, sy] = clientToClip(canvasRef.current, g.startX, g.startY);
      const [mx, my] = clientToClip(canvasRef.current, midX, midY);
      setRenderOptions((prev) => ({
        ...prev,
        zoom: nextZoom,
        panX: clampPan(mx - (sx - g.startPanX) * k, nextZoom),
        panY: clampPan(my - (sy - g.startPanY) * k, nextZoom),
      }));
    }
  };

  const handleStageTouchEnd = (e: React.TouchEvent) => {
    if (e.touches.length === 0) {
      touchGestureRef.current.mode = 'none';
    }
  };

  const stageCopy = STAGE_COPY[locale];
  const handleChangeCast = useCallback((updater: (prev: StageCast) => StageCast) => {
    setStageCast(updater);
  }, []);
  const handleToggleCastPanel = useCallback(() => {
    setMobileSheet(null);
    setAccessoryPanelOpen(false);
    setCastPanelOpen((v) => !v);
  }, []);
  const handleCloseCastPanel = useCallback(() => setCastPanelOpen(false), []);
  const handleToggleAccessoryPanel = useCallback(() => {
    setMobileSheet(null);
    setCastPanelOpen(false);
    setAccessoryPanelOpen((v) => !v);
  }, []);
  const handleCloseAccessoryPanel = useCallback(() => setAccessoryPanelOpen(false), []);
  const handleChangeWornAccessories = useCallback(
    (updater: (prev: WornAccessory[]) => WornAccessory[]) => setWornAccessories(updater),
    []
  );
  const handleGuestLoadError = useCallback((key: string, id: CharacterId) => {
    const pack = findCharacterPack(id);
    const name = pack ? resolvePackCopy(pack, locale).name : id;
    showToast(stageCopy.guestLoadFailed.replace('{msg}', name));
    setGuestFailures((prev) => new Set([...prev, key]));
  }, [locale, showToast, stageCopy.guestLoadFailed]);
  const handleRetryGuest = useCallback((key: string) => {
    setGuestFailures((prev) => {
      const next = new Set(prev);
      next.delete(key);
      return next;
    });
    setGuestRetries((prev) => ({ ...prev, [key]: (prev[key] ?? 0) + 1 }));
  }, []);
  // Overlays that map screen points onto the main model (region feedback) need the main
  // actor's own view, not the stage-level zoom / pan.
  const mainActorView = useMemo<RenderOptions>(
    () =>
      stageCast.guests.length === 0
        ? renderOptions
        : applyActorView(renderOptions, stageCast.main, { ...renderOptions }),
    [renderOptions, stageCast.guests.length, stageCast.main]
  );

  const customBackgroundUrl =
    renderOptions.backgroundStyle === 'image' ? renderOptions.backgroundImageUrl : null;
  const md3Backdrop =
    renderOptions.backgroundStyle === 'md3'
      ? findMd3Backdrop(renderOptions.backgroundColorId)
      : null;

  const stageBgClass = isObsMode
    ? ''
    : activeStageTheme
      ? ''
      : renderOptions.backgroundStyle === 'transparent'
        ? 'checker-backdrop'
        : renderOptions.backgroundStyle === 'studio'
          ? 'studio-stage-grid'
          : '';

  const stageBgStyle: React.CSSProperties = isObsMode
    ? { background: 'transparent' }
    : md3Backdrop ? { background: md3Backdrop.color }
    : activeStageTheme?.backgroundImageUrl
      ? {
          backgroundColor: '#10141c',
          backgroundImage: `url("${activeStageTheme.backgroundImageUrl}")`,
          backgroundSize: 'cover',
          backgroundPosition: 'center',
          backgroundRepeat: 'no-repeat',
        }
      : activeStageTheme?.backgroundCss
        ? { background: activeStageTheme.backgroundCss }
        : customBackgroundUrl
          ? {
              backgroundColor: '#10141c',
              backgroundImage: `url("${customBackgroundUrl}")`,
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              backgroundRepeat: 'no-repeat',
            }
          : renderOptions.backgroundStyle === 'dark'
            ? { background: 'radial-gradient(circle at 50% 40%, #17223a 0%, #090d16 100%)' }
            : renderOptions.backgroundStyle === 'chroma'
              ? { background: '#00b140' }
              : {};

  const miniStageAvailable = shouldShowMiniStageButton({
    petBridgeAvailable: petStatus.available,
    petBridgeChecked,
    isMobile,
    pipSupported,
  });

  // Auto-start webcam face tracking in OBS mode only when explicitly requested via
  // ?obs=1&mode=webcam&source=webcam AND no Studio tab is actively mirroring to OBS.
  useEffect(() => {
    if (
      isObsMode &&
      obsBridgeChecked &&
      !obsStudioConnected &&
      initialQueryRef.current.explicitWebcam
    ) {
      void startWebcam();
    }
  }, [initialQueryRef, isObsMode, obsBridgeChecked, obsStudioConnected, startWebcam]);

  // Non-modal side panels leave the canvas usable, but yield to other tools.
  useEffect(() => {
    if (!castPanelOpen && !accessoryPanelOpen) return;
    const dismiss = (e: PointerEvent) => {
      if (!(e.target instanceof Element) || e.target.closest(
        '[data-stage-cast-panel], [data-extension-hub], [data-stage-cast-toggle], [data-accessory-library-toggle], dialog, [aria-modal="true"], canvas, .studio-toast'
      )) return;
      setCastPanelOpen(false);
      setAccessoryPanelOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [accessoryPanelOpen, castPanelOpen]);

  // Global keyboard-first studio shortcuts
  useEffect(() => {
    if (isObsMode || sarCardOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || e.keyCode === 229 || e.defaultPrevented) return;
      if (privacyConfirmOpen) {
        if (e.key === 'Escape') {
          e.preventDefault();
          setPrivacyConfirmOpen(false);
        }
        return;
      }
      if (mobileFeedback) return;
      if (shortcutsOpen && e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(false);
        return;
      }
      if (e.key === 'Escape' && (commandPaletteOpen || shortcutsOpen)) {
        setCommandPaletteOpen(false);
        setShortcutsOpen(false);
        return;
      }
      if (!commandPaletteOpen && !shortcutsOpen && document.querySelector('dialog[open], [aria-modal="true"]')) return;
      const mod = e.metaKey || e.ctrlKey;
      if (holoCardOpenRef.current) return;
      if (mod && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShortcutsOpen(false);
        setChromeHidden(false);
        setCommandPaletteOpen((v) => !v);
        return;
      }
      if (commandPaletteOpen || shortcutsOpen) return;
      if (e.key === 'Escape') {
        if (chromeHidden) {
          setChromeHidden(false);
        } else if (castPanelOpen || accessoryPanelOpen) {
          const trigger = castPanelOpen ? '[data-stage-cast-toggle]' : '[data-accessory-library-toggle]';
          setCastPanelOpen(false);
          setAccessoryPanelOpen(false);
          document.querySelector<HTMLElement>(trigger + ', .studio-more')?.focus({ preventScroll: true });
        } else if (mobileSheet) {
          setMobileSheet(null);
        }
        return;
      }
      if (e.target instanceof Element && e.target.closest('textarea, input:not([type=range]), select, [contenteditable=true]')) return;
      if (mod && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
        return;
      }
      if (mod || e.altKey) return;
      if (e.key === ' ' && e.target instanceof Element && e.target.closest('button, [role="button"], a, summary, input')) return;

      const lower = e.key.toLowerCase();
      if (e.key === '?') {
        e.preventDefault();
        setShortcutsOpen(true);
      } else if (lower === 'm' && CHARACTER_PACKS.length > 1) {
        e.preventDefault();
        handleSelectCharacter(getNextCharacterId(targetCharacterId));
      } else if (lower === 'r' && !e.repeat) {
        e.preventDefault();
        handleResetParams();
      } else if (lower === 'w') {
        e.preventDefault();
        setRenderOptions((p) => ({ ...p, showMeshWireframe: !p.showMeshWireframe }));
      } else if (lower === 'd') {
        e.preventDefault();
        handleToggleTheme();
      } else if (lower === 'i') {
        e.preventDefault();
        if (isMobileRef.current) setMobileSheet((sheet) => sheet === 'params' ? null : 'params');
        else handleToggleInspector();
      } else if (lower === 'h') {
        e.preventDefault();
        handleToggleChrome();
      } else if (lower === 'a' && outfitAccessoryIds.length > 0) {
        e.preventDefault();
        handleToggleOutfitAccessories();
      } else if (e.key === '0') {
        e.preventDefault();
        handleResetView();
      } else if (e.key === ' ') {
        e.preventDefault();
        if (!e.repeat) handleChangeMode(trackingModeRef.current === 'demo' ? 'cursor' : 'demo');
      } else {
        const idx = parseInt(e.key, 10);
        if (idx >= 1 && idx <= EXPRESSION_PRESETS.length) {
          handleSelectExpression(EXPRESSION_PRESETS[idx - 1].id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    commandPaletteOpen,
    chromeHidden,
    mobileFeedback,
    castPanelOpen,
    accessoryPanelOpen,
    mobileSheet,
    handleChangeMode,
    handleRedo,
    handleResetParams,
    handleResetView,
    handleSelectCharacter,
    handleSelectExpression,
    handleToggleChrome,
    handleToggleInspector,
    handleToggleOutfitAccessories,
    handleToggleTheme,
    handleUndo,
    isObsMode,
    outfitAccessoryIds.length,
    privacyConfirmOpen,
    sarCardOpen,
    shortcutsOpen,
    targetCharacterId,
  ]);

  const desktopChromeOff = chromeHidden || (holoCardOpen && holoCardSettings.immersive);
  const mobileChromeOff = chromeHidden || mobileFeedback;
  const canGiveFeedback = !miniStageOpen && !petStatus.open && !holoCardOpen;
  const weChatButton = (
    <button type="button" className="wechat-contact md3-interactive" onClick={handleOpenWeChat}
      aria-haspopup="dialog" data-tooltip={t.weChatTitle} aria-label={`${t.weChatLabel} · WeChat`}>
      {t.weChatLabel}
    </button>
  );
  const quickActions = (
    <StudioQuickActions
      onSource={() => setSourceOpen(true)}
      onSearch={handleOpenCommandPalette}
      onOpenGroup={handleOpenQQ}
      onFeedback={canGiveFeedback ? (regionFeedbackOpen ? closeRegionFeedback : openFeedback) : undefined}
      feedbackLabel={REGION_FEEDBACK_COPY[locale].button}
      feedbackOpen={regionFeedbackOpen}
      feedbackCount={regionFeedbackCount}
    />
  );
  return (
    <div
      className={
        safariBleed.active
          ? 'relative w-full select-none'
          : 'fixed inset-0 overflow-hidden select-none'
      }
      style={safariBleed.active ? { height: safariBleed.bandH } : undefined}
    >
      {/* Preserve the camera stream while the card editor replaces the tracking panel. */}
      {(isObsMode || holoCardOpen) && (
        <video
          ref={videoRef}
          playsInline
          autoPlay
          muted
          className="fixed w-px h-px opacity-0 pointer-events-none"
        />
      )}

      {/* Desktop Chrome (>= 1024px) */}
      {!isObsMode && !isMobile && (
        <div inert={desktopChromeOff} aria-hidden={desktopChromeOff} className={desktopChromeOff ? 'chrome-off' : 'contents'}>
        <>
          <TopToolbar
            quickActions={quickActions}
            weChatButton={weChatButton}
            activeCharacterId={activePack.id}
            onSelectCharacter={handleSelectCharacter}
            characterLoading={isSwitchingCharacter}
            onOpenTools={handleOpenTools}
            backgroundStyle={renderOptions.backgroundStyle}
            stageThemeLabel={stageThemeLabel}
            hasCustomBackground={Boolean(renderOptions.backgroundImageUrl)}
            md3Backdrop={md3Backdrop}
            onSelectMd3Background={handleSelectMd3Background}
            onRestoreBackground={handleRestoreBackground}
            castOpen={castPanelOpen}
            castCount={stageCast.guests.length + 1}
            onToggleCast={handleToggleCastPanel}
            accessoryOpen={accessoryPanelOpen}
            accessoryCount={wornAccessories.length}
            onToggleAccessories={handleToggleAccessoryPanel}
            onUploadBackground={handlePickBackground}
            onChangeRenderOptions={handleChangeRenderOptions}
            musicChoice={musicChoice}
            hasCustomMusic={Boolean(customMusicUrl)}
            onChangeMusic={handleChangeMusic}
            onUploadMusic={handlePickMusic}
            onSnapshot={handleSnapshot}
            onCopyShareUrl={handleCopyShareUrl}
            holoCardOpen={holoCardOpen}
            onToggleHoloCard={handleToggleHoloCard}
            sarCardOpen={sarCardOpen}
            onToggleSarCard={handleToggleSarCard}
            petBridgeAvailable={petStatus.available}
            petOpen={petStatus.open}
            petBusy={petBusy}
            onTogglePet={() => void handleTogglePet()}
            miniStageAvailable={miniStageAvailable}
            miniStageOpen={miniStageOpen}
            miniStageBusy={miniStageBusy}
            onToggleMiniStage={() => void handleToggleMiniStage()}
          />

          {!holoCardOpen && (
            <>
              <TrackingDock
                activeExpressionId={activeExpressionId}
                onSelectExpression={handleSelectExpression}
                activeVowelId={activeVowelId}
                onSelectVowel={handleSelectVowel}
                characterProps={activePack.props}
                partStates={partStates}
                onToggleProp={handleToggleProp}
                onToggleAllProps={handleToggleAllProps}
                outfitAccessoryIds={outfitAccessoryIds}
                onToggleOutfitAccessories={handleToggleOutfitAccessories}
                trackingConfig={trackingConfig}
                onChangeTrackingConfig={handleChangeTrackingConfig}
                telemetry={telemetry}
                webcamActive={webcamActive}
                cameraStarting={cameraStarting}
                onToggleCamera={handleToggleCamera}
                onCalibrate={handleCalibrate}
                onToggleAudioLipSync={() => void handleToggleAudioLipSync()}
                audioActive={petStatus.open ? petStatus.audioActive : audioActive}
                audioStarting={audioStarting}
                videoRef={videoRef}
                overlayCanvasRef={overlayCanvasRef}
                trackingSource={trackingSource}
                onChangeTrackingSource={handleChangeTrackingSource}
                iphoneBridgeAvailable={iphoneBridgeAvailable}
                iphoneStatus={iphoneStatus}
                iphoneIpInput={iphoneIpInput}
                onChangeIphoneIpInput={setIphoneIpInput}
                iphonePortInput={iphonePortInput}
                onChangeIphonePortInput={setIphonePortInput}
                iphoneConnecting={iphoneConnecting}
                onToggleIphoneConnect={() => void handleToggleIphoneConnect()}
                onCopyObsUrl={handleCopyObsUrl}
                obsBridgeStatus={obsBridgeStatus}
                obsLockView={obsLockView}
                onToggleObsLockView={handleToggleObsLockView}
              />

              <InspectorPanel
                revealGroup={parameterTarget?.group}
                open={inspectorOpen}
                onToggleOpen={handleToggleInspector}
                tab={inspectorTab}
                onChangeTab={setInspectorTab}
                capabilities={capabilities}
                head9AxisEnabled={renderOptions.head9AxisEnabled ?? true}
                onToggleHead9Axis={handleToggleHead9Axis}
                params={uiParams}
                onChangeParam={handleChangeParam}
                onChangeHead={trackingMode === 'manual' ? handleChangeHead : undefined}
                onResetParamGroup={handleResetParamGroup}
                manifest={manifest}
                partStates={partStates}
                onChangePartState={handleChangePartState}
                onTogglePartGroup={handleTogglePartGroup}
                onResetParts={handleResetParts}
                physicsConfig={physicsConfig}
                onChangePhysics={handleChangePhysics}
                onResetPhysics={handleResetPhysics}
                onExportRigJson={handleExportRigJson}
                onExportCubism={handleExportCubism}
                cubismExportBusy={cubismExportBusy}
              />

              <WorkshopShelf placement="desktop" />
            </>
          )}
        </>
        </div>
      )}

      {/* Mobile & Compact Tablet Chrome (< 1024px) */}
      {!isObsMode && isMobile && !holoCardOpen && (
        <div inert={mobileChromeOff} aria-hidden={mobileChromeOff} className={mobileChromeOff ? 'chrome-off' : 'contents'}>
        <MobileStudioChrome
          quickActions={quickActions}
          weChatButton={weChatButton}
          revealGroup={parameterTarget?.group}
          activeCharacterId={activePack.id}
          onSelectCharacter={handleSelectCharacter}
          characterLoading={isSwitchingCharacter}
          capabilities={capabilities}
          head9AxisEnabled={renderOptions.head9AxisEnabled ?? true}
          onToggleHead9Axis={handleToggleHead9Axis}
          characterProps={activePack.props}
          onToggleProp={handleToggleProp}
          onToggleAllProps={handleToggleAllProps}
          outfitAccessoryIds={outfitAccessoryIds}
          onToggleOutfitAccessories={handleToggleOutfitAccessories}
          auxiliaryOpen={castPanelOpen || accessoryPanelOpen}
          activeSheet={mobileSheet}
          onChangeSheet={setMobileSheet}
          trackingMode={trackingMode}
          onChangeMode={handleChangeMode}
          gyroActive={gyroActive}
          onResetView={handleResetView}
          onOpenTools={handleOpenTools}
          holoCardOpen={holoCardOpen}
          onToggleHoloCard={handleToggleHoloCard}
          sarCardOpen={sarCardOpen}
          onToggleSarCard={handleToggleSarCard}
          activeExpressionId={activeExpressionId}
          onSelectExpression={handleSelectExpression}
          activeVowelId={activeVowelId}
          onSelectVowel={handleSelectVowel}
          trackingConfig={trackingConfig}
          onChangeTrackingConfig={handleChangeTrackingConfig}
          telemetry={telemetry}
          webcamActive={webcamActive}
          cameraStarting={cameraStarting}
          onToggleCamera={handleToggleCamera}
          onCalibrate={handleCalibrate}
          onToggleAudioLipSync={() => void handleToggleAudioLipSync()}
          audioActive={petStatus.open ? petStatus.audioActive : audioActive}
          audioStarting={audioStarting}
          videoRef={videoRef}
          overlayCanvasRef={overlayCanvasRef}
          params={uiParams}
          onChangeParam={handleChangeParam}
          onChangeHead={trackingMode === 'manual' ? handleChangeHead : undefined}
          onResetParams={handleResetParams}
          onResetParts={handleResetParts}
          onTogglePartGroup={handleTogglePartGroup}
          onResetPhysics={handleResetPhysics}
          canUndo={historyMeta.canUndo}
          canRedo={historyMeta.canRedo}
          onUndo={handleUndo}
          onRedo={handleRedo}
          manifest={manifest}
          partStates={partStates}
          onChangePartState={handleChangePartState}
          physicsConfig={physicsConfig}
          onChangePhysics={handleChangePhysics}
          onExportRigJson={handleExportRigJson}
          onExportCubism={handleExportCubism}
          cubismExportBusy={cubismExportBusy}
        />
        </div>
      )}

      {/* Full-Bleed Live2D WebGL2 Stage (Mouse + Multi-Touch Pinch/Pan/Follow) */}
      <main
        data-tour="stage"
        data-mobile-feedback={mobileFeedback || undefined}
        data-mobile-sheet={isMobile && !chromeHidden && (mobileSheet || castPanelOpen || accessoryPanelOpen) ? true : undefined}
        ref={stageRef}
        className={`${safariBleed.active ? 'absolute inset-0' : 'fixed inset-0'} z-0 flex items-center justify-center touch-none cursor-grab active:cursor-grabbing ${stageBgClass}`}
        style={stageBgStyle}
        onMouseDown={handleStageMouseDown}
        onMouseMove={handleStageMouseMove}
        onMouseUp={handleStageMouseUp}
        onMouseLeave={handleStageMouseUp}
        onDoubleClick={handleStageDoubleClick}
        onTouchStart={handleStageTouchStart}
        onTouchMove={handleStageTouchMove}
        onTouchEnd={handleStageTouchEnd}
        onTouchCancel={handleStageTouchEnd}
      >
        {stageCast.guests.map((guest) => (
          <GuestActorCanvas
            key={`${guest.key}:${guestRetries[guest.key] ?? 0}`}
            actor={guest}
            registry={guestRuntimesRef.current}
            hidden={petStatus.open || miniStageOpen || holoCardOpen || mobileFeedback}
            onError={handleGuestLoadError}
          />
        ))}
        <canvas
          ref={canvasRef}
          className={`w-full h-full block relative z-10 stage-canvas-transition ${
            petStatus.open || miniStageOpen || holoCardOpen ? 'opacity-0 pointer-events-none' : ''
          }`}
          style={{
            opacity:
              petStatus.open || miniStageOpen || holoCardOpen
                ? 0
                : isSwitchingCharacter
                  ? 0.65
                  : 1,
            transform: isSwitchingCharacter ? 'scale(0.985)' : 'scale(1)',
          }}
        />

        {holoCardOpen && !isObsMode && !petStatus.open && !miniStageOpen && (
          <Suspense fallback={null}>
            <LazyHoloCardStage
              characterName={activeCopy.name}
              characterSubtitle={activeCopy.tagline}
              characterId={activePack.id}
              characterLoading={isSwitchingCharacter}
              settings={holoCardSettings}
              isMobile={isMobile}
              chromeHidden={chromeHidden}
              renderHookRef={holoCardRenderRef}
              live2dCanvasRef={canvasRef}
              onChangeSettings={handleChangeHoloCardSettings}
              onShare={handleCopyShareUrl}
              onExit={handleExitHoloCard}
              onToast={showToast}
            />
          </Suspense>
        )}

        {sarCardOpen && !isObsMode && (
          <Suspense fallback={null}>
            <LazySarCardStage
              key={sarCardItem ?? 'new'}
              openItemId={sarCardItem}
              remoteItems={sarRemoteItems}
              head9AxisEnabled={renderOptions.head9AxisEnabled ?? true}
              onClose={handleCloseSarCard}
            />
          </Suspense>
        )}

        {!petStatus.open && !isObsMode && miniStageOpen && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
            className="absolute z-20 w-[372px] max-w-[90vw] rounded-[24px] hig-material-elevated p-6 flex flex-col items-center text-center gap-4"
          >
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{
                background: 'var(--md-sys-color-primary-container)',
                color: 'var(--md-sys-color-on-primary-container)',
              }}
            >
              <PictureInPicture2 className="w-6 h-6" />
            </div>

            <div className="flex flex-col gap-1.5">
              <h2 className="text-[16px] font-semibold text-[var(--md-sys-color-on-surface)]">
                {t.miniStageStageTitle}
              </h2>
              <p className="text-[12.5px] leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                {t.miniStageStageDesc}
              </p>
              <p
                className="text-[11.5px] leading-relaxed rounded-xl px-3 py-2 mt-1"
                style={{
                  background: 'var(--md-sys-color-surface-container)',
                  color: 'var(--md-sys-color-on-surface-variant)',
                }}
              >
                {t.miniStageLimitNote}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span
                className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                style={{
                  background: 'var(--md-sys-color-secondary-container)',
                  color: 'var(--md-sys-color-on-secondary-container)',
                }}
              >
                {activeCopy.name}
              </span>
              {trackingMode === 'webcam' && telemetry.active && (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    background: 'var(--md-sys-color-tertiary-container)',
                    color: 'var(--md-sys-color-on-tertiary-container)',
                  }}
                >
                  {t.liveTracking}
                </span>
              )}
            </div>

            <div className="w-full pt-1">
              <button
                type="button"
                onClick={handleRecallMiniStage}
                className="md3-interactive w-full h-9 rounded-full text-[13px] font-medium cursor-pointer"
                style={{
                  background: 'var(--md-sys-color-primary)',
                  color: 'var(--md-sys-color-on-primary)',
                }}
              >
                {t.miniStageRecall}
              </button>
            </div>
          </div>
        )}

        {!isObsMode && !petStatus.open && (
          <RegionFeedback
            active={regionFeedbackOpen && !chromeHidden}
            onClose={closeRegionFeedback}
            canvasRef={canvasRef}
            manifest={manifest}
            view={mobileFeedbackView ?? mainActorView}
            mobile={isMobile}
            getParams={() => liveParamsRef.current}
            characterName={activeCopy.name}
            locale={locale}
            onToast={showToast}
            onCountChange={setRegionFeedbackCount}
          />
        )}

        {petStatus.open && !isObsMode && (
          <div
            onMouseDown={(e) => e.stopPropagation()}
            className="absolute z-20 w-[360px] max-w-[90vw] rounded-[24px] hig-material-elevated p-6 flex flex-col items-center text-center gap-4"
          >
            <div
              className="w-12 h-12 rounded-2xl flex items-center justify-center"
              style={{
                background: 'var(--md-sys-color-primary-container)',
                color: 'var(--md-sys-color-on-primary-container)',
              }}
            >
              <PictureInPicture2 className="w-6 h-6" />
            </div>

            <div className="flex flex-col gap-1.5">
              <h2 className="text-[16px] font-semibold text-[var(--md-sys-color-on-surface)]">
                {t.petStageTitle}
              </h2>
              <p className="text-[12.5px] leading-relaxed text-[var(--md-sys-color-on-surface-variant)]">
                {t.petStageDesc}
              </p>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-1.5">
              <span
                className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                style={{
                  background: 'var(--md-sys-color-secondary-container)',
                  color: 'var(--md-sys-color-on-secondary-container)',
                }}
              >
                {activeCopy.name}
              </span>
              {petStatus.webcamActive && (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    background: 'var(--md-sys-color-tertiary-container)',
                    color: 'var(--md-sys-color-on-tertiary-container)',
                  }}
                >
                  {t.petTrackingActive}
                </span>
              )}
              {petStatus.clickThroughLocked && (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    background: 'var(--md-sys-color-surface-container-highest)',
                    color: 'var(--md-sys-color-on-surface)',
                  }}
                >
                  {t.petLockedBadge}
                </span>
              )}
              {!petStatus.visible && (
                <span
                  className="px-2.5 py-0.5 rounded-full text-[11px] font-medium"
                  style={{
                    background: 'var(--md-sys-color-error-container)',
                    color: 'var(--md-sys-color-on-error-container)',
                  }}
                >
                  {t.petHiddenBadge}
                </span>
              )}
            </div>

            <div className="w-full flex flex-col gap-2 pt-1">
              <button
                type="button"
                disabled={petBusy}
                onClick={() => void handleTogglePet()}
                className="md3-interactive w-full h-9 rounded-full text-[13px] font-medium cursor-pointer disabled:opacity-60"
                style={{
                  background: 'var(--md-sys-color-primary)',
                  color: 'var(--md-sys-color-on-primary)',
                }}
              >
                {t.petRecall}
              </button>

              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePetCommand('toggle-visible')}
                  className="md3-interactive h-8 px-2 rounded-full text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-on-surface)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  {petStatus.visible ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                  <span className="truncate">{petStatus.visible ? t.petHide : t.petShow}</span>
                </button>

                <button
                  type="button"
                  onClick={() => void handlePetCommand('toggle-lock')}
                  className="md3-interactive h-8 px-2 rounded-full text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  style={{
                    background: petStatus.clickThroughLocked
                      ? 'var(--md-sys-color-secondary-container)'
                      : 'var(--md-sys-color-surface-container)',
                    color: petStatus.clickThroughLocked
                      ? 'var(--md-sys-color-on-secondary-container)'
                      : 'var(--md-sys-color-on-surface)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  {petStatus.clickThroughLocked ? (
                    <Unlock className="w-3.5 h-3.5" />
                  ) : (
                    <Lock className="w-3.5 h-3.5" />
                  )}
                  <span className="truncate">
                    {petStatus.clickThroughLocked ? t.petUnlock : t.petLock}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => void handlePetCommand('reset-bounds')}
                  className="md3-interactive h-8 px-2 rounded-full text-[11.5px] font-medium flex items-center justify-center gap-1 cursor-pointer"
                  style={{
                    background: 'var(--md-sys-color-surface-container)',
                    color: 'var(--md-sys-color-on-surface)',
                    border: '1px solid var(--md-sys-color-outline-variant)',
                  }}
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span className="truncate">{t.reset}</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {isInitialLoading && (
          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 pointer-events-none">
            <div className="w-10 h-10 rounded-full border-[3px] border-[var(--md-sys-color-primary)] border-t-transparent animate-spin" />
            <p className="text-[13px] font-medium text-[var(--md-sys-color-on-surface-variant)]">
              {t.loadingModel}
            </p>
          </div>
        )}

        {loadError && (
          <div
            role="alert"
            className="studio-load-error absolute z-20 max-w-[min(360px,90vw)] px-4 py-3 rounded-[16px] text-[13px] font-medium [overflow-wrap:anywhere]"
            style={{
              background: 'var(--md-sys-color-error-container)',
              color: 'var(--md-sys-color-on-error-container)',
            }}
          >
            {rendererRef.current ? (
              <>
                <p className="font-semibold">{t.loadFailed} · {resolvePackCopy(requestedPack, locale).name}</p>
                {!isObsMode && <p className="mt-1">{t.loadRecovery}</p>}
              </>
            ) : <p>{t.webglRecovery}</p>}
            {!isObsMode && selection.canReturn && activePack.id === shownCharacterId && (
              <button type="button" className="md3-interactive mt-2 mr-2 min-h-11 px-3 rounded-full cursor-pointer underline"
                onClick={() => handleSelectCharacter(activePack.id)}>
                {t.backToCharacter.replace('{name}', activeCopy.name)}
              </button>
            )}
            {!isObsMode && (
              <button type="button" className="md3-interactive mt-2 min-h-11 px-4 rounded-full cursor-pointer bg-[var(--md-sys-color-surface)] text-[var(--md-sys-color-primary)]"
                onClick={retryCharacterLoad}>
                {t.retry}
              </button>
            )}
            <details className="text-xs mt-1 max-h-[24dvh] overflow-auto">
              <summary className="cursor-pointer py-1">{t.errorDetails}</summary>
              {loadError}
            </details>
          </div>
        )}

        {/* Desktop Floating Bottom Stage HUD Pill */}
        {!isObsMode && !isMobile && !holoCardOpen && (
          <div
            data-tour="hud"
            inert={chromeHidden}
            aria-hidden={chromeHidden}
            className={`desktop-hud fixed bottom-4 left-1/2 -translate-x-1/2 z-20 flex items-center gap-2 ${
              chromeHidden ? 'chrome-off' : ''
            }`}
          >
          <DesktopModeCapsule
            trackingMode={trackingMode}
            onChangeMode={handleChangeMode}
            faceDetected={telemetry.faceDetected}
            gyroActive={gyroActive}
          />
          <div className="studio-hud-tools h-10 px-2 rounded-full hig-material flex items-center gap-1">
            <button
              type="button"
              onClick={handleUndo}
              disabled={!historyMeta.canUndo}
              className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-default hover:bg-black/5 dark:hover:bg-white/10"
              data-tooltip={`${t.undo} (⌘Z)`}
              aria-label={t.undo}
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleRedo}
              disabled={!historyMeta.canRedo}
              className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer disabled:opacity-35 disabled:cursor-default hover:bg-black/5 dark:hover:bg-white/10"
              data-tooltip={`${t.redo} (⌘⇧Z)`}
              aria-label={t.redo}
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 mx-0.5" style={{ background: 'var(--hig-separator)' }} />

            <button
              type="button"
              onClick={() =>
                setRenderOptions((p) => zoomView(p, p.zoom / ZOOM_BUTTON_STEP))
              }
              className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              data-tooltip={t.zoomOut}
              aria-label={t.zoomOut}
            >
              <ZoomOut className="w-3.5 h-3.5" />
            </button>

            <span className="font-mono-num text-[11px] font-semibold w-11 text-center">
              {Math.round(renderOptions.zoom * 100)}%
            </span>

            <button
              type="button"
              onClick={() =>
                setRenderOptions((p) => zoomView(p, p.zoom * ZOOM_BUTTON_STEP))
              }
              className="md3-interactive w-7 h-7 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              data-tooltip={t.zoomIn}
              aria-label={t.zoomIn}
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <div className="w-px h-4 mx-0.5" style={{ background: 'var(--hig-separator)' }} />

            <button
              type="button"
              onClick={handleResetView}
              aria-label={t.recenter}
              className="hud-recenter md3-interactive px-2 h-7 rounded-full text-[11px] font-medium flex items-center gap-1 cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
              data-tooltip={`${t.recenter} (0)`}
            >
              <Maximize2 className="w-3 h-3" />
              <span>{t.recenter}</span>
            </button>

            {onlineLabel && (
              <>
                <div className="desktop-online w-px h-4 mx-0.5" style={{ background: 'var(--hig-separator)' }} />
                <div className="desktop-online flex items-center gap-1.5 px-2 text-[11px] font-mono-num text-[var(--md-sys-color-on-surface-variant)]">
                  <span className="w-2 h-2 rounded-full" style={{ background: '#49C936' }} />
                  <span>{onlineLabel}</span>
                </div>
              </>
            )}
          </div>
          </div>
        )}
      </main>

      {!isObsMode && !chromeHidden && !petStatus.open && !holoCardOpen && (
        <StageCastPanel
          open={castPanelOpen}
          onClose={handleCloseCastPanel}
          cast={stageCast}
          mainCharacterId={activePack.id}
          onChangeCast={handleChangeCast}
          failures={guestFailures}
          onRetry={handleRetryGuest}
          onFit={handleResetView}
          isMobile={isMobile}
        />
      )}

      {!isObsMode && !chromeHidden && !petStatus.open && !holoCardOpen && (
        <ExtensionHubPanel
          open={accessoryPanelOpen}
          onClose={handleCloseAccessoryPanel}
          isMobile={isMobile}
          packages={loadedPackages}
          loadingRepo={loadingPackage}
          repoError={packageError}
          onLoadRepo={async (spec) => {
            await loadGitHubPackageRepo(spec, { autoWear: false, autoSelectCharacter: false, fromPanel: true });
          }}
          onUnloadRepo={handleUnloadPackageRepo}
          activeCharacterId={activePack.id}
          onSelectCharacter={handleSelectCharacter}
          onAddCharacterToStage={(id) => {
            if (!findCharacterPack(id)) return;
            if (stageCast.guests.length >= MAX_GUESTS) {
              showToast(stageCopy.castFull.replace('{n}', String(MAX_GUESTS + 1)));
              return;
            }
            setStageCast((prev) => addGuest(prev, id));
            setAccessoryPanelOpen(false);
            setCastPanelOpen(true);
          }}
          worn={wornAccessories}
          onChangeWorn={handleChangeWornAccessories}
          activeMotionKey={activeMotionKey}
          onPlayMotion={(motion: DeclarativeMotionPreset) => {
            activePluginMotionRef.current = {
              key: motion.key,
              keyframes: motion.keyframes,
              durationSec: motion.durationSec,
              loop: motion.loop,
              elapsed: 0,
            };
            setActiveMotionKey(motion.key);
          }}
          onStopMotion={() => {
            activePluginMotionRef.current = null;
            setActiveMotionKey(null);
          }}
          onTriggerDeclarativeExpression={(expr: DeclarativeExpressionPreset) => {
            pushHistory(t.expressions);
            targetExprRef.current = { ...expr.params };
            setActiveExpressionId(expr.id);
            setActiveVowelId(null);
          }}
          activeThemeKey={visibleStageTheme?.key ?? null}
          onApplyStageTheme={(theme) => {
            pendingStageTheme.current = null;
            handleRestoreBackground();
            setActiveStageTheme(theme);
          }}
          runningSandboxKeys={new Set(activeSandboxPlugins.map((i) => i.plugin.key))}
          onRequestRunSandbox={(plugin) => setPendingConsentPlugin(plugin)}
          onStopSandbox={(pluginKey) => {
            sandboxParamOverridesRef.current.delete(pluginKey);
            setActiveSandboxPlugins((prev) => prev.filter((i) => i.plugin.key !== pluginKey));
          }}
          onNotify={showToast}
        />
      )}

      <PluginConsentModal
        plugin={pendingConsentPlugin}
        onCancel={() => setPendingConsentPlugin(null)}
        onApprove={async (plugin, signal) => {
          const sourceCode = await fetchSandboxPluginSource(plugin, (url, init) => fetch(url, { ...init, signal }));
          signal.throwIfAborted();
          if (!loadedPackagesRef.current.some((pkg) => pkg.plugins.includes(plugin))) {
            setPendingConsentPlugin(null);
            return;
          }
          setActiveSandboxPlugins((prev) => [
            ...prev.filter((i) => i.plugin.key !== plugin.key),
            { plugin, sourceCode },
          ]);
          setPendingConsentPlugin(null);
        }}
      />

      {!isObsMode && !petStatus.open && !holoCardOpen && (
        <PluginWidgetDock
          instances={activeSandboxPlugins}
          themeMode={theme}
          isMobile={isMobile}
          handlers={{
            getParams: () => ({ ...liveParamsRef.current }),
            setParams: (pluginKey, patch) => {
              const prev = sandboxParamOverridesRef.current.get(pluginKey) ?? {};
              sandboxParamOverridesRef.current.set(pluginKey, { ...prev, ...patch });
            },
            clearParams: (pluginKey) => {
              sandboxParamOverridesRef.current.delete(pluginKey);
            },
            triggerExpression: (exprId) => {
              const builtIn = EXPRESSION_PRESETS.find((e) => e.id === exprId);
              if (builtIn) {
                handleSelectExpression(builtIn.id);
                return true;
              }
              for (const pkg of loadedPackages) {
                for (const pl of pkg.plugins) {
                  if (pl.kind !== 'declarative') continue;
                  const found = pl.expressions.find((e) => e.id === exprId);
                  if (found) {
                    targetExprRef.current = { ...found.params };
                    setActiveExpressionId(found.id);
                    return true;
                  }
                }
              }
              return false;
            },
            playTimeline: (pluginKey, keyframes, loop) => {
              activePluginMotionRef.current = {
                key: `${pluginKey}:rpc`,
                keyframes,
                durationSec: Math.max(0.2, getKeyframesDurationSec(keyframes)),
                loop,
                elapsed: 0,
              };
              setActiveMotionKey(`${pluginKey}:rpc`);
            },
          }}
          onStopPlugin={(pluginKey) => {
            sandboxParamOverridesRef.current.delete(pluginKey);
            setActiveSandboxPlugins((prev) => prev.filter((i) => i.plugin.key !== pluginKey));
          }}
        />
      )}

      <input
        ref={backgroundFileRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          void handleBackgroundFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      <input
        ref={lookFileRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          void handleLookFile(e.target.files?.[0]);
          e.target.value = '';
        }}
      />
      {!isObsMode && (
        <>
          <audio ref={bgmRef} preload="auto" loop />
          <input
            ref={musicFileRef}
            type="file"
            accept="audio/*"
            className="hidden"
            onChange={(e) => {
              void handleMusicFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </>
      )}

      {!isObsMode && contact === 'wechat' && <WeChatContactDialog onClose={() => setContact(null)} />}
      {!isObsMode && contact === 'qq' && <QQGroupDialog onClose={() => setContact(null)} />}
      {sourceOpen && !isObsMode && <SourceNotice onClose={() => setSourceOpen(false)} />}
      {toolsOpen && !isObsMode && (
        <StudioTools
          mobile={isMobile} online={onlineLabel} theme={theme} render={renderOptions} stageThemeLabel={stageThemeLabel}
          backdrop={md3Backdrop} music={musicChoice} customMusic={Boolean(customMusicUrl)}
          castCount={stageCast.guests.length + 1} accessoryCount={wornAccessories.length}
          onRender={handleChangeRenderOptions} onColor={handleSelectMd3Background}
          onRestore={handleRestoreBackground} onUploadBackground={handlePickBackground}
          onMusic={handleChangeMusic} onUploadMusic={handlePickMusic}
          onCast={handleToggleCastPanel} onAccessories={handleToggleAccessoryPanel}
          onShare={handleCopyShareUrl} onSnapshot={handleSnapshot}
          onExport={handleExportLook} onImport={handleImportLook}
          onTheme={handleToggleTheme} onHide={handleToggleChrome}
          onTour={handleReplayTour}
          onClose={() => setToolsOpen(false)}
        />
      )}
      {manualShare && <ShareFallback {...manualShare} onClose={() => setManualShare(null)} />}

      {/* Command Palette (⌘K / Ctrl+K) */}
      {!isObsMode && commandPaletteOpen && (
        <CommandPalette
          capabilities={capabilities}
          onOpenEditor={handleOpenEditor}
          onClose={handleCloseCommandPalette}
          onOpenGroup={handleOpenQQ}
          onOpenWeChat={handleOpenWeChat}
          feedbackLabel={REGION_FEEDBACK_COPY[locale].button}
          onFeedback={canGiveFeedback ? openFeedback : undefined}
          activeExpressionId={activeExpressionId}
          onSelectExpression={handleSelectExpression}
          characterProps={activePack.props}
          partStates={partStates}
          onToggleProp={handleToggleProp}
          onToggleAllProps={handleToggleAllProps}
          outfitAccessoryIds={outfitAccessoryIds}
          onToggleOutfitAccessories={handleToggleOutfitAccessories}
          trackingMode={trackingMode}
          onChangeMode={handleChangeMode}
          onStartPrivacyTracking={handleStartPrivacyTracking}
          onToggleAudioLipSync={() => void handleToggleAudioLipSync()}
          audioActive={petStatus.open ? petStatus.audioActive : audioActive}
          showMeshWireframe={renderOptions.showMeshWireframe}
          backgroundStyle={renderOptions.backgroundStyle}
          onChangeRenderOptions={handleChangeRenderOptions}
          onUploadBackground={handlePickBackground}
          md3BackgroundId={md3Backdrop?.id}
          onSelectMd3Background={handleSelectMd3Background}
          onRestoreBackground={handleRestoreBackground}
          onToggleCast={handleToggleCastPanel}
          onToggleAccessories={handleToggleAccessoryPanel}
          musicChoice={musicChoice}
          hasCustomMusic={Boolean(customMusicUrl)}
          onChangeMusic={handleChangeMusic}
          onUploadMusic={handlePickMusic}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSnapshot={handleSnapshot}
          onExportLook={handleExportLook}
          onImportLook={handleImportLook}
          onCopyShareUrl={handleCopyShareUrl}
          onToggleSarCard={handleToggleSarCard}
          sarCardOpen={sarCardOpen}
          onCopyObsUrl={handleCopyObsUrl}
          obsSyncCount={
            obsBridgeStatus.available && obsBridgeStatus.isPrimary !== false
              ? obsBridgeStatus.obsCount
              : 0
          }
          holoCardOpen={holoCardOpen}
          onToggleHoloCard={handleToggleHoloCard}
          onResetParams={handleResetParams}
          onResetView={handleResetView}
          onResetParts={handleResetParts}
          onResetPhysics={handleResetPhysics}
          onToggleInspector={isMobile ? () => setMobileSheet((sheet) => sheet === 'params' ? null : 'params') : handleToggleInspector}
          inspectorOpen={isMobile ? mobileSheet === 'params' : inspectorOpen}
          onExportRigJson={handleExportRigJson}
          onExportCubism={handleExportCubism}
          onUndo={handleUndo}
          onRedo={handleRedo}
          canUndo={historyMeta.canUndo}
          canRedo={historyMeta.canRedo}
          onOpenShortcuts={handleOpenShortcuts}
          onReplayTour={handleReplayTour}
          onToggleChrome={handleToggleChrome}
        />
      )}

      {!isObsMode && chromeHidden && (
        <button
          type="button"
          onClick={handleToggleChrome}
          aria-label={t.showChrome}
          data-tooltip={`${t.showChrome} (H)`}
          className="md3-interactive pointer-events-auto z-[80] w-11 h-11 rounded-full flex items-center justify-center cursor-pointer"
          style={{
            position: 'fixed',
            right: 12,
            bottom: 'max(12px, env(safe-area-inset-bottom, 0px))',
            background: 'var(--md-sys-color-primary)',
            color: 'var(--md-sys-color-on-primary)',
            boxShadow: 'var(--hig-shadow-md)',
          }}
        >
          <Eye className="w-4 h-4" />
        </button>
      )}

      {/* Keyboard Shortcuts Reference Modal (?) */}
      {!isObsMode && <ShortcutHelpModal open={shortcutsOpen} onClose={handleCloseShortcuts} />}
      {!isObsMode && <CubismExportDialog result={cubismExportResult} onClose={handleCloseCubismExport} />}
      {!isObsMode && (
        <PrivacyConfirmDialog
          open={privacyConfirmOpen}
          onCancel={handleCancelPrivacyOff}
          onConfirm={handleConfirmPrivacyOff}
        />
      )}
      {!isObsMode && tourOpen && (
        <StudioTour open={tourOpen} isMobile={isMobile} onClose={handleCloseTour} />
      )}

      {!isObsMode && !isInitialLoading && !loadError && !chromeHidden &&
        !regionFeedbackOpen && !holoCardOpen && !sarCardOpen && !tourOpen && !window.location.search && (
          <TourInvite onStart={handleReplayTour} />
        )}

      {/* Adaptive Toast Notification with optional Undo button */}
      {toast && (
        <div
          role="status" aria-live="polite"
          className="studio-toast fixed left-1/2 -translate-x-1/2 z-[55] px-4 py-2 rounded-[20px] hig-material-elevated flex items-center gap-2 text-[12px] font-medium"
          style={{
            color: 'var(--md-sys-color-on-surface)',
            ...(isMobile
              ? {
                  top: 'calc(max(8px, env(safe-area-inset-top)) + 58px)',
                }
              : { bottom: '64px' }),
          }}
        >
          <Sparkles className="w-3.5 h-3.5 text-[var(--md-sys-color-primary)]" />
          <span>{toast.message}</span>
          {toast.canUndo && (
            <button
              type="button"
              onClick={handleUndo}
              className="md3-interactive ml-1 px-2 py-0.5 rounded-full text-[11px] font-semibold cursor-pointer"
              style={{
                background: 'var(--md-sys-color-primary-container)',
                color: 'var(--md-sys-color-on-primary-container)',
              }}
            >
              {t.undo}
            </button>
          )}
        </div>
      )}
      {/* Document Picture-in-Picture Mini Stage Portal */}
      {pipWindow &&
        !pipWindow.closed &&
        createPortal(
          <MiniStagePipView
            pipWindow={pipWindow}
            manifest={manifest}
            renderConfig={activePack.render}
            partStates={partStates}
            showMeshWireframe={renderOptions.showMeshWireframe}
            head9AxisEnabled={renderOptions.head9AxisEnabled ?? true}
            webcamActive={webcamActive || cameraStarting}
            cameraStarting={cameraStarting}
            faceDetected={webcamActive && telemetry.faceDetected}
            renderHookRef={miniStageRenderRef}
            pipVideoRef={pipVideoRef}
            onToggleCamera={handleToggleCamera}
            onCalibrate={handleCalibrate}
            onRecall={handleRecallMiniStage}
            onPointerLookAt={handleMiniStageLookAt}
          />,
          pipWindow.document.body
        )}
    </div>
  );
}

export default App;
