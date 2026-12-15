/// <reference types="vite/client" />
import { DEFAULT_CHARACTER_ID } from '../characters/registry';
import type {
  PetBridgeMessage,
  PetCommandAction,
  PetRuntimeStatus,
  PetSyncState,
} from '../types/petBridge';

export const UNAVAILABLE_PET_STATUS: PetRuntimeStatus = {
  available: false,
  open: false,
  visible: false,
  clickThroughLocked: false,
  characterId: DEFAULT_CHARACTER_ID,
  webcamActive: false,
  audioActive: false,
  electronAvailable: false,
};

async function parseJsonIfPresent(res: Response): Promise<Record<string, unknown> | null> {
  const ct = res.headers.get('content-type') || '';
  if (!ct.toLowerCase().includes('application/json')) {
    return null;
  }
  try {
    const data = await res.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

export async function fetchPetStatus(): Promise<PetRuntimeStatus> {
  // Bridge plugin only exists in Vite dev server; skip network probe in production/static builds
  if (!import.meta.env.DEV) {
    return UNAVAILABLE_PET_STATUS;
  }
  try {
    const res = await fetch('/api/pet/status', { cache: 'no-store' });
    if (!res.ok) return UNAVAILABLE_PET_STATUS;
    const data = await parseJsonIfPresent(res);
    if (!data || data.available !== true) return UNAVAILABLE_PET_STATUS;
    return {
      available: true,
      open: Boolean(data.open),
      visible: Boolean(data.visible),
      clickThroughLocked: Boolean(data.clickThroughLocked),
      characterId: typeof data.characterId === 'string' ? data.characterId : DEFAULT_CHARACTER_ID,
      webcamActive: Boolean(data.webcamActive),
      audioActive: Boolean(data.audioActive),
      electronAvailable: data.electronAvailable !== false,
    };
  } catch {
    return UNAVAILABLE_PET_STATUS;
  }
}

export async function requestOpenPet(
  state: PetSyncState
): Promise<{ ok: boolean; status?: PetRuntimeStatus; error?: string }> {
  try {
    const res = await fetch('/api/pet/open', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ state }),
    });
    const data = await parseJsonIfPresent(res);
    if (!data) {
      return { ok: false, error: `HTTP_${res.status}` };
    }
    return {
      ok: Boolean(data.ok) && res.ok,
      status: data.status as PetRuntimeStatus | undefined,
      error: typeof data.error === 'string' ? data.error : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function requestClosePet(): Promise<{ ok: boolean; status?: PetRuntimeStatus }> {
  try {
    const res = await fetch('/api/pet/close', { method: 'POST' });
    const data = await parseJsonIfPresent(res);
    return {
      ok: Boolean(data?.ok) && res.ok,
      status: data?.status as PetRuntimeStatus | undefined,
    };
  } catch {
    return { ok: false };
  }
}

export async function requestPetCommand(
  action: PetCommandAction
): Promise<{ ok: boolean; status?: PetRuntimeStatus }> {
  try {
    const res = await fetch('/api/pet/command', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });
    const data = await parseJsonIfPresent(res);
    return {
      ok: Boolean(data?.ok) && res.ok,
      status: data?.status as PetRuntimeStatus | undefined,
    };
  } catch {
    return { ok: false };
  }
}

export class PetBridgeSocket {
  private readonly role: 'studio' | 'pet';
  private readonly onMessage: (msg: PetBridgeMessage) => void;
  private readonly onConnectionChange?: (connected: boolean) => void;
  private ws: WebSocket | null = null;
  private disposed = false;
  private reconnectTimer: number | null = null;
  private retryDelayMs = 600;
  private pendingQueue: PetBridgeMessage[] = [];

  constructor(
    role: 'studio' | 'pet',
    onMessage: (msg: PetBridgeMessage) => void,
    onConnectionChange?: (connected: boolean) => void
  ) {
    this.role = role;
    this.onMessage = onMessage;
    this.onConnectionChange = onConnectionChange;
    this.connect();
  }

  private getWsUrl(): string {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    return `${proto}//${window.location.host}/pet-ws?role=${this.role}`;
  }

  private connect(): void {
    if (this.disposed) return;
    try {
      const ws = new WebSocket(this.getWsUrl());
      this.ws = ws;

      ws.addEventListener('open', () => {
        if (this.disposed || this.ws !== ws) return;
        this.retryDelayMs = 600;
        this.onConnectionChange?.(true);
        const queued = this.pendingQueue.splice(0, this.pendingQueue.length);
        for (const msg of queued) {
          this.send(msg);
        }
      });

      ws.addEventListener('message', (event) => {
        if (this.disposed || this.ws !== ws) return;
        try {
          const parsed = JSON.parse(String(event.data)) as PetBridgeMessage;
          if (parsed && typeof parsed.type === 'string') {
            this.onMessage(parsed);
          }
        } catch {
          // Ignore malformed JSON frames
        }
      });

      const scheduleReconnect = () => {
        if (this.ws === ws) {
          this.ws = null;
        }
        this.onConnectionChange?.(false);
        if (this.disposed) return;
        if (this.reconnectTimer !== null) return;
        const delay = this.retryDelayMs;
        this.retryDelayMs = Math.min(4000, Math.round(this.retryDelayMs * 1.5));
        this.reconnectTimer = window.setTimeout(() => {
          this.reconnectTimer = null;
          this.connect();
        }, delay);
      };

      ws.addEventListener('close', scheduleReconnect);
      ws.addEventListener('error', () => {
        ws.close();
      });
    } catch {
      this.onConnectionChange?.(false);
    }
  }

  public send(msg: PetBridgeMessage): void {
    if (this.disposed) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      try {
        this.ws.send(JSON.stringify(msg));
      } catch {
        // Ignore transient send errors
      }
      return;
    }
    // Keep only non-high-frequency messages queued before connection opens
    if (msg.type !== 'frame:params' && msg.type !== 'pet:telemetry') {
      if (this.pendingQueue.length >= 16) {
        this.pendingQueue.shift();
      }
      this.pendingQueue.push(msg);
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
    this.pendingQueue = [];
  }
}
