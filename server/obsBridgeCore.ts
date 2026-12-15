import type { IncomingMessage, ServerResponse } from 'node:http';
import {
  OBS_STATUS_PATH,
  OBS_WS_PATH,
  type ObsBridgeMessage,
  type ObsBridgeRole,
  type ObsBridgeStatus,
  type ObsLiveFrame,
  type ObsStageSnapshot,
} from '../src/types/obsBridge.ts';

export interface ObsWsLike {
  readyState: number;
  send(data: string): void;
  on(event: 'message', cb: (data: Buffer | string) => void): void;
  on(event: 'close', cb: () => void): void;
  on(event: 'error', cb: (err: Error) => void): void;
  close?: () => void;
}

export interface ObsBridgeCoreOptions {
  allowLan?: boolean;
  maxPayloadBytes?: number;
}

export interface ObsBridgeCore {
  getStatus(): ObsBridgeStatus;
  handleHttpRequest(req: IncomingMessage, res: ServerResponse): boolean;
  handleWsConnection(ws: ObsWsLike, role: ObsBridgeRole): void;
  dispose(): void;
}

const WS_OPEN = 1;
const DEFAULT_MAX_PAYLOAD_BYTES = 6 * 1024 * 1024;

export function isObsWsUpgradePath(url: string | undefined): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url, 'http://localhost');
    return parsed.pathname === OBS_WS_PATH;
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

export function isLoopbackAddress(remoteAddress: string | undefined): boolean {
  if (!remoteAddress) return false;
  const normalized = remoteAddress.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1' ||
    normalized === 'localhost'
  );
}

