import type { CharacterId } from './types';

/** A request is tentative until the renderer has installed all of its textures. */
export function resolveCharacterSelection(
  target: CharacterId,
  shown: CharacterId | null,
  failed: boolean
) {
  const swapping = shown !== null && target !== shown;
  return {
    activeId: shown ?? target,
    isInitialLoading: shown === null && !failed,
    isSwitchingCharacter: swapping && !failed,
    canReturn: swapping && failed,
  };
}
