import type { ParamId, ParamValues } from '../types/live2d.ts';
import type { AgentKeyframe } from '../types/agentDriver.ts';
import {
  PACKAGE_LIMITS,
  type LoadedSandboxPlugin,
  type PluginPermission,
} from '../packages/packageProtocol.ts';
import { sanitizeLive2DParamPatch } from './declarativePlugins.ts';

export const PLUGIN_RPC_PROTOCOL = 'langcore-plugin-rpc/v1';

export type PluginRpcMethod =
  | 'params.get'
  | 'params.set'
  | 'params.clear'
  | 'expression.trigger'
  | 'timeline.play'
  | 'storage.get'
  | 'storage.set'
  | 'ui.resize';

export interface PluginRpcRequest {
  protocol: typeof PLUGIN_RPC_PROTOCOL;
  id: string;
  method: PluginRpcMethod;
  payload?: unknown;
}

export interface PluginRpcResponse {
  protocol: typeof PLUGIN_RPC_PROTOCOL;
  id: string;
  ok: boolean;
  result?: unknown;
  error?: string;
}

const METHOD_PERMISSION: Record<PluginRpcMethod, PluginPermission | null> = {
  'params.get': 'params:read',
  'params.set': 'params:write',
  'params.clear': 'params:write',
  'expression.trigger': 'expressions:trigger',
  'timeline.play': 'timeline:play',
  'storage.get': 'storage:scoped',
  'storage.set': 'storage:scoped',
  'ui.resize': 'ui:widget',
};

/**
 * Strict Content Security Policy injected into every sandboxed plugin srcdoc.
 * - default-src 'none': blocks XHR, fetch, WebSocket, object, frame, media exfiltration
 * - script-src 'unsafe-inline': allows only the fetched & bundled inline plugin script
 * - style-src 'unsafe-inline': allows plugin styling
 * - img-src data: https://cdn.jsdelivr.net https://raw.githubusercontent.com: allows only safe images
 * - base-uri 'none' & form-action 'none': blocks <base> hijacking and form submission (not covered by default-src)
 */
export const SANDBOX_PLUGIN_CSP =
  "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: https://cdn.jsdelivr.net https://raw.githubusercontent.com; font-src data:; base-uri 'none'; form-action 'none';";

export const SANDBOX_NAVIGATED_EVENT = 'navigated';

function serializeJsStringForScript(value: string): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function buildSdkBootstrapScript(sessionId: string): string {
  const safeSessionId = serializeJsStringForScript(sessionId);
  return `
(function() {
  const PROTOCOL = '${PLUGIN_RPC_PROTOCOL}';
  const SESSION_ID = ${safeSessionId};
  const parentWin = window.parent;
  const parentPost = parentWin && typeof parentWin.postMessage === 'function'
    ? parentWin.postMessage.bind(parentWin)
    : null;
  const pending = new Map();
  const listeners = new Set();
  let seq = 0;
  let notifiedExit = false;

  function notifyNavigated() {
    if (notifiedExit || !SESSION_ID || !parentPost) return;
    notifiedExit = true;
    try {
      parentPost({ protocol: PROTOCOL, event: '${SANDBOX_NAVIGATED_EVENT}', sessionId: SESSION_ID }, '*');
    } catch {}
  }

  if (SESSION_ID && parentPost) {
    window.addEventListener('pagehide', notifyNavigated, { capture: true });
  }

  function call(method, payload) {
    if (!parentPost) {
      return Promise.reject(new Error('Sandbox host unavailable'));
    }
    return new Promise((resolve, reject) => {
      const id = 'rpc_' + (++seq) + '_' + Math.random().toString(36).slice(2, 8);
      pending.set(id, { resolve, reject });
      parentPost({ protocol: PROTOCOL, id, method, payload }, '*');
    });
  }

  window.addEventListener('message', (ev) => {
    if (!parentWin || ev.source !== parentWin) return;
    const msg = ev.data;
    if (!msg || typeof msg !== 'object' || msg.protocol !== PROTOCOL) return;
    if (msg.id && pending.has(msg.id)) {
      const entry = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.ok) entry.resolve(msg.result);
      else entry.reject(new Error(msg.error || 'RPC error'));
      return;
    }
    if (msg.event === 'tick') {
      for (const fn of listeners) {
        try { fn(msg.payload); } catch {}
      }
    }
  });

  window.LangCore = Object.freeze({
    getParams: () => call('params.get'),
    setParams: (patch) => call('params.set', { patch }),
    clearParams: () => call('params.clear'),
    triggerExpression: (expressionId) => call('expression.trigger', { expressionId }),
    playTimeline: (keyframes, loop) => call('timeline.play', { keyframes, loop: !!loop }),
    resizeWidget: (width, height) => call('ui.resize', { width, height }),
    storage: Object.freeze({
      get: (key) => call('storage.get', { key }),
      set: (key, value) => call('storage.set', { key, value }),
    }),
    onTick: (cb) => {
      if (typeof cb === 'function') listeners.add(cb);
      return () => listeners.delete(cb);
    },
  });
})();
`;
}

