import type { FaceTrackingConfig, TrackingMode, TrackingSource } from '../types/live2d';

export interface EffectiveTrackingSourceInput {
  trackingSource: TrackingSource;
  isMobile: boolean;
  isObsMode: boolean;
}

/**
 * Resolves which tracking source should actually drive the Studio UI and render loop.
 * Mobile chrome (< 1024px) only exposes local front-camera controls, so non-OBS mobile
 * sessions always fall back to `'webcam'` even if `'iphone'` was saved from desktop or URL.
 * OBS Browser Sources (`?obs=1`) preserve their configured source regardless of viewport width.
 */
export function resolveEffectiveTrackingSource(
  input: EffectiveTrackingSourceInput
): TrackingSource {
  if (input.isObsMode) return input.trackingSource;
  if (input.isMobile) return 'webcam';
  return input.trackingSource;
}

export interface InitialTrackingSourceInput {
  querySource: TrackingSource | null;
  obsMode: boolean;
  isMobile: boolean;
  savedSource: string | null;
}

export function resolveInitialTrackingSource(
  input: InitialTrackingSourceInput
): TrackingSource {
  if (input.querySource) {
    return resolveEffectiveTrackingSource({
      trackingSource: input.querySource,
      isMobile: input.isMobile,
      isObsMode: input.obsMode,
    });
  }
  if (input.obsMode) return 'iphone';
  if (input.isMobile) return 'webcam';
  if (input.savedSource === 'webcam' || input.savedSource === 'iphone') {
    return input.savedSource;
  }
  return 'webcam';
}

export interface TrackingSourceSwitchInput {
  nextSource: TrackingSource;
  webcamRunning: boolean;
  webcamStarting: boolean;
  iphoneConnected: boolean;
  petOpen: boolean;
}

export interface TrackingSourceSwitchPlan {
  stopWebcam: boolean;
  resetTelemetry: boolean;
}

/**
 * Determines cleanup actions when switching between `'webcam'` and `'iphone'` sources
 * so stale telemetry from the previous source never freezes the newly selected tab.
 */
export function planTrackingSourceSwitch(
  input: TrackingSourceSwitchInput
): TrackingSourceSwitchPlan {
  if (input.nextSource === 'iphone') {
    return {
      stopWebcam: input.webcamRunning || input.webcamStarting,
      resetTelemetry: !input.petOpen && !input.iphoneConnected,
    };
  }
  return {
    stopWebcam: false,
    resetTelemetry: !input.petOpen && !input.webcamRunning,
  };
}

export interface ModeChangeTelemetryInput {
  nextMode: TrackingMode;
  petOpen: boolean;
  webcamRunning: boolean;
  webcamStarting: boolean;
  telemetryActive: boolean;
}

/**
 * Leaving `'webcam'` mode while non-webcam tracking (e.g. iPhone VTS) was active
 * must clear stale telemetry instead of leaving badges/readouts stuck in Cursor/Demo/Manual/Gyro.
 */
export function shouldResetTelemetryOnModeChange(
  input: ModeChangeTelemetryInput
): boolean {
  if (input.petOpen || input.nextMode === 'webcam') return false;
  return input.webcamRunning || input.webcamStarting || input.telemetryActive;
}

export interface WebcamUiActiveInput {
  petOpen: boolean;
  petWebcamActive: boolean;
  webcamRunning: boolean;
  mockTrackingActive: boolean;
}

/**
 * Authoritative active state for Webcam Start/Stop controls and local camera preview.
 * Decoupled from iPhone VTS `telemetry.active` so an active iPhone connection can never
 * render the Webcam button as "Stop Tracking".
 */
export function resolveWebcamUiActive(input: WebcamUiActiveInput): boolean {
  if (input.petOpen) return input.petWebcamActive;
  return input.webcamRunning || input.mockTrackingActive;
}

export interface IphoneStatusAutoModeInput {
  isObsMode: boolean;
  petOpen: boolean;
  effectiveSource: TrackingSource;
  trackingMode: TrackingMode;
  receiving: boolean;
  wasIphoneReceiving: boolean;
}

