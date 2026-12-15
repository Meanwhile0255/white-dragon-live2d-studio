import type { IncomingMessage, ServerResponse } from 'node:http';
import type {
  PetBridgeMessage,
  PetCommandAction,
  PetRuntimeStatus,
  PetSyncState,
} from '../src/types/petBridge.ts';

export interface WsLike {
  readyState: number;
  send(data: string): void;
  on(event: 'message', cb: (data: Buffer | string) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
  close?: () => void;
}

export interface PetProcessLauncher {
  isElectronAvailable(): boolean;
  isRunning(): boolean;
  open(devOrigin: string, characterId?: string): Promise<void>;
  close(): Promise<void>;
  sendCommand(action: PetCommandAction): void;
}

export interface PetBridgeCore {
  getStatus(): PetRuntimeStatus;
  notifyProcessExited(): void;
  handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    devOrigin: string
  ): Promise<boolean>;
  handleWsConnection(ws: WsLike, role: 'studio' | 'pet'): void;
  dispose(): Promise<void>;
}

const WS_OPEN = 1;

export function isPetWsUpgradePath(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, 'http://localhost');
    return parsed.pathname === '/pet-ws';
  } catch {
    return false;
  }
}

export function isLocalHostHeader(host: string | undefined): boolean {
  if (!host) return false;
  const lower = host.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower.startsWith('localhost:') ||
    lower === '127.0.0.1' ||
    lower.startsWith('127.0.0.1:') ||
    lower === '[::1]' ||
    lower.startsWith('[::1]:')
  );
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function readJsonBody(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve) => {
    const chunks: Buffer[] = [];
    let size = 0;
    const MAX_BODY = 1024 * 1024;
    req.on('data', (chunk: Buffer | string) => {
      const buf = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
      size += buf.length;
      if (size <= MAX_BODY) chunks.push(buf);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : {});
      } catch {
        resolve({});
      }
    });
    req.on('error', () => resolve({}));
  });
}

function safeSend(ws: WsLike, msg: PetBridgeMessage): void {
  if (ws.readyState !== WS_OPEN) return;
  try {
    ws.send(JSON.stringify(msg));
  } catch {
    // Ignore transient closed-socket write errors
  }
}