export function createSandboxSessionId(): string {
  try {
    if (typeof globalThis.crypto?.randomUUID === 'function') {
      return `sb_${globalThis.crypto.randomUUID()}`;
    }
  } catch {
    // Fall back to Math.random when crypto is unavailable
  }
  return `sb_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 12)}`;
}

function isAsciiWhitespace(ch: string): boolean {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f';
}

function isTagNameBoundary(ch: string | undefined): boolean {
  return ch === undefined || isAsciiWhitespace(ch) || ch === '/' || ch === '>';
}

/**
 * Single-pass HTML5-accurate scanner that strips `<base>` and `<meta http-equiv=...>` tags.
 * Matches HTML5 attribute tokenization (§13.2.5.32-38): quotes only open quoted values right
 * after `=`, so malformed unquoted attributes like `<meta a=b" data-x=">" http-equiv=refresh>`
 * cannot hide `http-equiv` from sanitization.
 */
function stripDisallowedHtmlTagsOnce(html: string): string {
  let out = '';
  let lastEmit = 0;
  const len = html.length;

  for (let i = 0; i < len; i++) {
    if (html[i] !== '<') continue;

    const lower4 = html.slice(i + 1, i + 5).toLowerCase();
    const isMeta = lower4 === 'meta' && isTagNameBoundary(html[i + 5]);
    const isBase = !isMeta && lower4 === 'base' && isTagNameBoundary(html[i + 5]);
    if (!isMeta && !isBase) continue;

    let j = i + 5;
    let hasHttpEquiv = false;
    let closed = false;

    while (j < len) {
      while (j < len && (isAsciiWhitespace(html[j]) || html[j] === '/')) {
        j += 1;
      }
      if (j >= len) break;
      if (html[j] === '>') {
        closed = true;
        j += 1;
        break;
      }

      const nameStart = j;
      // HTML5 §13.2.5.32: a leading '=' in before-attribute-name state begins the attribute
      // name (e.g. `<meta =" http-equiv=refresh ...>`) rather than opening a quoted value.
      if (html[j] === '=') {
        j += 1;
      }
      while (
        j < len &&
        !isAsciiWhitespace(html[j]) &&
        html[j] !== '=' &&
        html[j] !== '>' &&
        html[j] !== '/'
      ) {
        j += 1;
      }
      const attrName = html.slice(nameStart, j).toLowerCase();
      if (attrName === 'http-equiv') {
        hasHttpEquiv = true;
      }

      while (j < len && isAsciiWhitespace(html[j])) {
        j += 1;
      }
      if (j < len && html[j] === '=') {
        j += 1;
        while (j < len && isAsciiWhitespace(html[j])) {
          j += 1;
        }
        if (j < len && (html[j] === '"' || html[j] === "'")) {
          const quote = html[j];
          j += 1;
          while (j < len && html[j] !== quote) {
            j += 1;
          }
          if (j < len) j += 1;
        } else {
          while (j < len && !isAsciiWhitespace(html[j]) && html[j] !== '>') {
            j += 1;
          }
        }
      }
    }

    if (closed && (isBase || hasHttpEquiv)) {
      out += html.slice(lastEmit, i);
      lastEmit = j;
      i = j - 1;
    }
  }

  return lastEmit === 0 ? html : out + html.slice(lastEmit);
}

const MAX_TAG_SANITIZE_PASSES = 64;

/**
 * Strips all `<meta http-equiv=...>` (CSP, refresh redirects, etc.) and `<base>` tags iteratively
 * so nested/mutated tag sequences such as `<bas<base>e ...>` cannot survive sanitization.
 * If an adversarial payload still mutates past the pass cap, fails closed in O(N) by escaping `<`.
 */
