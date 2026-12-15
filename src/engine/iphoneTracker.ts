import type {
  FaceTrackingConfig,
  IPhoneBridgeStatus,
  ParamId,
  ParamValues,
  SharedStudioControl,
  TrackingTelemetry,
} from '../types/live2d.ts';
import { OneEuroFilter } from './bezierWarp.ts';
import { mapVBridgerFineMouthAndNose } from './vbridgerMouth.ts';
import { coupleMouthOpenWithTongueOut, mapIphoneTongueOut } from './tongueOut.ts';
import { computeArkitMouthCheekParams } from './arkitMouthCheek.ts';

export interface IPhoneEyeVector {
  x: number;
  y: number;
  z: number;
}

export interface IPhoneRawPacket {
  timestamp: number;
  hotkey: number;
  faceFound: boolean;
  rotation: { x: number; y: number; z: number };
  position: { x: number; y: number; z: number };
  eyeLeft: IPhoneEyeVector;
  eyeRight: IPhoneEyeVector;
  blendShapes: Record<string, number>;
  pps?: number;
}

export interface IPhoneEyeGazeCalibration {
  eyeLeftPitch: number;
  eyeLeftYaw: number;
  eyeRightPitch: number;
  eyeRightYaw: number;
  bsGazeLX: number;
  bsGazeLY: number;
  bsGazeRX: number;
  bsGazeRY: number;
}

interface CalibrationOffsets extends IPhoneEyeGazeCalibration {
  yaw: number;
  pitch: number;
  roll: number;
  posX: number;
  posY: number;
  posZ: number;
  jawOpen: number;
}

const ZERO_CALIBRATION: CalibrationOffsets = {
  yaw: 0,
  pitch: 0,
  roll: 0,
  posX: 0,
  posY: 0,
  posZ: 0,
  jawOpen: 0,
  eyeLeftPitch: 0,
  eyeLeftYaw: 0,
  eyeRightPitch: 0,
  eyeRightYaw: 0,
  bsGazeLX: 0,
  bsGazeLY: 0,
  bsGazeRX: 0,
  bsGazeRY: 0,
};

/** VTS iOS eyeball Euler angle (deg) corresponding to full horizontal gaze (+/-1) at eyeSensitivity = 1. */
const IPHONE_EYE_YAW_FULL_DEG = 22;
/** VTS iOS eyeball Euler angle (deg) corresponding to full vertical gaze (+/-1) at eyeSensitivity = 1. */
const IPHONE_EYE_PITCH_FULL_DEG = 18;
/** Linear blink-freeze ramp thresholds (VTS eyeBlink* [0..1]) preventing eyelid-occlusion gaze dips. */
const BLINK_FREEZE_START = 0.30;
const BLINK_FREEZE_FULL = 0.55;
/** Natural anime limits on per-eye differential gaze (negative diffX = inward convergence / cross-eye). */
const MAX_EYE_CONVERGENCE_X = 0.5;
const MAX_EYE_DIVERGENCE_X = 0.2;
const MAX_EYE_DIFF_Y = 0.25;

