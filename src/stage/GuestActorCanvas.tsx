import React, { useEffect, useRef, useState } from 'react';
import { findCharacterPack } from '../characters/registry';
import type { GuestActor } from './cast';
import { GuestActorRuntime, type GuestRuntimeRegistry } from './guestRuntime';

interface GuestActorCanvasProps {
  actor: GuestActor;
  registry: GuestRuntimeRegistry;
  /** Hidden while the desktop pet or the picture-in-picture mini stage owns the model. */
  hidden: boolean;
  onError: (key: string, id: GuestActor['characterId']) => void;
}

/**
 * Full-stage canvas for one guest character. It only owns the lifecycle (create renderer, load
 * rig, register / unregister); drawing happens from the studio frame loop through the registry.
 * Pointer events pass through so stage gestures always land on the main canvas.
 */
export const GuestActorCanvas: React.FC<GuestActorCanvasProps> = React.memo(
  ({ actor, registry, hidden, onError }) => {
    const canvasRef = useRef<HTMLCanvasElement | null>(null);
    const runtimeRef = useRef<GuestActorRuntime | null>(null);
    const [restoreTick, setRestoreTick] = useState(0);
    const [shown, setShown] = useState(false);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;
    const { key, characterId } = actor;

    useEffect(() => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      let runtime: GuestActorRuntime;
      try {
        runtime = new GuestActorRuntime(canvas, () => setRestoreTick((n) => n + 1));
      } catch {
        onErrorRef.current(key, characterId);
        return;
      }
      runtimeRef.current = runtime;
      registry.set(key, runtime);
      return () => {
        registry.delete(key);
        runtimeRef.current = null;
        runtime.dispose();
      };
    }, [key, registry, characterId]);

    useEffect(() => {
      const runtime = runtimeRef.current;
      if (!runtime) return;
      const pack = findCharacterPack(characterId);
      if (!pack) {
        setShown(false);
        return;
      }
      let cancelled = false;
      setShown(false);
      runtime.load(pack).then(
        () => {
          if (!cancelled) setShown(true);
        },
        () => {
          if (!cancelled) onErrorRef.current(key, characterId);
        }
      );
      return () => {
        cancelled = true;
      };
    }, [key, characterId, restoreTick]);

    return (
      <canvas
        ref={canvasRef}
        aria-hidden="true"
        data-stage-guest={key}
        className={`absolute inset-0 w-full h-full block pointer-events-none stage-canvas-transition ${
          actor.front ? 'z-[11]' : 'z-[9]'
        }`}
        style={{ opacity: hidden || !shown ? 0 : 1 }}
      />
    );
  }
);
