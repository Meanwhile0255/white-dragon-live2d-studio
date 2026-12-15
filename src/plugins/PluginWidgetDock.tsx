import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Puzzle, X } from 'lucide-react';
import { useI18n } from '../i18n/translations';
import { resolveLocalizedText, type LoadedSandboxPlugin } from '../packages/packageProtocol';
import { EXTENSION_HUB_COPY } from '../packages/packageI18n';
import {
  PLUGIN_RPC_PROTOCOL,
  buildSandboxedPluginSrcdoc,
  createPluginRpcDispatcher,
  createSandboxNavigationGuard,
  createSandboxSessionId,
  readScopedPluginStorage,
  resolveEffectivePluginUiMode,
  writeScopedPluginStorage,
  type PluginHostHandlers,
  type PluginRpcDispatcher,
  type SandboxNavigationGuard,
} from './pluginSandboxBridge';

export interface ActiveSandboxPluginInstance {
  plugin: LoadedSandboxPlugin;
  sourceCode: string;
}

interface SandboxPluginFrameProps {
  instance: ActiveSandboxPluginInstance;
  themeMode: 'light' | 'dark';
  handlers: PluginHostHandlers;
  onStop: (pluginKey: string) => void;
}

const SandboxPluginFrame: React.FC<SandboxPluginFrameProps> = ({
  instance,
  themeMode,
  handlers,
  onStop,
}) => {
  const { locale } = useI18n();
  const copy = EXTENSION_HUB_COPY[locale];
  const { plugin, sourceCode } = instance;
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [minimized, setMinimized] = useState(false);
  const [size, setSize] = useState({ width: plugin.widgetWidth, height: plugin.widgetHeight });

  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;
  const onStopRef = useRef(onStop);
  onStopRef.current = onStop;

  const { srcdoc, sessionId } = useMemo(() => {
    const nextSessionId = createSandboxSessionId();
    return {
      sessionId: nextSessionId,
      srcdoc: buildSandboxedPluginSrcdoc(sourceCode, plugin.entryPath, themeMode, nextSessionId),
    };
  }, [sourceCode, plugin.entryPath, themeMode]);

  const navGuardRef = useRef<SandboxNavigationGuard | null>(null);
  if (navGuardRef.current === null) {
    navGuardRef.current = createSandboxNavigationGuard(srcdoc, sessionId);
  }
  const dispatcherRef = useRef<PluginRpcDispatcher | null>(null);
  const tickTimerRef = useRef<number | null>(null);
  const stoppedRef = useRef(false);

  useLayoutEffect(() => {
    navGuardRef.current?.resetForSrcdoc(srcdoc, sessionId);
  }, [srcdoc, sessionId]);

  const revokeAndStop = useCallback(
    (reason: string) => {
      if (stoppedRef.current) return;
      stoppedRef.current = true;
      dispatcherRef.current?.revoke(reason);
      if (tickTimerRef.current !== null) {
        window.clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
      handlersRef.current.clearParams(plugin.key);
      onStopRef.current(plugin.key);
    },
    [plugin.key]
  );
  const revokeAndStopRef = useRef(revokeAndStop);
  revokeAndStopRef.current = revokeAndStop;

  const handleIframeLoad = useCallback(() => {
    if (navGuardRef.current?.recordLoad() !== 'navigated') return;
    revokeAndStopRef.current('Plugin navigated outside sandbox');
  }, []);

  useEffect(() => {
    const dispatcher = createPluginRpcDispatcher(plugin, {
      getParams: () => handlersRef.current.getParams(),
      setParams: (k, patch) => handlersRef.current.setParams(k, patch),
      clearParams: (k) => handlersRef.current.clearParams(k),
      triggerExpression: (exprId) => handlersRef.current.triggerExpression(exprId),
      playTimeline: (k, kfs, loop) => handlersRef.current.playTimeline(k, kfs, loop),
      resizeWidget: (_k, width, height) => setSize({ width, height }),
      storageGet: (prefix, key) =>
        readScopedPluginStorage(() => window.localStorage, prefix, key),
      storageSet: (prefix, key, value) =>
        writeScopedPluginStorage(() => window.localStorage, prefix, key, value),
    });
    dispatcherRef.current = dispatcher;

    const onMessage = (event: MessageEvent) => {
      const targetWin = iframeRef.current?.contentWindow;
      if (!targetWin || event.source !== targetWin) return;
      const guard = navGuardRef.current;
      if (guard?.handleLifecycleMessage(event.data) === 'navigated') {
        revokeAndStopRef.current('Plugin navigated outside sandbox');
        return;
      }
      if (guard?.isRevoked() || dispatcher.isRevoked()) return;
      const response = dispatcher.handleMessage(event.data);
      if (response) {
        targetWin.postMessage(response, '*');
      }
    };

    window.addEventListener('message', onMessage);

    // Send throttled tick snapshot (10 Hz) only when params:read is granted
    if (plugin.permissions.includes('params:read')) {
      tickTimerRef.current = window.setInterval(() => {
        if (navGuardRef.current?.isRevoked() || dispatcher.isRevoked()) return;
        const targetWin = iframeRef.current?.contentWindow;
        if (!targetWin) return;
        targetWin.postMessage(
          {
            protocol: PLUGIN_RPC_PROTOCOL,
            event: 'tick',
            payload: { t: performance.now() / 1000, params: handlersRef.current.getParams() },
          },
          '*'
        );
      }, 100);
    }

    return () => {
      window.removeEventListener('message', onMessage);
      if (tickTimerRef.current !== null) {
        window.clearInterval(tickTimerRef.current);
        tickTimerRef.current = null;
      }
      dispatcher.revoke('Plugin stopped');
      if (dispatcherRef.current === dispatcher) {
        dispatcherRef.current = null;
      }
      handlersRef.current.clearParams(plugin.key);
    };
  }, [plugin]);

  const displayName = resolveLocalizedText(plugin.name, plugin.names, locale);
  const effectiveUiMode = resolveEffectivePluginUiMode(plugin);

  if (effectiveUiMode === 'headless') {
    return (
      <iframe
        ref={iframeRef}
        title={displayName}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcdoc}
        onLoad={handleIframeLoad}
        className="hidden"
      />
    );
  }

  return (
    <div
      className="pointer-events-auto rounded-[16px] overflow-hidden flex flex-col shrink-0 max-w-full"
      style={{
        width: minimized ? 220 : size.width,
        background: 'var(--md-sys-color-surface-container-lowest)',
        border: '1px solid var(--md-sys-color-outline-variant)',
        boxShadow: 'var(--hig-shadow-lg)',
      }}
    >
      <div
        className="flex items-center justify-between gap-2 px-2.5 py-1.5 select-none"
        style={{
          background: 'var(--md-sys-color-surface-container)',
          borderBottom: minimized ? 'none' : '1px solid var(--md-sys-color-outline-variant)',
        }}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          <Puzzle className="w-3.5 h-3.5 shrink-0" style={{ color: 'var(--md-sys-color-primary)' }} />
          <div className="min-w-0">
            <div className="text-[11.5px] font-semibold truncate" style={{ color: 'var(--md-sys-color-on-surface)' }}>
              {displayName}
            </div>
            <div className="text-[9.5px] truncate" style={{ color: 'var(--md-sys-color-on-surface-variant)' }}>
              {copy.widgetBadge} · {plugin.repoSpec}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={() => setMinimized((v) => !v)}
            aria-label={minimized ? copy.widgetExpand : copy.widgetMinimize}
            aria-expanded={!minimized}
            className="size-10 lg:size-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
          >
            {minimized ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => onStop(plugin.key)}
            aria-label={copy.widgetStop}
            className="size-10 lg:size-8 rounded-full flex items-center justify-center cursor-pointer hover:bg-black/5 dark:hover:bg-white/10"
            style={{ color: 'var(--md-sys-color-on-surface-variant)' }}
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      <iframe
        ref={iframeRef}
        title={displayName}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcdoc}
        onLoad={handleIframeLoad}
        style={{
          width: '100%',
          height: minimized ? 0 : size.height,
          border: 'none',
          display: minimized ? 'none' : 'block',
          background: 'transparent',
        }}
      />
    </div>
  );
};

interface PluginWidgetDockProps {
  instances: readonly ActiveSandboxPluginInstance[];
  themeMode: 'light' | 'dark';
  isMobile: boolean;
  handlers: PluginHostHandlers;
  onStopPlugin: (pluginKey: string) => void;
}

export const PluginWidgetDock: React.FC<PluginWidgetDockProps> = ({
  instances,
  themeMode,
  isMobile,
  handlers,
  onStopPlugin,
}) => {
  if (instances.length === 0) return null;
  return (
    <div
      className={`plugin-dock pointer-events-none fixed z-15 flex flex-col gap-2.5 ${
        isMobile ? 'left-3' : 'left-[288px]'
      }`}
    >
      {instances.map((inst) => (
        <SandboxPluginFrame
          key={inst.plugin.key}
          instance={inst}
          themeMode={themeMode}
          handlers={handlers}
          onStop={onStopPlugin}
        />
      ))}
    </div>
  );
};