export interface IphoneStatusAutoModeResult {
  nextIphoneReceiving: boolean;
  shouldEnterWebcamMode: boolean;
}

/**
 * Evaluates whether an incoming iPhone bridge status update should auto-switch
 * Studio into `'webcam'` mode. Tracks the rising edge scoped to when `'iphone'`
 * is the active effective source so switching from Webcam to an already-streaming
 * iPhone tab activates once, while explicit mode changes away from `'webcam'` on
 * iPhone are never overridden by subsequent status heartbeats.
 */
export function evaluateIphoneStatusAutoMode(
  input: IphoneStatusAutoModeInput
): IphoneStatusAutoModeResult {
  const nextIphoneReceiving = input.effectiveSource === 'iphone' && input.receiving;
  const shouldEnterWebcamMode =
    !input.isObsMode &&
    !input.petOpen &&
    !input.wasIphoneReceiving &&
    nextIphoneReceiving &&
    input.trackingMode !== 'webcam';
  return { nextIphoneReceiving, shouldEnterWebcamMode };
}

export interface DockActiveTelemetryInput {
  trackingSource: TrackingSource;
  cameraActive: boolean;
  iphoneConnected: boolean;
  iphoneReceiving: boolean;
  telemetryActive: boolean;
}

/**
 * Determines whether the currently selected desktop TrackingDock source tab
 * owns live telemetry, preventing cross-source badge/readout leaks (e.g. iPhone
 * telemetry on Webcam tab, or Desktop Pet webcam telemetry on a disconnected iPhone tab).
 */
export function isDockSourceTelemetryActive(
  input: DockActiveTelemetryInput
): boolean {
  if (input.trackingSource === 'webcam') {
    return input.cameraActive;
  }
  return input.telemetryActive && (input.iphoneConnected || input.iphoneReceiving);
}

export const PRIVACY_OFF_WARN_DISMISSED_KEY = 'live2d-studio-privacy-off-warn-dismissed';

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

function resolveDefaultStorage(): StorageLike | null {
  try {
    return typeof window !== 'undefined' ? window.localStorage : null;
  } catch {
    return null;
  }
}

export function readPrivacyWarnDismissed(storage?: StorageLike | null): boolean {
  try {
    const target = storage === undefined ? resolveDefaultStorage() : storage;
    return target?.getItem(PRIVACY_OFF_WARN_DISMISSED_KEY) === '1';
  } catch {
    return false;
  }
}

export function writePrivacyWarnDismissed(storage?: StorageLike | null): void {
  try {
    const target = storage === undefined ? resolveDefaultStorage() : storage;
    target?.setItem(PRIVACY_OFF_WARN_DISMISSED_KEY, '1');
  } catch {
    // ignore storage errors (e.g. private browsing / restricted storage)
  }
}

export interface PrivacyOffPromptInput {
  currentPrivacyMode: boolean;
  requestedPrivacyMode?: boolean;
  warnDismissed: boolean;
}

/**
 * Determines whether disabling Privacy Mode should show a confirmation prompt
 * warning that raw camera video will be displayed directly.
 */
export function shouldPromptBeforeDisablingPrivacy(
  input: PrivacyOffPromptInput
): boolean {
  return (
    input.currentPrivacyMode &&
    input.requestedPrivacyMode === false &&
    !input.warnDismissed
  );
}

/**
 * Restores `privacyMode` to `true` when face tracking stops or transitions away,
 * returning the same object reference if already in privacy mode.
 */
export function restorePrivacyModeConfig(
  current: FaceTrackingConfig
): FaceTrackingConfig {
  if (current.privacyMode) return current;
  return { ...current, privacyMode: true };
}

/**
 * Switching into any non-webcam tracking mode (`cursor` / `demo` / `manual` / `gyro`)
 * should restore `privacyMode: true` even if the camera was not yet started,
 * while entering `'webcam'` preserves an explicit pre-start toggle.
 */
export function shouldRestorePrivacyOnModeChange(nextMode: TrackingMode): boolean {
  return nextMode !== 'webcam';
}
