/**
 * Serialization and validation for exported "look" presets.
 *
 * A look preset is the full visual state of the studio at one moment: the
 * editable parameters, the selected expression / vowel, part visibility and
 * the physics configuration. The shape mirrors `HistorySnapshot` in App.tsx
 * so an imported preset can be fed straight into `applyHistorySnapshot()`.
 *
 * This module is intentionally dependency-free (type-only imports) so it can
 * be unit tested in plain Node without a DOM.
 */
import type { ParamDefinition, ParamValues, PhysicsConfig, VowelPreset } from '../types/live2d';

export const LOOK_PRESET_VERSION = 1;

const VOWEL_IDS = new Set<VowelPreset['id']>(['A', 'I', 'U', 'E', 'O', 'REST']);
export const MAX_LOOK_BYTES = 512 * 1024;
const MAX_LABEL_LENGTH = 120;
const MAX_KEYS = 512;
const PARAM_LIMIT = 1000;

export interface LookPreset {
  label: string;
  params: ParamValues;
  activeExpressionId: string;
  activeVowelId: VowelPreset['id'] | null;
  partStates: Record<string, { visible: boolean; opacity: number }>;
  physicsConfig: PhysicsConfig;
}

interface PresetEnvelope {
  version: number;
  preset: LookPreset;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function sanitizeParams(value: unknown): ParamValues {
  if (!isRecord(value)) throw new Error('params must be an object');
  const out: Record<string, number> = {};
  let count = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (count++ >= MAX_KEYS) throw new Error('params has too many entries');
    if (typeof raw !== 'number' || !Number.isFinite(raw)) {
      throw new Error(`params.${key} must be a finite number`);
    }
    out[key] = clamp(raw, -PARAM_LIMIT, PARAM_LIMIT);
  }
  return out as ParamValues;
}

function sanitizePartStates(
  value: unknown
): Record<string, { visible: boolean; opacity: number }> {
  if (!isRecord(value)) throw new Error('partStates must be an object');
  const out: Record<string, { visible: boolean; opacity: number }> = {};
  let count = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (count++ >= MAX_KEYS) throw new Error('partStates has too many entries');
    if (!isRecord(raw)) throw new Error(`partStates.${key} must be an object`);
    if (typeof raw.visible !== 'boolean') {
      throw new Error(`partStates.${key}.visible must be a boolean`);
    }
    if (typeof raw.opacity !== 'number' || !Number.isFinite(raw.opacity)) {
      throw new Error(`partStates.${key}.opacity must be a finite number`);
    }
    if (key === '__proto__') continue;
    out[key] = { visible: raw.visible, opacity: clamp(raw.opacity, 0, 1) };
  }
  return out;
}

/** Field-by-field defaults so an imported preset always yields a complete config. */
const DEFAULT_PHYSICS: PhysicsConfig = {
  enabled: true,
  hairStiffness: 0.6,
  hairDamping: 0.5,
  eyeJellyIntensity: 0.5,
  clothIntensity: 0.5,
  earBounce: 0.5,
  bustIntensity: 0.5,
  bustSoftness: 0.5,
  breathEnabled: true,
  breathSpeed: 1,
  breathAmp: 0.5,
  autoBlink: true,
  blinkInterval: 4,
  ledPulse: false,
};

const PHYSICS_BOOL_KEYS = [
  'enabled',
  'breathEnabled',
  'autoBlink',
  'ledPulse',
] as const satisfies readonly (keyof PhysicsConfig)[];

const PHYSICS_RANGES: Record<Exclude<keyof PhysicsConfig, typeof PHYSICS_BOOL_KEYS[number]>, [number, number]> = {
  hairStiffness: [0.2, 2], hairDamping: [0.2, 1.5], eyeJellyIntensity: [0, 2],
  clothIntensity: [0, 2], earBounce: [0, 2], bustIntensity: [0, 2],
  bustSoftness: [0.5, 1.8], breathSpeed: [0.4, 2], breathAmp: [0, 2], blinkInterval: [1.5, 7],
};

