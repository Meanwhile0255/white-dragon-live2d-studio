import { findCharacterPack } from '../characters/registry';
import {
  MAX_GUESTS,
  OFFSET_X_RANGE,
  OFFSET_Y_RANGE,
  SCALE_MAX,
  SCALE_MIN,
  clampCastValue,
  createSoloCast,
  linkAll,
  nextGuestKey,
  type StageActorLayout,
  type StageCast,
} from './castCore';

export {
  MAX_GUESTS,
  OFFSET_X_RANGE,
  OFFSET_Y_RANGE,
  SCALE_MAX,
  SCALE_MIN,
  addGuest,
  applyActorView,
  applyLookShift,
  arrangeCast,
  createSoloCast,
  isEveryoneLinked,
  isRemoteCharacterFromRepo,
  linkAll,
  linkOnly,
  mirrorParams,
  patchActor,
  removeGuest,
  removeGuestsFromRepo,
  type GuestActor,
  type StageActorLayout,
  type StageCast,
} from './castCore';

// ---------------------------------------------------------------------------
// Persistence: compact `cast=` URL value (share links, OBS browser sources) + localStorage.
// Format: actors joined by ",", fields joined by "~":  <charId|_>~x~y~scale~flags
// "_" is the main character; flags: l = linked, m = mirror, f = front.
// ---------------------------------------------------------------------------

const CAST_STORAGE_KEY = 'live2d-studio-stage-cast';

function encodeLayout(id: string, a: StageActorLayout, front: boolean): string {
  const flags = `${a.linked ? 'l' : ''}${a.mirror ? 'm' : ''}${front ? 'f' : ''}`;
  return [id, a.offsetX.toFixed(2), a.offsetY.toFixed(2), a.scale.toFixed(2), flags].join('~');
}

export function encodeCast(cast: StageCast): string {
  return [
    encodeLayout('_', cast.main, false),
    ...cast.guests.map((g) => encodeLayout(g.characterId, g, g.front)),
  ].join(',');
}

function decodeLayout(fields: string[]): (StageActorLayout & { front: boolean }) | null {
  const x = Number.parseFloat(fields[1] ?? '');
  const y = Number.parseFloat(fields[2] ?? '');
  const s = Number.parseFloat(fields[3] ?? '');
  if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(s)) return null;
  const flags = fields[4] ?? '';
  return {
    offsetX: clampCastValue(x, -OFFSET_X_RANGE, OFFSET_X_RANGE),
    offsetY: clampCastValue(y, -OFFSET_Y_RANGE, OFFSET_Y_RANGE),
    scale: clampCastValue(s, SCALE_MIN, SCALE_MAX),
    linked: flags.includes('l'),
    mirror: flags.includes('m'),
    front: flags.includes('f'),
  };
}

/** Returns null for anything malformed, so callers fall back to a solo cast. */
export function decodeCast(raw: string | null | undefined): StageCast | null {
  if (!raw) return null;
  const cast = createSoloCast();
  let sawMain = false;
  for (const chunk of raw.split(',')) {
    const fields = chunk.split('~');
    const layout = decodeLayout(fields);
    if (!layout) return null;
    const { front, ...rest } = layout;
    if (fields[0] === '_') {
      cast.main = rest;
      sawMain = true;
      continue;
    }
    const pack = findCharacterPack(fields[0]);
    // Unknown or disabled pack: skip the actor rather than discarding the whole cast.
    if (!pack || cast.guests.length >= MAX_GUESTS) continue;
    cast.guests.push({ ...rest, key: nextGuestKey(), characterId: pack.id, front });
  }
  if (!sawMain) return null;
  if (cast.guests.length === 0) return createSoloCast();
  // A cast where nobody listens to the controls is a dead stage; recover by linking everyone.
  if (!cast.main.linked && cast.guests.every((g) => !g.linked)) return linkAll(cast);
  return cast;
}

export function loadStoredCast(): StageCast | null {
  try {
    return decodeCast(window.localStorage.getItem(CAST_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function storeCast(cast: StageCast): void {
  try {
    if (cast.guests.length === 0) window.localStorage.removeItem(CAST_STORAGE_KEY);
    else window.localStorage.setItem(CAST_STORAGE_KEY, encodeCast(cast));
  } catch {
    // ignore storage errors
  }
}