function stripDisallowedHtmlTags(rawHtml: string): string {
  let current = rawHtml.replace(/^\uFEFF/, '');
  for (let pass = 0; pass <= MAX_TAG_SANITIZE_PASSES; pass++) {
    const next = stripDisallowedHtmlTagsOnce(current);
    if (next === current) return next;
    current = next;
  }
  return current.replace(/</g, '&lt;');
}

/**
 * Wraps raw plugin HTML or JS into an isolated srcdoc document with strict CSP + window.LangCore SDK.
 * Always prepends our `<head>` preamble unconditionally at byte 0 so comments, `<script>`, `<title>`,
 * `<body>`, or attribute values in untrusted plugin HTML can never bypass or displace the CSP `<meta>`.
 */
export function buildSandboxedPluginSrcdoc(
  rawSource: string,
  entryPath: string,
  themeMode: 'light' | 'dark' = 'light',
  sessionId = ''
): string {
  if (rawSource.length > PACKAGE_LIMITS.maxSandboxCodeBytes) {
    throw new Error(`Plugin source exceeds ${PACKAGE_LIMITS.maxSandboxCodeBytes} byte limit`);
  }

  const bootstrapScript = buildSdkBootstrapScript(sessionId);
  const headInject = `<meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${SANDBOX_PLUGIN_CSP}"><style>:root{color-scheme:${themeMode};}html,body{margin:0;padding:0;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;}</style><script>${bootstrapScript}</script>`;

  const isJsOnly = /\.m?js$/i.test(entryPath);
  if (isJsOnly) {
    const safeJs = rawSource.replace(/<\/script/gi, '<\\/script');
    return `<!doctype html><html><head>${headInject}</head><body><script>${safeJs}</script></body></html>`;
  }

  const cleaned = stripDisallowedHtmlTags(rawSource);
  return `<!doctype html><html><head>${headInject}${cleaned}`;
}

/**
 * Resolves the effective runtime UI mode for a sandbox plugin.
 * Visible floating widget cards strictly require the `'ui:widget'` permission.
 */
export function resolveEffectivePluginUiMode(
  plugin: Pick<LoadedSandboxPlugin, 'uiMode' | 'permissions'>
): 'headless' | 'widget' {
  return plugin.uiMode === 'widget' && plugin.permissions.includes('ui:widget')
    ? 'widget'
    : 'headless';
}

export interface SandboxNavigationGuard {
  resetForSrcdoc: (srcdoc: string, sessionId?: string) => void;
  recordLoad: () => 'initial' | 'navigated';
  handleLifecycleMessage: (data: unknown) => 'ignored' | 'navigated';
  isRevoked: () => boolean;
}

/**
 * Tracks iframe load & pagehide cycles for one sandboxed plugin session.
 * - Detects synchronous/parse-time navigation escapes via `pagehide` tagged with the active `sessionId`
 *   (ignoring `pagehide` from superseded `srcdoc`s during legitimate theme switches).
 * - Also enforces single-load counting per `srcdoc` as defense-in-depth for post-load navigations.
 */
export function createSandboxNavigationGuard(
  initialSrcdoc = '',
  initialSessionId = ''
): SandboxNavigationGuard {
  let currentSrcdoc = initialSrcdoc;
  let currentSessionId = initialSessionId;
  let loadCount = 0;
  let revoked = false;
  return {
    resetForSrcdoc(srcdoc: string, sessionId = '') {
      if (revoked || (srcdoc === currentSrcdoc && sessionId === currentSessionId)) return;
      currentSrcdoc = srcdoc;
      currentSessionId = sessionId;
      loadCount = 0;
    },
    recordLoad() {
      if (revoked) return 'navigated';
      loadCount += 1;
      if (loadCount > 1) {
        revoked = true;
        return 'navigated';
      }
      return 'initial';
    },
    handleLifecycleMessage(data: unknown) {
      if (typeof data !== 'object' || data === null || Array.isArray(data)) return 'ignored';
      const msg = data as Record<string, unknown>;
      if (msg.protocol !== PLUGIN_RPC_PROTOCOL || msg.event !== SANDBOX_NAVIGATED_EVENT) {
        return 'ignored';
      }
      if (!currentSessionId || msg.sessionId !== currentSessionId) {
        return 'ignored';
      }
      revoked = true;
      return 'navigated';
    },
    isRevoked() {
      return revoked;
    },
  };
}