export function createPetBridgeCore(launcher: PetProcessLauncher): PetBridgeCore {
  const studioClients = new Set<WsLike>();
  const petClients = new Set<WsLike>();

  let cachedState: PetSyncState | null = null;
  let visible = true;
  let clickThroughLocked = false;
  let characterId = 'langcore';
  let webcamActive = false;
  let audioActive = false;

  function getStatus(): PetRuntimeStatus {
    const running = launcher.isRunning();
    return {
      available: true,
      open: running,
      visible: running ? visible : false,
      clickThroughLocked: running ? clickThroughLocked : false,
      characterId,
      webcamActive: running ? webcamActive : false,
      audioActive: running ? audioActive : false,
      electronAvailable: launcher.isElectronAvailable(),
    };
  }

  function broadcastTo(targets: Set<WsLike>, msg: PetBridgeMessage): void {
    for (const client of targets) {
      safeSend(client, msg);
    }
  }

  function broadcastStatus(): void {
    broadcastTo(studioClients, { type: 'pet:status', status: getStatus() });
  }

  function notifyProcessExited(): void {
    visible = false;
    clickThroughLocked = false;
    webcamActive = false;
    audioActive = false;
    broadcastStatus();
  }

  function handleWsConnection(ws: WsLike, role: 'studio' | 'pet'): void {
    if (role === 'studio') {
      studioClients.add(ws);
      safeSend(ws, { type: 'pet:status', status: getStatus() });
      if (studioClients.size === 1) {
        broadcastTo(petClients, { type: 'studio:connection', connected: true });
      }
    } else {
      petClients.add(ws);
      if (cachedState) {
        safeSend(ws, { type: 'state:sync', state: cachedState });
      }
      safeSend(ws, { type: 'studio:connection', connected: studioClients.size > 0 });
    }

    ws.on('message', (raw) => {
      let msg: PetBridgeMessage;
      try {
        msg = JSON.parse(String(raw)) as PetBridgeMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (role === 'studio') {
        if (msg.type === 'state:sync') {
          const prevWebcam = cachedState?.webcamEnabled;
          const prevAudio = cachedState?.audioLipSyncEnabled;
          cachedState = {
            ...msg.state,
            webcamEnabled:
              typeof msg.state.webcamEnabled === 'boolean' ? msg.state.webcamEnabled : prevWebcam,
            audioLipSyncEnabled:
              typeof msg.state.audioLipSyncEnabled === 'boolean'
                ? msg.state.audioLipSyncEnabled
                : prevAudio,
          };
          characterId = msg.state.characterId || characterId;
          broadcastTo(petClients, msg);
        } else if (msg.type === 'tracking:command' || msg.type === 'frame:params') {
          broadcastTo(petClients, msg);
        }
      } else {
        if (msg.type === 'pet:status') {
          visible = msg.status.visible;
          clickThroughLocked = msg.status.clickThroughLocked;
          characterId = msg.status.characterId || characterId;
          webcamActive = msg.status.webcamActive;
          audioActive = msg.status.audioActive;
          if (cachedState) {
            cachedState = {
              ...cachedState,
              webcamEnabled: webcamActive,
              audioLipSyncEnabled: audioActive,
            };
          }
          broadcastStatus();
        } else if (msg.type === 'pet:character-changed') {
          characterId = msg.characterId;
          if (cachedState) {
            cachedState = { ...cachedState, characterId: msg.characterId };
          }
          broadcastTo(studioClients, msg);
          broadcastStatus();
        } else if (msg.type === 'pet:telemetry') {
          broadcastTo(studioClients, msg);
        }
      }
    });

    const onDisconnect = () => {
      if (role === 'studio') {
        studioClients.delete(ws);
        if (studioClients.size === 0) {
          broadcastTo(petClients, { type: 'studio:connection', connected: false });
        }
      } else {
        petClients.delete(ws);
      }
    };

    ws.on('close', onDisconnect);
    ws.on('error', () => {
      onDisconnect();
    });
  }

  async function handleHttpRequest(
    req: IncomingMessage,
    res: ServerResponse,
    devOrigin: string
  ): Promise<boolean> {
    const rawUrl = req.url || '';
    const pathname = new URL(rawUrl, 'http://localhost').pathname;
    if (!pathname.startsWith('/api/pet/')) {
      return false;
    }

    if (!isLocalHostHeader(req.headers.host)) {
      sendJson(res, 403, { ok: false, error: 'LOCAL_ONLY' });
      return true;
    }

    if (req.method === 'GET' && pathname === '/api/pet/status') {
      sendJson(res, 200, getStatus());
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/pet/open') {
      const body = await readJsonBody(req);
      const state = body.state as PetSyncState | undefined;
      if (state && typeof state === 'object') {
        cachedState = state;
        if (typeof state.characterId === 'string') {
          characterId = state.characterId;
        }
      }

      if (launcher.isRunning()) {
        visible = true;
        launcher.sendCommand('show');
        broadcastTo(petClients, { type: 'pet:command', action: 'show' });
        if (cachedState) {
          broadcastTo(petClients, { type: 'state:sync', state: cachedState });
        }
        broadcastStatus();
        sendJson(res, 200, { ok: true, status: getStatus() });
        return true;
      }

      try {
        await launcher.open(devOrigin, characterId);
        visible = true;
        clickThroughLocked = false;
        broadcastStatus();
        sendJson(res, 200, { ok: true, status: getStatus() });
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const code = message.includes('ELECTRON_NOT_INSTALLED') ? 503 : 500;
        sendJson(res, code, { ok: false, error: message, status: getStatus() });
      }
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/pet/close') {
      broadcastTo(petClients, { type: 'pet:command', action: 'quit' });
      await launcher.close();
      visible = false;
      clickThroughLocked = false;
      webcamActive = false;
      audioActive = false;
      broadcastStatus();
      sendJson(res, 200, { ok: true, status: getStatus() });
      return true;
    }

    if (req.method === 'POST' && pathname === '/api/pet/command') {
      const body = await readJsonBody(req);
      const action = body.action as PetCommandAction | undefined;
      const validActions: PetCommandAction[] = [
        'show',
        'toggle-visible',
        'toggle-lock',
        'reset-bounds',
        'quit',
      ];
      if (!action || !validActions.includes(action)) {
        sendJson(res, 400, { ok: false, error: 'INVALID_ACTION' });
        return true;
      }
      if (!launcher.isRunning()) {
        sendJson(res, 409, { ok: false, error: 'PET_NOT_RUNNING', status: getStatus() });
        return true;
      }
      if (action === 'toggle-visible') {
        visible = !visible;
      } else if (action === 'toggle-lock') {
        clickThroughLocked = !clickThroughLocked;
      }
      launcher.sendCommand(action);
      broadcastTo(petClients, { type: 'pet:command', action });
      broadcastStatus();
      sendJson(res, 200, { ok: true, status: getStatus() });
      return true;
    }

    sendJson(res, 404, { ok: false, error: 'NOT_FOUND' });
    return true;
  }

  async function dispose(): Promise<void> {
    if (launcher.isRunning()) {
      await launcher.close();
    }
    for (const c of studioClients) c.close?.();
    for (const c of petClients) c.close?.();
    studioClients.clear();
    petClients.clear();
  }

  return {
    getStatus,
    notifyProcessExited,
    handleHttpRequest,
    handleWsConnection,
    dispose,
  };
}