function sanitizePhysicsConfig(value: unknown): PhysicsConfig {
  if (!isRecord(value)) throw new Error('physicsConfig must be an object');
  const out: PhysicsConfig = { ...DEFAULT_PHYSICS };
  let count = 0;
  for (const [key, raw] of Object.entries(value)) {
    if (count++ >= MAX_KEYS) throw new Error('physicsConfig has too many entries');
    if (!Object.prototype.hasOwnProperty.call(out, key)) {
      // Ignore unknown fields from newer/older versions rather than rejecting.
      continue;
    }
    if ((PHYSICS_BOOL_KEYS as readonly string[]).includes(key)) {
      if (typeof raw !== 'boolean') throw new Error(`physicsConfig.${key} must be a boolean`);
      (out as unknown as Record<string, boolean>)[key] = raw;
    } else {
      if (typeof raw !== 'number' || !Number.isFinite(raw)) {
        throw new Error(`physicsConfig.${key} must be a finite number`);
      }
      (out as unknown as Record<string, number>)[key] = clamp(raw, ...PHYSICS_RANGES[key as keyof typeof PHYSICS_RANGES]);
    }
  }
  return out;
}

/** Serialize a preset into a versioned, pretty-printed JSON string. */
export function serializePreset(preset: LookPreset): string {
  const envelope: PresetEnvelope = { version: LOOK_PRESET_VERSION, preset };
  return JSON.stringify(envelope, null, 2);
}

/**
 * Parse and validate a preset JSON string. Throws a descriptive Error when the
 * input is malformed, has the wrong version, or contains invalid field values.
 */
export function parsePreset(text: string): LookPreset {
  if (typeof text !== 'string') throw new Error('Preset file must be text');
  if (text.length > MAX_LOOK_BYTES) throw new Error('Preset file is too large');

  let envelope: unknown;
  try {
    envelope = JSON.parse(text);
  } catch {
    throw new Error('Preset file is not valid JSON');
  }

  if (!isRecord(envelope)) throw new Error('Preset root must be an object');
  if (envelope.version !== LOOK_PRESET_VERSION) {
    throw new Error(`Unsupported preset version: ${String(envelope.version)}`);
  }
  const raw = envelope.preset;
  if (!isRecord(raw)) throw new Error('Preset payload is missing');

  if (typeof raw.label !== 'string') throw new Error('Preset label must be a string');
  const label = raw.label.trim().slice(0, MAX_LABEL_LENGTH) || 'Untitled';
  if (typeof raw.activeExpressionId !== 'string') {
    throw new Error('activeExpressionId must be a string');
  }
  if (
    raw.activeVowelId !== null &&
    (typeof raw.activeVowelId !== 'string' ||
      !VOWEL_IDS.has(raw.activeVowelId as VowelPreset['id']))
  ) {
    throw new Error('activeVowelId must be a known vowel id or null');
  }

  return {
    label,
    params: sanitizeParams(raw.params),
    activeExpressionId: raw.activeExpressionId,
    activeVowelId: raw.activeVowelId as VowelPreset['id'] | null,
    partStates: sanitizePartStates(raw.partStates),
    physicsConfig: sanitizePhysicsConfig(raw.physicsConfig),
  };
}


/** Resolve old or cross-character looks against the active rig, never replacing unrelated parts. */
export function fitLookToRig(look: LookPreset, current: LookPreset, definitions: readonly ParamDefinition[]) {
  const params = { ...current.params };
  const partStates = { ...current.partStates };
  let adapted = false;
  for (const { id, min, max } of definitions) {
    const value = look.params[id];
    if (typeof value === 'number') params[id] = clamp(value, min, max);
  }
  for (const id of Object.keys(partStates)) {
    if (Object.hasOwn(look.partStates, id)) partStates[id] = look.partStates[id];
    else adapted = true;
  }
  adapted ||= Object.keys(look.partStates).length !== Object.keys(partStates).length;
  return { preset: { ...look, params, partStates }, adapted };
}