export const PLUGIN_STORAGE_NAMESPACE = 'langcore:plugin:';

export function getPluginStoragePrefix(repoSpec: string, pluginId: string): string {
  return `${PLUGIN_STORAGE_NAMESPACE}${repoSpec}:${pluginId}:`;
}

export function getRepoPluginStoragePrefix(repoSpec: string): string {
  return `${PLUGIN_STORAGE_NAMESPACE}${repoSpec.trim()}:`;
}

export interface MinimalPluginStorage {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type PluginStorageSource =
  | MinimalPluginStorage
  | (() => MinimalPluginStorage | null | undefined)
  | null
  | undefined;

export interface PluginStorageWriteResult {
  ok: boolean;
  error?: string;
}

export interface PluginStorageLimits {
  maxKeys?: number;
  maxTotalBytes?: number;
}

/** UTF-16 byte size (2 bytes per code unit), matching browser localStorage quota accounting. */
export function measurePluginStorageBytes(key: string, value: string): number {
  return (key.length + value.length) * 2;
}

function resolvePluginStorage(source: PluginStorageSource): MinimalPluginStorage | null {
  try {
    const storage = typeof source === 'function' ? source() : source;
    return storage ?? null;
  } catch {
    return null;
  }
}

export function readScopedPluginStorage(
  source: PluginStorageSource,
  prefix: string,
  key: string
): string | null {
  if (!prefix || !key) return null;
  const storage = resolvePluginStorage(source);
  if (!storage) return null;
  try {
    return storage.getItem(`${prefix}${key}`);
  } catch {
    return null;
  }
}

export function writeScopedPluginStorage(
  source: PluginStorageSource,
  prefix: string,
  key: string,
  value: string | null,
  limits?: PluginStorageLimits
): PluginStorageWriteResult {
  if (!prefix || !key) {
    return { ok: false, error: 'Invalid storage key' };
  }
  const storage = resolvePluginStorage(source);
  if (!storage) {
    return { ok: false, error: 'Storage unavailable' };
  }

  const fullKey = `${prefix}${key}`;
  if (value === null) {
    try {
      storage.removeItem(fullKey);
      return { ok: true };
    } catch {
      return { ok: false, error: 'Storage remove failed' };
    }
  }

  const maxKeys = limits?.maxKeys ?? PACKAGE_LIMITS.maxPluginStorageKeys;
  const maxTotalBytes = limits?.maxTotalBytes ?? PACKAGE_LIMITS.maxPluginStorageBytes;

  try {
    let otherKeys = 0;
    let otherBytes = 0;
    for (let i = 0; i < storage.length; i++) {
      const existingFullKey = storage.key(i);
      if (!existingFullKey || !existingFullKey.startsWith(prefix) || existingFullKey === fullKey) {
        continue;
      }
      otherKeys += 1;
      const existingKey = existingFullKey.slice(prefix.length);
      const existingVal = storage.getItem(existingFullKey) ?? '';
      otherBytes += measurePluginStorageBytes(existingKey, existingVal);
    }

    if (otherKeys + 1 > maxKeys) {
      return { ok: false, error: `Plugin storage key limit exceeded (max ${maxKeys} keys)` };
    }

    const nextTotalBytes = otherBytes + measurePluginStorageBytes(key, value);
    if (nextTotalBytes > maxTotalBytes) {
      return { ok: false, error: `Plugin storage quota exceeded (max ${maxTotalBytes} bytes)` };
    }

    storage.setItem(fullKey, value);
    return { ok: true };
  } catch {
    return { ok: false, error: 'Storage quota exceeded' };
  }
}

/** Removes all persisted `langcore:plugin:<repoSpec>:*` keys when a repository is unloaded. */
export function clearRepoPluginStorage(
  source: PluginStorageSource,
  repoSpec: string
): number {
  const trimmed = repoSpec.trim();
  if (!trimmed || trimmed.includes(':')) return 0;
  const storage = resolvePluginStorage(source);
  if (!storage) return 0;

  const prefix = getRepoPluginStoragePrefix(trimmed);
  const keysToRemove: string[] = [];
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(prefix)) {
        keysToRemove.push(k);
      }
    }
  } catch {
    return 0;
  }

  let removed = 0;
  for (const k of keysToRemove) {
    try {
      storage.removeItem(k);
      removed += 1;
    } catch {
      // Continue clearing remaining keys if a single removal throws
    }
  }
  return removed;
}

