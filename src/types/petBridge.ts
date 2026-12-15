import type {
  FaceTrackingConfig,
  ParamValues,
  PhysicsConfig,
  TrackingMode,
  TrackingTelemetry,
} from './live2d';

export interface PetCharacterOption {
  id: string;
  name: string;
  rigUrl: string;
}

export interface PetPartStateMap {
  [partId: string]: {
    visible: boolean;
    opacity: number;
  };
}

export interface PetSyncState {
  characterId: string;
  characters: PetCharacterOption[];
  trackingMode: TrackingMode;
  activeExpressionId: string;
  trackingConfig: FaceTrackingConfig;
  physicsConfig: PhysicsConfig;
  partStates: PetPartStateMap;
  manualParams: ParamValues;
  head9AxisEnabled?: boolean;
  /** Initial handoff flags sent on /api/pet/open; omitted on ongoing state:sync updates */
  webcamEnabled?: boolean;
  audioLipSyncEnabled?: boolean;
}

export interface PetLiveFrame {
  source: 'speech' | 'manual';
  params: Partial<ParamValues>;
  mouthOnly: boolean;
  ts: number;
}

export interface PetRuntimeStatus {
  available: boolean;
  open: boolean;
  visible: boolean;
  clickThroughLocked: boolean;
  characterId: string;
  webcamActive: boolean;
  audioActive: boolean;
  electronAvailable?: boolean;
}

export type PetCommandAction =
  | 'show'
  | 'toggle-visible'
  | 'toggle-lock'
  | 'reset-bounds'
  | 'quit';

export type PetTrackingCommandAction =
  | 'start-webcam'
  | 'stop-webcam'
  | 'calibrate'
  | 'start-audio'
  | 'stop-audio';

export type PetBridgeMessage =
  | { type: 'state:sync'; state: PetSyncState }
  | { type: 'tracking:command'; action: PetTrackingCommandAction }
  | { type: 'frame:params'; frame: PetLiveFrame }
  | { type: 'pet:status'; status: PetRuntimeStatus }
  | { type: 'pet:telemetry'; telemetry: TrackingTelemetry }
  | { type: 'pet:character-changed'; characterId: string }
  | { type: 'studio:connection'; connected: boolean }
  | { type: 'pet:command'; action: PetCommandAction };

export interface PetCursorTick {
  normalized: { x: number; y: number };
  local: { x: number; y: number; insideBounds: boolean };
  ctrlPressed: boolean;
  ctrlPollingAvailable?: boolean;
}

export interface PetTraySyncPayload {
  characterId: string;
  characters: PetCharacterOption[];
  webcamActive: boolean;
  audioActive: boolean;
}

export type PetMainAction =
  | { type: 'select-character'; characterId: string }
  | { type: 'toggle-webcam' }
  | { type: 'calibrate' }
  | { type: 'toggle-audio' }
  | { type: 'lock-changed'; locked: boolean }
  | { type: 'visibility-changed'; visible: boolean }
  | { type: 'before-quit' };

export interface PetElectronAPI {
  setMousePassthrough: (passthrough: boolean, ctrlUnlockArmed?: boolean) => void;
  startDrag: () => void;
  dragMove: () => void;
  endDrag: () => void;
  wheelZoom: (deltaY: number) => void;
  startResize: () => void;
  resizeMove: () => void;
  endResize: () => void;
  resetBounds: () => void;
  setVisible: (visible: boolean) => void;
  setClickThroughLocked: (locked: boolean) => void;
  showContextMenu: () => void;
  closePet: () => void;
  syncTrayState: (payload: PetTraySyncPayload) => void;
  onCursorTick: (cb: (tick: PetCursorTick) => void) => () => void;
  onMainAction: (cb: (action: PetMainAction) => void) => () => void;
}

declare global {
  interface Window {
    petAPI?: PetElectronAPI;
  }
}

export interface CanvasRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * Convert CSS client coordinates into clamped WebGL framebuffer pixel coordinates
 * with Y-axis flipped (origin at bottom-left). Returns null when outside the canvas.
 */
export function resolveCanvasPixelCoords(
  clientX: number,
  clientY: number,
  rect: CanvasRectLike,
  canvasWidth: number,
  canvasHeight: number
): { glX: number; glY: number } | null {
  if (rect.width <= 0 || rect.height <= 0 || canvasWidth <= 0 || canvasHeight <= 0) {
    return null;
  }
  const relX = clientX - rect.left;
  const relY = clientY - rect.top;
  if (relX < 0 || relY < 0 || relX >= rect.width || relY >= rect.height) {
    return null;
  }
  const scaleX = canvasWidth / rect.width;
  const scaleY = canvasHeight / rect.height;
  const px = Math.min(canvasWidth - 1, Math.max(0, Math.floor(relX * scaleX)));
  const py = Math.min(canvasHeight - 1, Math.max(0, Math.floor(relY * scaleY)));
  return {
    glX: px,
    glY: canvasHeight - 1 - py,
  };
}

export interface ContextMenuSuppressInput {
  ctrlKey: boolean;
  nowMs: number;
  suppressUntilMs: number;
}

/**
 * Suppresses macOS's synthetic `contextmenu` event triggered by `Control + Left-Click`
 * so toggling click-through lock never pops up the right-click menu alongside it.
 */
export function shouldSuppressPetContextMenu(input: ContextMenuSuppressInput): boolean {
  return input.ctrlKey || input.nowMs < input.suppressUntilMs;
}