export function isAllowedObsOrigin(origin: string | undefined, allowLan = false): boolean {
  if (!origin) return true;
  if (allowLan) return true;
  try {
    const parsed = new URL(origin);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function isAuthorizedObsRequest(
  req: Pick<IncomingMessage, 'headers' | 'socket'>,
  allowLan = false
): boolean {
  if (allowLan) return true;
  if (!isLoopbackAddress(req.socket?.remoteAddress)) return false;
  if (!isLocalHostHeader(req.headers.host)) return false;
  const originHeader = Array.isArray(req.headers.origin)
    ? req.headers.origin[0]
    : req.headers.origin;
  return isAllowedObsOrigin(originHeader, false);
}

function sendJson(res: ServerResponse, statusCode: number, payload: unknown): void {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(payload));
}

function safeSendRaw(ws: ObsWsLike, encoded: string): void {
  if (ws.readyState !== WS_OPEN) return;
  try {
    ws.send(encoded);
  } catch {
    // Ignore transient closed-socket write errors
  }
}

function safeSend(ws: ObsWsLike, msg: ObsBridgeMessage): void {
  if (ws.readyState !== WS_OPEN) return;
  safeSendRaw(ws, JSON.stringify(msg));
}

function isValidLiveFrame(value: unknown): value is ObsLiveFrame {
  if (!value || typeof value !== 'object') return false;
  const frame = value as Record<string, unknown>;
  return Array.isArray(frame.params) && typeof frame.ts === 'number' && Number.isFinite(frame.ts);
}

function isValidStageSnapshot(value: unknown): value is ObsStageSnapshot {
  if (!value || typeof value !== 'object') return false;
  const state = value as Record<string, unknown>;
  if (typeof state.characterId !== 'string' || !state.characterId) return false;
  if (!state.view || typeof state.view !== 'object') return false;
  const view = state.view as Record<string, unknown>;
  return (
    Number.isFinite(view.zoom) &&
    Number.isFinite(view.panX) &&
    Number.isFinite(view.panY)
  );
}

export function createObsBridgeCore(options: ObsBridgeCoreOptions = {}): ObsBridgeCore {
  const allowLan = Boolean(options.allowLan);
  const maxPayloadBytes = options.maxPayloadBytes ?? DEFAULT_MAX_PAYLOAD_BYTES;

  const studioClients = new Set<ObsWsLike>();
  const obsClients = new Set<ObsWsLike>();

  let primaryStudio: ObsWsLike | null = null;
  let cachedState: ObsStageSnapshot | null = null;
  let cachedFrame: ObsLiveFrame | null = null;

  function pickFallbackPrimaryStudio(): ObsWsLike | null {
    let last: ObsWsLike | null = null;
    for (const client of studioClients) {
      last = client;
    }
    return last;
  }

  function getStatus(): ObsBridgeStatus {
    return {
      available: true,
      studioCount: studioClients.size,
      obsCount: obsClients.size,
    };
  }

  function broadcastTo(targets: Set<ObsWsLike>, msg: ObsBridgeMessage): void {
    if (targets.size === 0) return;
    const encoded = JSON.stringify(msg);
    for (const client of targets) {
      safeSendRaw(client, encoded);
    }
  }

  function broadcastStatusToStudios(): void {
    if (studioClients.size === 0) return;
    const base = getStatus();
    for (const client of studioClients) {
      safeSend(client, {
        type: 'obs:status',
        status: { ...base, isPrimary: client === primaryStudio },
      });
    }
  }

  function handleWsConnection(ws: ObsWsLike, role: ObsBridgeRole): void {
    if (role === 'studio') {
      const wasEmpty = studioClients.size === 0;
      studioClients.add(ws);
      primaryStudio = ws;
      broadcastStatusToStudios();
      if (wasEmpty) {
        broadcastTo(obsClients, { type: 'studio:connection', connected: true });
      }
    } else {
      obsClients.add(ws);
      safeSend(ws, { type: 'studio:connection', connected: studioClients.size > 0 });
      if (cachedState) {
        safeSend(ws, { type: 'state:sync', state: cachedState });
      }
      if (cachedFrame && studioClients.size > 0) {
        safeSend(ws, { type: 'frame:params', frame: cachedFrame });
      }
      broadcastStatusToStudios();
    }

    ws.on('message', (raw: Buffer | string) => {
      if (role !== 'studio') return;
      const byteLen = typeof raw === 'string' ? Buffer.byteLength(raw, 'utf8') : raw.length;
      if (byteLen > maxPayloadBytes) return;

      let msg: ObsBridgeMessage;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8')) as ObsBridgeMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'state:sync') {
        if (!isValidStageSnapshot(msg.state)) return;
        const promoted = primaryStudio !== ws;
        primaryStudio = ws;
        cachedState = msg.state;
        broadcastTo(obsClients, { type: 'state:sync', state: cachedState });
        if (promoted) {
          broadcastStatusToStudios();
        }
        return;
      }

      if (msg.type === 'frame:params') {
        if (!isValidLiveFrame(msg.frame)) return;
        if (primaryStudio === null) {
          primaryStudio = ws;
          broadcastStatusToStudios();
        } else if (primaryStudio !== ws) {
          return;
        }
        cachedFrame = msg.frame;
        broadcastTo(obsClients, { type: 'frame:params', frame: cachedFrame });
      }
    });

    const onDisconnect = () => {
      if (role === 'studio') {
        if (!studioClients.delete(ws)) return;
        if (primaryStudio === ws) {
          primaryStudio = pickFallbackPrimaryStudio();
        }
        if (studioClients.size === 0) {
          cachedFrame = null;
          broadcastTo(obsClients, { type: 'studio:connection', connected: false });
        } else {
          broadcastStatusToStudios();
        }
      } else {
        if (!obsClients.delete(ws)) return;
        broadcastStatusToStudios();
      }
    };

    ws.on('close', onDisconnect);
    ws.on('error', () => {
      onDisconnect();
    });
  }

  function handleHttpRequest(req: IncomingMessage, res: ServerResponse): boolean {
    const method = (req.method || 'GET').toUpperCase();
    let pathname = '';
    try {
      pathname = new URL(req.url || '/', 'http://localhost').pathname;
    } catch {
      return false;
    }

    if (pathname !== OBS_STATUS_PATH) {
      return false;
    }

    if (!isAuthorizedObsRequest(req, allowLan)) {
      sendJson(res, 403, { error: 'LOCALHOST_ONLY' });
      return true;
    }

    if (method === 'GET') {
      sendJson(res, 200, getStatus());
      return true;
    }

    sendJson(res, 405, { error: 'METHOD_NOT_ALLOWED' });
    return true;
  }

  function dispose(): void {
    for (const ws of studioClients) {
      ws.close?.();
    }
    for (const ws of obsClients) {
      ws.close?.();
    }
    studioClients.clear();
    obsClients.clear();
    primaryStudio = null;
    cachedState = null;
    cachedFrame = null;
  }

  return {
    getStatus,
    handleHttpRequest,
    handleWsConnection,
    dispose,
  };
}