export interface PluginHostHandlers {
  getParams: () => Partial<ParamValues>;
  setParams: (pluginKey: string, patch: Partial<Record<ParamId, number>>) => void;
  clearParams: (pluginKey: string) => void;
  triggerExpression: (expressionId: string) => boolean;
  playTimeline: (pluginKey: string, keyframes: AgentKeyframe[], loop: boolean) => void;
  resizeWidget?: (pluginKey: string, width: number, height: number) => void;
  storageGet?: (storagePrefix: string, key: string) => string | null;
  storageSet?: (
    storagePrefix: string,
    key: string,
    value: string | null
  ) => void | boolean | PluginStorageWriteResult;
}

export interface PluginRpcDispatcher {
  handleMessage: (data: unknown, nowMs?: number) => PluginRpcResponse | null;
  revoke: (reason?: string) => void;
  isRevoked: () => boolean;
}

/** Creates a permission-enforced, rate-limited JSON-RPC dispatcher for one approved sandbox plugin. */
export function createPluginRpcDispatcher(
  plugin: Pick<LoadedSandboxPlugin, 'key' | 'repoSpec' | 'id' | 'permissions'>,
  handlers: PluginHostHandlers
): PluginRpcDispatcher {
  const granted = new Set<PluginPermission>(plugin.permissions);
  const storagePrefix = getPluginStoragePrefix(plugin.repoSpec, plugin.id);
  const trackedStorageBytes = new Map<string, number>();
  let trackedTotalBytes = 0;
  let windowStartMs = 0;
  let callsInWindow = 0;
  let revoked = false;
  let revokeReason = 'Plugin session revoked';

  return {
    revoke(reason = 'Plugin session revoked') {
      revoked = true;
      revokeReason = reason;
    },
    isRevoked() {
      return revoked;
    },
    handleMessage(data: unknown, nowMs = Date.now()): PluginRpcResponse | null {
      if (typeof data !== 'object' || data === null || Array.isArray(data)) return null;
      const req = data as Partial<PluginRpcRequest> & { event?: unknown };
      if (req.protocol !== PLUGIN_RPC_PROTOCOL) return null;
      if (typeof req.event === 'string' && req.method === undefined) return null;
      const id = typeof req.id === 'string' ? req.id.slice(0, 64) : '';
      if (revoked) {
        return { protocol: PLUGIN_RPC_PROTOCOL, id: id || 'unknown', ok: false, error: revokeReason };
      }
      const method = req.method as PluginRpcMethod;
      if (!id || !(method in METHOD_PERMISSION)) {
        return { protocol: PLUGIN_RPC_PROTOCOL, id: id || 'unknown', ok: false, error: 'Unknown RPC method' };
      }

      // Rate limit per second
      if (nowMs - windowStartMs >= 1000) {
        windowStartMs = nowMs;
        callsInWindow = 0;
      }
      callsInWindow += 1;
      if (callsInWindow > PACKAGE_LIMITS.maxRpcCallsPerSec) {
        return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: false, error: 'Rate limit exceeded' };
      }

      const requiredPerm = METHOD_PERMISSION[method];
      if (requiredPerm && !granted.has(requiredPerm)) {
        return {
          protocol: PLUGIN_RPC_PROTOCOL,
          id,
          ok: false,
          error: `Permission denied: requires "${requiredPerm}"`,
        };
      }

      const payload =
        typeof req.payload === 'object' && req.payload !== null && !Array.isArray(req.payload)
          ? (req.payload as Record<string, unknown>)
          : {};

      try {
        switch (method) {
          case 'params.get':
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: handlers.getParams() };
          case 'params.set': {
            const patch = sanitizeLive2DParamPatch(payload.patch);
            handlers.setParams(plugin.key, patch);
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: patch };
          }
          case 'params.clear':
            handlers.clearParams(plugin.key);
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: true };
          case 'expression.trigger': {
            const exprId = typeof payload.expressionId === 'string' ? payload.expressionId.trim().slice(0, 64) : '';
            if (!exprId) throw new Error('Missing expressionId');
            const applied = handlers.triggerExpression(exprId);
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: applied, result: applied, error: applied ? undefined : 'Unknown expression' };
          }
          case 'timeline.play': {
            const rawKfs = Array.isArray(payload.keyframes) ? payload.keyframes : [];
            const kfs: AgentKeyframe[] = [];
            for (const entry of rawKfs) {
              if (kfs.length >= PACKAGE_LIMITS.maxMotionKeyframes) break;
              if (typeof entry !== 'object' || entry === null) continue;
              const rec = entry as Record<string, unknown>;
              if (typeof rec.t !== 'number' || !Number.isFinite(rec.t) || rec.t < 0 || rec.t > PACKAGE_LIMITS.maxMotionDurationSec) continue;
              const params = sanitizeLive2DParamPatch(rec.params);
              if (Object.keys(params).length === 0) continue;
              const ease = rec.ease === 'linear' || rec.ease === 'easeIn' || rec.ease === 'easeOut' ? rec.ease : 'easeInOut';
              kfs.push({ t: rec.t, params, ease });
            }
            if (kfs.length === 0) throw new Error('No valid keyframes');
            handlers.playTimeline(plugin.key, kfs, payload.loop === true);
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: { count: kfs.length } };
          }
          case 'ui.resize': {
            const w = typeof payload.width === 'number' && Number.isFinite(payload.width)
              ? Math.max(160, Math.min(PACKAGE_LIMITS.maxWidgetWidth, Math.round(payload.width)))
              : 280;
            const h = typeof payload.height === 'number' && Number.isFinite(payload.height)
              ? Math.max(80, Math.min(PACKAGE_LIMITS.maxWidgetHeight, Math.round(payload.height)))
              : 180;
            handlers.resizeWidget?.(plugin.key, w, h);
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: { width: w, height: h } };
          }
          case 'storage.get': {
            const key = typeof payload.key === 'string' ? payload.key.trim().slice(0, 64) : '';
            if (!key) throw new Error('Missing storage key');
            const val = handlers.storageGet ? handlers.storageGet(storagePrefix, key) : null;
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: val };
          }
          case 'storage.set': {
            const key = typeof payload.key === 'string' ? payload.key.trim().slice(0, 64) : '';
            if (!key) throw new Error('Missing storage key');
            const val = payload.value === null || payload.value === undefined ? null : String(payload.value);
            if (!handlers.storageSet) {
              throw new Error('Storage unavailable');
            }
            const prevBytes = trackedStorageBytes.get(key) ?? 0;
            if (val === null) {
              const res = handlers.storageSet(storagePrefix, key, null);
              if (res === false) throw new Error('Storage remove failed');
              if (res && typeof res === 'object' && !res.ok) {
                throw new Error(res.error || 'Storage remove failed');
              }
              if (trackedStorageBytes.delete(key)) {
                trackedTotalBytes = Math.max(0, trackedTotalBytes - prevBytes);
              }
              return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: true };
            }

            const entryBytes = measurePluginStorageBytes(key, val);
            if (
              !trackedStorageBytes.has(key) &&
              trackedStorageBytes.size >= PACKAGE_LIMITS.maxPluginStorageKeys
            ) {
              throw new Error(
                `Plugin storage key limit exceeded (max ${PACKAGE_LIMITS.maxPluginStorageKeys} keys)`
              );
            }
            const nextTotalBytes = trackedTotalBytes - prevBytes + entryBytes;
            if (nextTotalBytes > PACKAGE_LIMITS.maxPluginStorageBytes) {
              throw new Error(
                `Plugin storage quota exceeded (max ${PACKAGE_LIMITS.maxPluginStorageBytes} bytes)`
              );
            }
            const res = handlers.storageSet(storagePrefix, key, val);
            if (res === false) {
              throw new Error('Storage quota exceeded');
            }
            if (res && typeof res === 'object' && !res.ok) {
              throw new Error(res.error || 'Storage quota exceeded');
            }
            trackedStorageBytes.set(key, entryBytes);
            trackedTotalBytes = nextTotalBytes;
            return { protocol: PLUGIN_RPC_PROTOCOL, id, ok: true, result: true };
          }
        }
      } catch (err) {
        return {
          protocol: PLUGIN_RPC_PROTOCOL,
          id,
          ok: false,
          error: err instanceof Error ? err.message : 'Plugin RPC failed',
        };
      }
    },
  };
}