function clamp(v: number, lo: number, hi: number): number {
  if (!Number.isFinite(v)) {
    return lo <= 0 && hi >= 0 ? 0 : lo;
  }
  const clamped = Math.max(lo, Math.min(hi, v));
  return clamped === 0 ? 0 : clamped;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function finiteOrZero(v: number | undefined | null): number {
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
}

function computeBlendshapeEyeGaze(bs: Record<string, number>): {
  lx: number;
  ly: number;
  rx: number;
  ry: number;
} {
  return {
    lx: (finiteOrZero(bs.eyeLookOutLeft) - finiteOrZero(bs.eyeLookInLeft)) * 1.8,
    ly: (finiteOrZero(bs.eyeLookUpLeft) - finiteOrZero(bs.eyeLookDownLeft)) * 1.25,
    rx: (finiteOrZero(bs.eyeLookInRight) - finiteOrZero(bs.eyeLookOutRight)) * 1.8,
    ry: (finiteOrZero(bs.eyeLookUpRight) - finiteOrZero(bs.eyeLookDownRight)) * 1.25,
  };
}

/**
 * Detects whether a VTS iOS 3D eyeball rotation vector carries a live non-zero pitch/yaw signal
 * (distinguishing real TrueDepth `EyeLeft`/`EyeRight` payloads from zero-filled or roll-only packets).
 */
export function hasNonZeroEyeVector(eye: IPhoneEyeVector | undefined | null): boolean {
  if (!eye) return false;
  return (
    Math.abs(finiteOrZero(eye.x)) > 1e-4 ||
    Math.abs(finiteOrZero(eye.y)) > 1e-4
  );
}

function applyDeadzone(delta: number, dz: number): number {
  if (!Number.isFinite(delta)) return 0;
  const abs = Math.abs(delta);
  if (abs <= dz) return 0;
  return Math.sign(delta) * (abs - dz);
}

export interface IPhoneBodyPosition {
  posX: number;
  posY: number;
  posZ: number;
}

/**
 * Maps calibrated VTube Studio iOS UDP 3D head position to normalized 6DoF body parameters
 * (`ParamBodyPosX`: +1 screen-right, `ParamBodyPosY`: +1 up, `ParamBodyPosZ`: +1 lean forward).
 *
 * Official VTS iOS UDP convention (DenchiSoft VTubeStudioReceiveDataExample.cs:
 * `new Vector3(-Position.x, Position.y, Position.z)` in Unity +Z-away camera space):
 * - Shifting toward screen-right -> Position.x < 0
 * - Moving up                    -> Position.y > 0
 * - Leaning closer / forward     -> Position.z < 0
 */
export function mapIphoneBodyPosition(
  raw: { x: number; y: number; z: number },
  calibration: { posX: number; posY: number; posZ: number },
  headSensitivity: number,
  mirror: boolean
): IPhoneBodyPosition {
  const cx = Number.isFinite(calibration.posX) ? calibration.posX : 0;
  const cy = Number.isFinite(calibration.posY) ? calibration.posY : 0;
  const cz = Number.isFinite(calibration.posZ) ? calibration.posZ : 0;
  const rx = Number.isFinite(raw.x) ? raw.x : cx;
  const ry = Number.isFinite(raw.y) ? raw.y : cy;
  const rz = Number.isFinite(raw.z) ? raw.z : cz;

  const mirrorSign = mirror ? -1 : 1;
  const sens = Number.isFinite(headSensitivity) ? clamp(headSensitivity, 0.25, 2.5) : 1;
  const sensGain = 0.55 + 0.45 * sens;

  const dx = applyDeadzone((rx - cx) * mirrorSign, 0.25);
  const dy = applyDeadzone(ry - cy, 0.25);
  const dz = applyDeadzone(-(rz - cz), 0.25);

  return {
    posX: clamp(Math.tanh((dx / 6.0) * sensGain), -1, 1),
    posY: clamp(Math.tanh((dy / 5.0) * sensGain), -1, 1),
    posZ: clamp(Math.tanh((dz / 5.0) * sensGain), -1, 1),
  };
}

export interface IPhoneHeadAngles {
  yawDeg: number;
  pitchDeg: number;
  rollDeg: number;
}

/**
 * Wraps an angular difference (in degrees) into [-180, 180) so crossing 0/360 deg
 * or +/-180 deg never introduces discontinuous jumps.
 */
export function wrapAngleDeltaDeg(deg: number): number {
  if (!Number.isFinite(deg)) return 0;
  const wrapped = ((((deg + 180) % 360) + 360) % 360) - 180;
  return wrapped === 0 ? 0 : wrapped;
}

/**
 * Maps calibrated VTube Studio iOS UDP Euler angles (deg) to Live2D head parameters
 * (+X screen-right, +Y up, +Z clockwise/screen-right tilt).
 *
 * Official VTS iOS UDP convention (DenchiSoft VTubeStudioReceiveDataExample.cs:
 * `Quaternion.Euler(-Rotation.y, -Rotation.x, Rotation.z)`):
 * - Turning head toward screen-right -> Rotation.x > 0
 * - Looking up                       -> Rotation.y < 0
 * - Tilting toward right shoulder    -> Rotation.z < 0
 */
export function mapIphoneHeadAngles(
  raw: { yaw: number; pitch: number; roll: number },
  calibration: { yaw: number; pitch: number; roll: number },
  headSensitivity: number,
  mirror: boolean
): IPhoneHeadAngles {
  const mirrorSign = mirror ? -1 : 1;
  const screenRightSign = mirror ? 1 : -1;
  return {
    yawDeg: clamp(
      wrapAngleDeltaDeg(raw.yaw - calibration.yaw) * 1.05 * headSensitivity * screenRightSign,
      -30,
      30
    ),
    pitchDeg: clamp(
      -wrapAngleDeltaDeg(raw.pitch - calibration.pitch) * 1.05 * headSensitivity,
      -30,
      30
    ),
    rollDeg: clamp(
      wrapAngleDeltaDeg(raw.roll - calibration.roll) * 1.0 * headSensitivity * mirrorSign,
      -30,
      30
    ),
  };
}

export interface IPhoneEyeGazePair {
  x: number;
  y: number;
}

export interface IPhoneEyeGazeInput {
  eyeLeft?: IPhoneEyeVector | null;
  eyeRight?: IPhoneEyeVector | null;
  use3DEye: boolean;
  blendShapes: Record<string, number>;
  calibration: IPhoneEyeGazeCalibration;
  eyeSensitivity: number;
  mirror: boolean;
  lastOpenVtsL: IPhoneEyeGazePair | null;
  lastOpenVtsR: IPhoneEyeGazePair | null;
}

export interface IPhoneEyeGazeResult {
  /** Binocular average horizontal gaze [-1, 1] (+X = screen-right). */
  gazeX: number;
  /** Binocular average vertical gaze [-1, 1] (+Y = up). */
  gazeY: number;
  /** Per-eye horizontal differential [-0.5, 0.2] (<0 = inward convergence / cross-eye). */
  diffX: number;
  /** Per-eye vertical differential [-0.25, 0.25] (+ = avatar L higher than avatar R). */
  diffY: number;
  /** Calibrated pre-mirror live gaze in VTS L/R space (used to update blink-freeze state). */
  vtsLiveL: IPhoneEyeGazePair;
  vtsLiveR: IPhoneEyeGazePair;
  /** Per-eye blink-freeze blend weights in [0, 1]. */
  freezeL: number;
  freezeR: number;
}

/**
 * Maps VTube Studio iOS per-eye 3D rotations (`EyeLeft`/`EyeRight`, degrees) — with automatic
 * fallback to per-eye `eyeLook*` ARKit blendshapes — into backward-compatible binocular base
 * gaze (`gazeX`, `gazeY`) plus per-eye differentials (`diffX`, `diffY`).
 *
 * Official VTS iOS UDP eyeball convention (verified from raw iPhone captures):
 * - `EyeLeft` pairs with `*Left` blendshapes (screen-right eye in front-camera mirror view);
 *   `EyeRight` pairs with `*Right` blendshapes (screen-left eye).
 * - `.y` is horizontal yaw in degrees (`> 0` glancing screen-right; inward convergence drives
 *   `EyeLeft.y < 0` and `EyeRight.y > 0`).
 * - `.x` is vertical pitch in degrees (`< 0` looking up, `> 0` looking down).
 *
 * Blink-gated freeze:
 * - Bilateral blink (`freezeL > 0 && freezeR > 0`): each eye holds its last open gaze so
 *   eyelid closure spikes never dip the pupils.
 * - Unilateral wink (one eye closing, the other open): the closing eye smoothly follows the
 *   open eye's live gaze so single-eye winks keep full tracking range without artificial divergence.
 */
export function mapIphoneEyeGaze(input: IPhoneEyeGazeInput): IPhoneEyeGazeResult {
  const {
    eyeLeft,
    eyeRight,
    use3DEye,
    blendShapes: bs,
    calibration,
    eyeSensitivity,
    mirror,
    lastOpenVtsL,
    lastOpenVtsR,
  } = input;

  const safeEyeSens = Number.isFinite(eyeSensitivity) ? Math.max(0, eyeSensitivity) : 1;

  let rawLX: number;
  let rawLY: number;
  let rawRX: number;
  let rawRY: number;

  if (use3DEye) {
    rawLX =
      (wrapAngleDeltaDeg(finiteOrZero(eyeLeft?.y) - finiteOrZero(calibration.eyeLeftYaw)) /
        IPHONE_EYE_YAW_FULL_DEG) *
      safeEyeSens;
    rawLY =
      (-wrapAngleDeltaDeg(finiteOrZero(eyeLeft?.x) - finiteOrZero(calibration.eyeLeftPitch)) /
        IPHONE_EYE_PITCH_FULL_DEG) *
      safeEyeSens;
    rawRX =
      (wrapAngleDeltaDeg(finiteOrZero(eyeRight?.y) - finiteOrZero(calibration.eyeRightYaw)) /
        IPHONE_EYE_YAW_FULL_DEG) *
      safeEyeSens;
    rawRY =
      (-wrapAngleDeltaDeg(finiteOrZero(eyeRight?.x) - finiteOrZero(calibration.eyeRightPitch)) /
        IPHONE_EYE_PITCH_FULL_DEG) *
      safeEyeSens;
  } else {
    const bsGaze = computeBlendshapeEyeGaze(bs);
    rawLX = (bsGaze.lx - finiteOrZero(calibration.bsGazeLX)) * safeEyeSens;
    rawLY = (bsGaze.ly - finiteOrZero(calibration.bsGazeLY)) * safeEyeSens;
    rawRX = (bsGaze.rx - finiteOrZero(calibration.bsGazeRX)) * safeEyeSens;
    rawRY = (bsGaze.ry - finiteOrZero(calibration.bsGazeRY)) * safeEyeSens;
  }

  const vtsLiveL: IPhoneEyeGazePair = { x: clamp(rawLX, -1, 1), y: clamp(rawLY, -1, 1) };
  const vtsLiveR: IPhoneEyeGazePair = { x: clamp(rawRX, -1, 1), y: clamp(rawRY, -1, 1) };

  const vtsBlinkL = finiteOrZero(bs.eyeBlinkLeft);
  const vtsBlinkR = finiteOrZero(bs.eyeBlinkRight);
  const freezeL = clamp(
    (vtsBlinkL - BLINK_FREEZE_START) / (BLINK_FREEZE_FULL - BLINK_FREEZE_START),
    0,
    1
  );
  const freezeR = clamp(
    (vtsBlinkR - BLINK_FREEZE_START) / (BLINK_FREEZE_FULL - BLINK_FREEZE_START),
    0,
    1
  );

  let gatedLX = vtsLiveL.x;
  let gatedLY = vtsLiveL.y;
  let gatedRX = vtsLiveR.x;
  let gatedRY = vtsLiveR.y;

  if (freezeL > 0 && freezeR > 0) {
    const holdLX = lastOpenVtsL ? clamp(lastOpenVtsL.x, -1, 1) : vtsLiveL.x;
    const holdLY = lastOpenVtsL ? clamp(lastOpenVtsL.y, -1, 1) : vtsLiveL.y;
    const holdRX = lastOpenVtsR ? clamp(lastOpenVtsR.x, -1, 1) : vtsLiveR.x;
    const holdRY = lastOpenVtsR ? clamp(lastOpenVtsR.y, -1, 1) : vtsLiveR.y;
    gatedLX = lerp(vtsLiveL.x, holdLX, freezeL);
    gatedLY = lerp(vtsLiveL.y, holdLY, freezeL);
    gatedRX = lerp(vtsLiveR.x, holdRX, freezeR);
    gatedRY = lerp(vtsLiveR.y, holdRY, freezeR);
  } else if (freezeL > 0) {
    gatedLX = lerp(vtsLiveL.x, vtsLiveR.x, freezeL);
    gatedLY = lerp(vtsLiveL.y, vtsLiveR.y, freezeL);
  } else if (freezeR > 0) {
    gatedRX = lerp(vtsLiveR.x, vtsLiveL.x, freezeR);
    gatedRY = lerp(vtsLiveR.y, vtsLiveL.y, freezeR);
  }

  // Studio rigs place `_L` on screen-right and `_R` on screen-left:
  // mirror=true maps VTS Left -> avatar _L directly; mirror=false swaps L <-> R and flips X.
  const screenRightSign = mirror ? 1 : -1;
  const avatarLX = (mirror ? gatedLX : gatedRX) * screenRightSign;
  const avatarLY = mirror ? gatedLY : gatedRY;
  const avatarRX = (mirror ? gatedRX : gatedLX) * screenRightSign;
  const avatarRY = mirror ? gatedRY : gatedLY;

  const gazeX = clamp((avatarLX + avatarRX) * 0.5, -1, 1);
  const gazeY = clamp((avatarLY + avatarRY) * 0.5, -1, 1);
  const diffX = clamp((avatarLX - avatarRX) * 0.5, -MAX_EYE_CONVERGENCE_X, MAX_EYE_DIVERGENCE_X);
  const diffY = clamp((avatarLY - avatarRY) * 0.5, -MAX_EYE_DIFF_Y, MAX_EYE_DIFF_Y);

  return {
    gazeX,
    gazeY,
    diffX,
    diffY,
    vtsLiveL,
    vtsLiveR,
    freezeL,
    freezeR,
  };
}

export interface IPhoneStreamCallbacks {
  onStatus?: (status: IPhoneBridgeStatus) => void;
  onControl?: (control: SharedStudioControl) => void;
  onHotkey?: (hotkey: number) => void;
}

/**
 * Direct Apple ARKit 52 face tracker consuming 60-FPS UDP packets from the
 * VTube Studio iOS app via the local Vite UDP-to-SSE bridge.
 */
export class IPhoneVtsTracker {
  private es: EventSource | null = null;
  private latestPacket: IPhoneRawPacket | null = null;
  private lastPacketMs = 0;
  private lastStepMs = performance.now();
  private lastHotkey = -1;
  private lastHotkeyMs = 0;
  private bridgeAvailable = false;

  private calibration: CalibrationOffsets = { ...ZERO_CALIBRATION };
  private lastRawPose: CalibrationOffsets = { ...ZERO_CALIBRATION };
  private has3DEyeSignal = false;
  private lastOpenVtsL: IPhoneEyeGazePair | null = null;
  private lastOpenVtsR: IPhoneEyeGazePair | null = null;
  private filters = new Map<ParamId, OneEuroFilter>();
  private smoothed: Partial<ParamValues> = {};
  private hasPoseSample = false;
  private status: IPhoneBridgeStatus = {
    connected: false,
    receiving: false,
    iphoneIp: '',
    iphonePort: 21412,
    listenPort: 11125,
    pps: 0,
    pcIps: [],
    lastError: null,
  };

  private resetEyeTrackingState(): void {
    this.has3DEyeSignal = false;
    this.lastOpenVtsL = null;
    this.lastOpenVtsR = null;
    this.lastRawPose = { ...ZERO_CALIBRATION };
  }

  /**
   * Probes whether the local Vite UDP bridge middleware is active.
   * Returns null silently on static-only hosts (e.g. Cloudflare Workers).
   */
  public async probeBridge(): Promise<IPhoneBridgeStatus | null> {
    if (typeof window === 'undefined' || typeof fetch === 'undefined') return null;
    try {
      const res = await fetch('/api/iphone/status', { cache: 'no-store' });
      const contentType = res.headers.get('content-type') || '';
      if (!res.ok || !contentType.includes('application/json')) {
        this.bridgeAvailable = false;
        return null;
      }
      const data = (await res.json()) as IPhoneBridgeStatus;
      if (typeof data.connected !== 'boolean') {
        this.bridgeAvailable = false;
        return null;
      }
      this.bridgeAvailable = true;
      this.status = data;
      return data;
    } catch {
      this.bridgeAvailable = false;
      return null;
    }
  }

  public isBridgeAvailable(): boolean {
    return this.bridgeAvailable;
  }

  public subscribe(callbacks: IPhoneStreamCallbacks): void {
    this.unsubscribe();
    if (typeof window === 'undefined' || typeof EventSource === 'undefined') return;

    const es = new EventSource('/api/iphone/stream');
    this.es = es;

    es.addEventListener('status', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as IPhoneBridgeStatus;
        this.bridgeAvailable = true;
        this.status = parsed;
        if (!parsed.connected) {
          this.resetLiveState();
        }
        callbacks.onStatus?.(parsed);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('control', (ev) => {
      try {
        const parsed = JSON.parse((ev as MessageEvent).data) as SharedStudioControl;
        callbacks.onControl?.(parsed);
      } catch {
        // ignore parse errors
      }
    });

    es.addEventListener('tracking', (ev) => {
      try {
        const pkt = JSON.parse((ev as MessageEvent).data) as IPhoneRawPacket;
        this.latestPacket = pkt;
        this.lastPacketMs = performance.now();
        if (!this.status.connected) {
          this.status = { ...this.status, connected: true, receiving: true };
        }
        if (pkt.hotkey >= 1 && pkt.hotkey <= 8) {
          const now = performance.now();
          if (pkt.hotkey !== this.lastHotkey || now - this.lastHotkeyMs > 450) {
            this.lastHotkey = pkt.hotkey;
            this.lastHotkeyMs = now;
            callbacks.onHotkey?.(pkt.hotkey);
          }
        } else if (pkt.hotkey === -1) {
          this.lastHotkey = -1;
        }
      } catch {
        // ignore parse errors
      }
    });
  }

  private resetLiveState(): void {
    this.resetEyeTrackingState();
    this.latestPacket = null;
    this.filters.clear();
    this.smoothed = {};
    this.hasPoseSample = false;
    this.lastRawPose = { ...this.calibration };
  }

  public unsubscribe(): void {
    if (this.es) {
      this.es.close();
      this.es = null;
    }
    this.resetLiveState();
  }

  public async connectPhone(ip: string, port = 21412): Promise<IPhoneBridgeStatus> {
    const res = await fetch('/api/iphone/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ip: ip.trim(), port }),
    });
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) {
      throw new Error('BRIDGE_UNAVAILABLE');
    }
    const data = (await res.json()) as { ok: boolean; status?: IPhoneBridgeStatus; error?: string };
    if (!res.ok || !data.ok || !data.status) {
      throw new Error(data.error || 'CONNECT_FAILED');
    }
    this.resetLiveState();
    this.bridgeAvailable = true;
    this.status = data.status;
    this.filters.clear();
    return data.status;
  }

  public async disconnectPhone(): Promise<IPhoneBridgeStatus> {
    const res = await fetch('/api/iphone/disconnect', { method: 'POST' });
    this.resetLiveState();
    const contentType = res.headers.get('content-type') || '';
    if (res.ok && contentType.includes('application/json')) {
      const data = (await res.json()) as { ok: boolean; status?: IPhoneBridgeStatus };
      if (data.status) {
        this.status = data.status;
      }
    }
    return this.status;
  }

  public async pushControl(patch: Partial<SharedStudioControl>): Promise<void> {
    if (!this.bridgeAvailable) return;
    try {
      await fetch('/api/iphone/control', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(patch),
      });
    } catch {
      // ignore if local bridge server is stopped
    }
  }

  public calibrateNeutral(): void {
    if (!this.hasPoseSample) return;
    this.calibration = { ...this.lastRawPose };
    // Anchor blink-freeze holds to calibrated neutral (0, 0) so remaining closed frames right after
    // clicking Calibrate mid-blink stay centered instead of snapping to the occluded eye spike.
    this.lastOpenVtsL = { x: 0, y: 0 };
    this.lastOpenVtsR = { x: 0, y: 0 };
  }

  public isReceiving(): boolean {
    return (
      this.status.connected &&
      this.latestPacket !== null &&
      performance.now() - this.lastPacketMs < 1500
    );
  }

  public getStatus(): IPhoneBridgeStatus {
    return this.status;
  }

  public step(
    config: FaceTrackingConfig
  ): { params: Partial<ParamValues> | null; telemetry: TrackingTelemetry } {
    const now = performance.now();
    const fresh = this.latestPacket !== null && now - this.lastPacketMs < 1500;
    const active = this.status.connected || fresh;

    if (!fresh || !this.latestPacket || !this.latestPacket.faceFound) {
      return {
        params: null,
        telemetry: {
          active,
          fps: fresh ? this.status.pps || this.latestPacket?.pps || 60 : 0,
          faceDetected: false,
          confidence: 0,
          headYaw: 0,
          headPitch: 0,
          headRoll: 0,
          jawOpen: 0,
          eyeBlinkL: 0,
          eyeBlinkR: 0,
          error: this.status.lastError ?? undefined,
        },
      };
    }

    const dt = Math.min(Math.max((now - this.lastStepMs) / 1000, 0.004), 0.1);
    this.lastStepMs = now;

    const pkt = this.latestPacket;
    const bs = pkt.blendShapes;

    // Official VTube Studio iOS UDP convention (DenchiSoft VTubeStudioReceiveDataExample.cs):
    // Rotation.x = Yaw (>0 screen-right), Rotation.y = Pitch (<0 up), Rotation.z = Roll (<0 screen-right tilt),
    // Position.x = Horizontal shift (<0 screen-right), Position.y = Vertical (>0 up), Position.z = Depth (<0 closer).
    const rawYaw = Number.isFinite(pkt.rotation?.x) ? pkt.rotation.x : this.lastRawPose.yaw;
    const rawPitch = Number.isFinite(pkt.rotation?.y) ? pkt.rotation.y : this.lastRawPose.pitch;
    const rawRoll = Number.isFinite(pkt.rotation?.z) ? pkt.rotation.z : this.lastRawPose.roll;
    const rawPosX = Number.isFinite(pkt.position?.x) ? pkt.position.x : this.lastRawPose.posX;
    const rawPosY = Number.isFinite(pkt.position?.y) ? pkt.position.y : this.lastRawPose.posY;
    const rawPosZ = Number.isFinite(pkt.position?.z) ? pkt.position.z : this.lastRawPose.posZ;
    const rawJaw = Number.isFinite(bs.jawOpen) ? bs.jawOpen : 0;

    if (hasNonZeroEyeVector(pkt.eyeLeft) || hasNonZeroEyeVector(pkt.eyeRight)) {
      this.has3DEyeSignal = true;
    }
    this.hasPoseSample = true;

    const mirrorSign = config.mirror ? -1 : 1;
    const screenRightSign = config.mirror ? 1 : -1;
    const headSens = config.headSensitivity;
    const eyeSens = config.eyeSensitivity;
    const mouthSens = config.mouthSensitivity;

    // Independent 3D eye gaze (TrueDepth EyeLeft/EyeRight with per-eye blendshape fallback & blink freeze)
    const eyeGaze = mapIphoneEyeGaze({
      eyeLeft: pkt.eyeLeft,
      eyeRight: pkt.eyeRight,
      use3DEye: this.has3DEyeSignal,
      blendShapes: bs,
      calibration: this.calibration,
      eyeSensitivity: eyeSens,
      mirror: config.mirror,
      lastOpenVtsL: this.lastOpenVtsL,
      lastOpenVtsR: this.lastOpenVtsR,
    });
    if (eyeGaze.freezeL === 0) {
      this.lastOpenVtsL = eyeGaze.vtsLiveL;
    } else if (eyeGaze.freezeL >= 1 && eyeGaze.freezeR === 0) {
      // Confirmed unilateral left wink: sync held L to the clean open R eye (never the partially
      // occluded L eye) so a subsequent bilateral blink holds the live gaze without snapping back.
      this.lastOpenVtsL = eyeGaze.vtsLiveR;
    }
    if (eyeGaze.freezeR === 0) {
      this.lastOpenVtsR = eyeGaze.vtsLiveR;
    } else if (eyeGaze.freezeR >= 1 && eyeGaze.freezeL === 0) {
      this.lastOpenVtsR = eyeGaze.vtsLiveL;
    }

    // Update calibration pose snapshot; keep each eye's baseline frozen while blinking so clicking
    // Calibrate mid-blink never captures a TrueDepth eyelid-occlusion pitch spike.
    const rawBsGaze = computeBlendshapeEyeGaze(bs);
    const prevPose = this.lastRawPose;
    this.lastRawPose = {
      yaw: rawYaw,
      pitch: rawPitch,
      roll: rawRoll,
      posX: rawPosX,
      posY: rawPosY,
      posZ: rawPosZ,
      jawOpen: rawJaw,
      eyeLeftPitch: eyeGaze.freezeL === 0 ? finiteOrZero(pkt.eyeLeft?.x) : prevPose.eyeLeftPitch,
      eyeLeftYaw: eyeGaze.freezeL === 0 ? finiteOrZero(pkt.eyeLeft?.y) : prevPose.eyeLeftYaw,
      eyeRightPitch: eyeGaze.freezeR === 0 ? finiteOrZero(pkt.eyeRight?.x) : prevPose.eyeRightPitch,
      eyeRightYaw: eyeGaze.freezeR === 0 ? finiteOrZero(pkt.eyeRight?.y) : prevPose.eyeRightYaw,
      bsGazeLX: eyeGaze.freezeL === 0 ? rawBsGaze.lx : prevPose.bsGazeLX,
      bsGazeLY: eyeGaze.freezeL === 0 ? rawBsGaze.ly : prevPose.bsGazeLY,
      bsGazeRX: eyeGaze.freezeR === 0 ? rawBsGaze.rx : prevPose.bsGazeRX,
      bsGazeRY: eyeGaze.freezeR === 0 ? rawBsGaze.ry : prevPose.bsGazeRY,
    };

    const { yawDeg, pitchDeg, rollDeg } = mapIphoneHeadAngles(
      { yaw: rawYaw, pitch: rawPitch, roll: rawRoll },
      this.calibration,
      headSens,
      config.mirror
    );
    const { posX: bodyPosX, posY: bodyPosY, posZ: bodyPosZ } = mapIphoneBodyPosition(
      { x: rawPosX, y: rawPosY, z: rawPosZ },
      this.calibration,
      headSens,
      config.mirror
    );
    const posLeanX = clamp((rawPosX - this.calibration.posX) * 0.9 * mirrorSign, -8, 8);

    // Eyes (Apple TrueDepth ARKit 52 via VTube Studio iOS UDP)
    // VTS iOS emits front-camera/image-side *Left/*Right blendshape names (swapped relative to
    // user anatomy: winking the user's right eye / screen-right drives EyeBlinkLeft).
    // Studio rigs place _L parts on screen-right and _R parts on screen-left, so mirror=true
    // maps L -> L and R -> R directly while mirror=false swaps L <-> R.
    const vtsBlinkL = bs.eyeBlinkLeft ?? 0;
    const vtsBlinkR = bs.eyeBlinkRight ?? 0;
    const wideL = bs.eyeWideLeft ?? 0;
    const wideR = bs.eyeWideRight ?? 0;

    const rawEyeOpenL = clamp(1 - vtsBlinkL * 1.28 * eyeSens + wideL * 0.24, 0, 1.15);
    const rawEyeOpenR = clamp(1 - vtsBlinkR * 1.28 * eyeSens + wideR * 0.24, 0, 1.15);
    const mappedEyeLOpen = config.mirror ? rawEyeOpenL : rawEyeOpenR;
    const mappedEyeROpen = config.mirror ? rawEyeOpenR : rawEyeOpenL;


    // Eyebrows
    const browUpInner = bs.browInnerUp ?? 0;
    const browUpL = bs.browOuterUpLeft ?? 0;
    const browUpR = bs.browOuterUpRight ?? 0;
    const browDownL = bs.browDownLeft ?? 0;
    const browDownR = bs.browDownRight ?? 0;
    const rawBrowLY = clamp((browUpL * 0.65 + browUpInner * 0.45 - browDownL * 1.05) * 1.15, -1, 1);
    const rawBrowRY = clamp((browUpR * 0.65 + browUpInner * 0.45 - browDownR * 1.05) * 1.15, -1, 1);
    const rawBrowLAngle = clamp((browUpInner - browDownL) * 0.8, -1, 1);
    const rawBrowRAngle = clamp((browUpInner - browDownR) * 0.8, -1, 1);
    const rawBrowLForm = clamp((browUpL + browUpInner * 0.45 - browDownL) * 0.75, -1, 1);
    const rawBrowRForm = clamp((browUpR + browUpInner * 0.45 - browDownR) * 0.75, -1, 1);

    // Mouth, Jaw, Cheek & Eye-Smile ARKit Channels (VTS iOS swapped L/R naming)
    const mouthCheek = computeArkitMouthCheekParams({
      profile: 'iphone',
      blendShapes: bs,
      calibratedJawOpen: this.calibration.jawOpen,
      mouthSensitivity: mouthSens,
      mirror: config.mirror,
    });
    const tongueOut = mapIphoneTongueOut(bs.tongueOut ?? 0, mouthSens);
    const mouthOpenY = coupleMouthOpenWithTongueOut(mouthCheek.mouthOpenY, tongueOut);
    const fineMouth = mapVBridgerFineMouthAndNose(bs, {
      source: 'iphone',
      mouthSensitivity: mouthSens,
      screenRightSign,
    });

    const target: Partial<ParamValues> = {
      ParamAngleX: yawDeg,
      ParamAngleY: pitchDeg,
      ParamAngleZ: rollDeg,
      ParamBodyAngleX: clamp(yawDeg * 0.38 + posLeanX * 0.5, -15, 15),
      ParamBodyAngleY: clamp(pitchDeg * 0.24, -10, 10),
      ParamBodyAngleZ: clamp(rollDeg * 0.44 + posLeanX * 0.35, -12, 12),
      ParamBodyPosX: bodyPosX,
      ParamBodyPosY: bodyPosY,
      ParamBodyPosZ: bodyPosZ,
      ParamEyeLOpen: mappedEyeLOpen,
      ParamEyeROpen: mappedEyeROpen,
      ParamEyeLSmile: mouthCheek.eyeLSmile,
      ParamEyeRSmile: mouthCheek.eyeRSmile,
      ParamEyeBallX: eyeGaze.gazeX,
      ParamEyeBallY: eyeGaze.gazeY,
      ParamEyeBallDiffX: eyeGaze.diffX,
      ParamEyeBallDiffY: eyeGaze.diffY,
      ParamBrowLY: config.mirror ? rawBrowLY : rawBrowRY,
      ParamBrowRY: config.mirror ? rawBrowRY : rawBrowLY,
      ParamBrowLAngle: config.mirror ? rawBrowLAngle : rawBrowRAngle,
      ParamBrowRAngle: config.mirror ? rawBrowRAngle : rawBrowLAngle,
      ParamBrowLForm: config.mirror ? rawBrowLForm : rawBrowRForm,
      ParamBrowRForm: config.mirror ? rawBrowRForm : rawBrowLForm,
      ParamMouthOpenY: mouthOpenY,
      ParamMouthForm: mouthCheek.mouthForm,
      ParamMouthFunnel: mouthCheek.mouthFunnel,
      ParamMouthPucker: mouthCheek.mouthPucker,
      ParamMouthX: clamp(mouthCheek.mouthX + fineMouth.asymmetricMouthX, -1, 1),
      ParamCheekPuff: mouthCheek.cheekPuff,
      ParamCheek: mouthCheek.cheek,
      ParamMouthTongueOut: tongueOut,
      ParamMouthPress: fineMouth.mouthPress,
      ParamMouthShrug: fineMouth.mouthShrug,
      ParamMouthUpperUp: fineMouth.mouthUpperUp,
      ParamMouthLowerDown: fineMouth.mouthLowerDown,
      ParamNoseSneer: fineMouth.noseSneer,
    };

    const baseMinCutoff = 0.85 + (1 - config.smoothing) * 4.2;
    const baseBeta = 0.03 + (1 - config.smoothing) * 0.16;

    for (const key of Object.keys(target) as ParamId[]) {
      const val = target[key]!;
      let f = this.filters.get(key);
      const isEyeDiff = key === 'ParamEyeBallDiffX' || key === 'ParamEyeBallDiffY';
      const isSnappy = !isEyeDiff && (key.includes('Eye') || key.includes('Mouth'));
      const isPos = key.startsWith('ParamBodyPos');
      const minC = isSnappy ? baseMinCutoff * 1.75 : isPos ? baseMinCutoff * 0.78 : baseMinCutoff;
      const beta = isSnappy ? baseBeta * 1.9 : isPos ? baseBeta * 0.72 : baseBeta;
      if (!f) {
        f = new OneEuroFilter(minC, beta);
        this.filters.set(key, f);
      } else {
        f.setParams(minC, beta);
      }
      this.smoothed[key] = f.filter(val, dt);
    }

    return {
      params: this.smoothed,
      telemetry: {
        active: true,
        fps: this.status.pps || pkt.pps || 60,
        faceDetected: true,
        confidence: 0.99,
        headYaw: yawDeg,
        headPitch: pitchDeg,
        headRoll: rollDeg,
        jawOpen: mouthOpenY,
        // Telemetry reports anatomical left/right blinks (matching WebcamFaceTracker's fresh-frame path).
        eyeBlinkL: vtsBlinkR,
        eyeBlinkR: vtsBlinkL,
      },
    };
  }
}
