import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import {
  createObsBridgeCore,
  isAuthorizedObsRequest,
  isObsWsUpgradePath,
} from './obsBridgeCore.ts';

interface MinimalServer {
  middlewares: {
    use: (
      handler: (req: IncomingMessage, res: ServerResponse, next: (err?: unknown) => void) => void
    ) => void;
  };
  httpServer?: {
    on: (
      event: 'upgrade',
      listener: (req: IncomingMessage, socket: import('node:stream').Duplex, head: Buffer) => void
    ) => void;
    once: (event: 'close', listener: () => void) => void;
  } | null;
}

function attachObsBridge(server: MinimalServer): void {
  const allowLan = process.env.OBS_BRIDGE_ALLOW_LAN === '1';
  const core = createObsBridgeCore({ allowLan });

  server.middlewares.use((req, res, next) => {
    if (!req.url || !req.url.startsWith('/api/obs/')) {
      next();
      return;
    }
    const handled = core.handleHttpRequest(req, res);
    if (!handled) {
      next();
    }
  });

  const wss = new WebSocketServer({ noServer: true, maxPayload: 6 * 1024 * 1024 });
  server.httpServer?.on('upgrade', (req, socket, head) => {
    if (!isObsWsUpgradePath(req.url)) {
      return;
    }
    if (!isAuthorizedObsRequest(req, allowLan)) {
      socket.destroy();
      return;
    }
    const parsed = new URL(req.url || '/ws/obs-mirror', 'http://localhost');
    const role = parsed.searchParams.get('role') === 'obs' ? 'obs' : 'studio';
    wss.handleUpgrade(req, socket, head, (ws) => {
      core.handleWsConnection(ws, role);
    });
  });

  server.httpServer?.once('close', () => {
    wss.close();
    core.dispose();
  });
}

export function obsBridgePlugin(): Plugin {
  return {
    name: 'langcore-obs-mirror-bridge',
    configureServer(server) {
      attachObsBridge(server);
    },
    configurePreviewServer(server) {
      attachObsBridge(server);
    },
  };
}
