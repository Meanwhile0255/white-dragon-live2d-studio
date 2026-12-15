import type { ParamId } from './live2d.ts';

export type AgentClientRole = 'studio' | 'pet';

export type AgentTarget = 'primary' | 'studio' | 'pet' | 'all';

export type AgentPerformMode = 'queue' | 'interrupt';

export type AgentSemanticState =
  | 'idle'
  | 'listening'
  | 'thinking'
  | 'speaking'
  | 'working'
  | 'error';

export type AgentEase = 'linear' | 'easeIn' | 'easeOut' | 'easeInOut';

export interface AgentKeyframe {
  /** Time offset in seconds from clip start (>= 0). */
  t: number;
  /** Easing function applied when interpolating into this keyframe. */
  ease?: AgentEase;
  /** Partial Live2D parameter overrides at this timestamp. */
  params: Partial<Record<ParamId, number>>;
}

export interface AgentSpeechSpec {
  /** Transcript text used to synthesize AIUEO viseme mouth shapes. */
  text?: string;
  /** HTTP/relative audio URL (e.g. `/api/agent/audio/line1.wav`). */
  audioUrl?: string;
  /** Base64-encoded audio clip (WAV/MP3/OGG/WebM) for zero-temp-file TTS injection. */
  audioBase64?: string;
  /** MIME type for `audioBase64` (defaults to `audio/wav`). */
  audioMime?: string;
  /** Speech rate multiplier for text-derived visemes (0.5 - 2.5, default 1). */
  rate?: number;
  /** Optional explicit speech duration in seconds (useful for silent text-only visemes). */
  durationSec?: number;
}

export interface AgentRecordSpec {
  /** Relative output path confined inside `exports/` and ending with `.webm`. */
  outputPath: string;
  /** Target capture frame rate (15 - 60, default 30). */
  fps?: number;
  /** Optional MediaRecorder video bitrate in bits/sec (default 6_000_000). */
  videoBitsPerSecond?: number;
  /** Optional preferred MediaRecorder MIME type. */
  mimeType?: string;
}

export interface AgentPerformRequest {
  requestId?: string;
  /** Which connected client(s) should execute this clip (default `'primary'`). */
  target?: AgentTarget;
  /** `'queue'` appends to FIFO queue (default); `'interrupt'` cancels active clip and plays immediately. */
  mode?: AgentPerformMode;
  /** Optional character pack ID to switch to before playing. */
  characterId?: string;
  /** Optional expression preset ID to apply for this clip. */
  expression?: string;
  /** Optional declarative prop / part visibility toggles. */
  props?: Record<string, boolean>;
  /** Optional TTS audio + viseme lip-sync specification. */
  speech?: AgentSpeechSpec;
  /** Optional parameter keyframe timeline. */
  keyframes?: AgentKeyframe[];
  /** Optional explicit clip duration in seconds. */
  durationSec?: number;
  /** Optional transparent WebM canvas recording specification. */
  record?: AgentRecordSpec;
}

export interface AgentStateRequest {
  requestId?: string;
  target?: AgentTarget;
  state?: AgentSemanticState;
  characterId?: string;
  expression?: string;
  props?: Record<string, boolean>;
  /** Optional persistent parameter overrides while this semantic state is active. Pass `null` to clear overrides explicitly. */
  params?: Partial<Record<ParamId, number>> | null;
}

export interface AgentInterruptRequest {
  requestId?: string;
  target?: AgentTarget;
  /** When true, also resets semantic state back to `'idle'`. */
  resetState?: boolean;
}

export interface AgentPropCapability {
  id: string;
  label: string;
  labelZh?: string;
  visible: boolean;
}

export interface AgentClientCapabilities {
  role: AgentClientRole;
  characterId: string;
  availableCharacters: string[];
  expressions: string[];
  props: AgentPropCapability[];
  canRecord: boolean;
  /** True when this client has paused local playback (e.g. Studio while Desktop Pet owns rendering). */
  paused?: boolean;
}

export interface AgentClientInfo extends AgentClientCapabilities {
  clientId: string;
  primary: boolean;
  connectedAt: number;
}

export type AgentEventKind =
  | 'queued'
  | 'started'
  | 'done'
  | 'interrupted'
  | 'exported'
  | 'state'
  | 'error';

export interface AgentRuntimeEvent {
  clientId?: string;
  role?: AgentClientRole;
  event: AgentEventKind;
  requestId?: string;
  queueLength?: number;
  state?: AgentSemanticState;
  outputPath?: string;
  detail?: string;
  ts: number;
}

export type AgentDriverClientMessage =
  | {
      type: 'hello';
      capabilities: AgentClientCapabilities;
    }
  | {
      type: 'capabilities';
      capabilities: AgentClientCapabilities;
    }
  | {
      type: 'event';
      event: AgentEventKind;
      requestId?: string;
      queueLength?: number;
      state?: AgentSemanticState;
      outputPath?: string;
      detail?: string;
      ts: number;
    };

export type AgentDriverServerMessage =
  | {
      type: 'welcome';
      clientId: string;
      primary: boolean;
    }
  | {
      type: 'role:primary';
      primary: boolean;
    }
  | {
      type: 'perform';
      requestId: string;
      mode: AgentPerformMode;
      payload: AgentPerformRequest;
      allowAudio: boolean;
      allowRecord: boolean;
    }
  | {
      type: 'state';
      requestId: string;
      payload: AgentStateRequest;
    }
  | {
      type: 'interrupt';
      requestId: string;
      resetState: boolean;
    };

export interface AgentStatusResponse {
  ok: true;
  connectedClients: number;
  primaryClientId: string | null;
  clients: AgentClientInfo[];
  state: AgentSemanticState;
  activeRequestId: string | null;
  queueLength: number;
  lastEvent: AgentRuntimeEvent | null;
}
