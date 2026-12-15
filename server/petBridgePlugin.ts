import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AddressInfo } from 'node:net';
import type { Plugin, ViteDevServer } from 'vite';
import { WebSocketServer } from 'ws';
import type { PetCommandAction } from '../src/types/petBridge.ts';
import {
  createPetBridgeCore,
  isLocalHostHeader,
  isPetWsUpgradePath,
  type PetProcessLauncher,
} from './petBridgeCore.ts';

const require = createRequire(import.meta.url);
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PROJECT_ROOT = path.resolve(__dirname, '..');
const ELECTRON_ENTRY = path.join(PROJECT_ROOT, 'electron', 'pet-main.cjs');

function resolveElectronBinary(): string | null {
  try {
    const resolved = require('electron') as unknown;
    if (typeof resolved === 'string' && existsSync(resolved)) {
      return resolved;
    }
    return null;
  } catch {
    return null;
  }
}

function resolveDevOrigin(server: ViteDevServer, hostHeader?: string): string {
  const addr = server.httpServer?.address() as AddressInfo | string | null | undefined;
  const port = typeof addr === 'object' && addr ? addr.port : server.config.server.port ?? 5173;
  if (hostHeader && isLocalHostHeader(hostHeader)) {
    return `http://${hostHeader}`;
  }
  return `http://127.0.0.1:${port}`;
}

export function petBridgePlugin(): Plugin {
  return {
    name: 'langcore-desktop-pet-bridge',
    apply: 'serve',
    configureServer(server) {
      let child: ChildProcess | null = null;
      let closingPromise: Promise<void> | null = null;
      let coreRef: ReturnType<typeof createPetBridgeCore> | null = null;

      const sendIpcCommand = (payload: Record<string, unknown>) => {
        if (!child || !child.connected) return;
        try {
          child.send(payload);
        } catch {
          // Ignore broken IPC channel when process is already exiting
        }
      };

      const launcher: PetProcessLauncher = {
        isElectronAvailable() {
          return resolveElectronBinary() !== null;
        },
        isRunning() {
          return child !== null && child.exitCode === null && !child.killed;
        },
        async open(devOrigin: string, characterId?: string) {
          if (closingPromise) {
            await closingPromise;
          }
          const electronBin = resolveElectronBinary();
          if (!electronBin) {
            throw new Error(
              'ELECTRON_NOT_INSTALLED: Electron binary is missing. Run "npm install" to enable Desktop Pet.'
            );
          }
          if (launcher.isRunning()) {
            sendIpcCommand({ type: 'show' });
            return;
          }

          const petUrl = new URL('/', devOrigin);
          petUrl.searchParams.set('mode', 'pet');
          if (characterId) {
            petUrl.searchParams.set('character', characterId);
          }

          const env = { ...process.env };
          delete env.ELECTRON_RUN_AS_NODE;

          const proc = spawn(
            electronBin,
            [
              ELECTRON_ENTRY,
              `--url=${petUrl.toString()}`,
              `--origin=${devOrigin}`,
              `--character=${characterId || 'langcore'}`,
            ],
            {
              cwd: PROJECT_ROOT,
              env,
              stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
              windowsHide: false,
            }
          );

          child = proc;
          proc.on('error', (err) => {
            server.config.logger.warn(`[pet-electron] spawn error: ${err.message}`);
            if (child === proc) {
              child = null;
            }
            coreRef?.notifyProcessExited();
          });
          proc.stderr?.on('data', (chunk: Buffer) => {
            const text = chunk.toString('utf8').trim();
            if (text && !text.includes('Passthrough is not supported')) {
              server.config.logger.warn(`[pet-electron] ${text}`);
            }
          });
          proc.once('exit', () => {
            if (child === proc) {
              child = null;
            }
            coreRef?.notifyProcessExited();
          });
        },
        async close() {
          const proc = child;
          if (!proc || proc.exitCode !== null) {
            child = null;
            return;
          }
          if (closingPromise) return closingPromise;

          closingPromise = new Promise<void>((resolve) => {
            let settled = false;
            const finish = () => {
              if (settled) return;
              settled = true;
              if (child === proc) child = null;
              closingPromise = null;
              resolve();
            };

            proc.once('exit', finish);
            sendIpcCommand({ type: 'quit' });

            const timer = setTimeout(() => {
              if (!settled && proc.exitCode === null) {
                try {
                  proc.kill();
                } catch {
                  // ignore
                }
                finish();
              }
            }, 1500);
            timer.unref?.();
          });

          return closingPromise;
        },
        sendCommand(action: PetCommandAction) {
          if (action === 'show') {
            sendIpcCommand({ type: 'show' });
          } else if (action === 'quit') {
            sendIpcCommand({ type: 'quit' });
          } else {
            sendIpcCommand({ type: 'command', action });
          }
        },
      };

      const core = createPetBridgeCore(launcher);
      coreRef = core;

      server.middlewares.use((req, res, next) => {
        const rawUrl = req.url || '';
        if (!rawUrl.startsWith('/api/pet/')) {
          next();
          return;
        }
        const devOrigin = resolveDevOrigin(server, req.headers.host);
        void core
          .handleHttpRequest(req, res, devOrigin)
          .then((handled) => {
            if (!handled) next();
          })
          .catch((err) => next(err));
      });

      const wss = new WebSocketServer({ noServer: true });
      server.httpServer?.on('upgrade', (req, socket, head) => {
        if (!isPetWsUpgradePath(req.url)) {
          return;
        }
        if (!isLocalHostHeader(req.headers.host)) {
          socket.destroy();
          return;
        }
        const parsed = new URL(req.url || '/pet-ws', 'http://localhost');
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
