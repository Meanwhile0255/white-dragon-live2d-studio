import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { WebSocketServer } from 'ws';
import {
  createAgentDriverCore,
  isAgentDriverWsPath,
  isAuthorizedLocalRequest,
} from './agentDriverCore.ts';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');

export function agentDriverPlugin(): Plugin {
  return {
    name: 'langcore-agent-driver-bridge',
    apply: 'serve',
    configureServer(server) {
      const allowLan = process.env.AGENT_DRIVER_ALLOW_LAN === '1';
      const core = createAgentDriverCore({
        projectRoot: PROJECT_ROOT,
        allowLan,
      });

      server.middlewares.use((req, res, next) => {
        if (!req.url || !req.url.startsWith('/api/agent')) {
          next();
          return;
        }
        void core
          .handleHttpRequest(req, res)
          .then((handled) => {
            if (!handled) next();
          })
          .catch((err) => next(err));
      });

      const wss = new WebSocketServer({ noServer: true });
      server.httpServer?.on('upgrade', (req, socket, head) => {
        if (!isAgentDriverWsPath(req.url)) {
          return;
        }
        if (!isAuthorizedLocalRequest(req, allowLan)) {
          socket.destroy();
          return;
        }
        const parsed = new URL(req.url || '/ws/agent-driver', 'http://localhost');
        const roleParam = parsed.searchParams.get('role');
        const role = roleParam === 'pet' ? 'pet' : 'studio';
        wss.handleUpgrade(req, socket, head, (ws) => {
          core.handleWsConnection(ws, role);
        });
      });

      server.httpServer?.once('close', () => {
        wss.close();
        void core.dispose();
      });
    },
  };
}
