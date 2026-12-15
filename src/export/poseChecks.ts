import type { ParamDefinition, ParamId } from '../types/live2d';

type PoseValues = Partial<Record<ParamId, number>>;

function signed(value: number): string {
  return value < 0 ? `neg${-value}` : `pos${value}`;
}

/** Static inputs shared by the Studio and downstream renderers, independent of rig geometry. */
export function buildPoseChecks(definitions: readonly ParamDefinition[]) {
  const params = new Map<string, ParamDefinition>(definitions.map((p) => [p.id, p]));
  if (params.size !== definitions.length) throw new Error('Duplicate parameter ID in pose checks');
  const cases: Array<{ id: string; values: PoseValues }> = [];
  const ids = new Set<string>();

  function add(id: string, values: PoseValues) {
    if (ids.has(id)) throw new Error(`Duplicate pose check: ${id}`);
    ids.add(id);
    for (const [key, value] of Object.entries(values)) {
      const param = params.get(key);
      if (!param || param.readOnlyPhysics) throw new Error(`Invalid pose input ${key} in ${id}`);
      if (!Number.isFinite(value) || value < param.min || value > param.max) {
        throw new Error(`Out-of-range pose input ${key}=${value} in ${id}`);
      }
    }
    cases.push({ id, values });
  }

  const blink = { ParamEyeLOpen: 0, ParamEyeROpen: 0 };
  const speak = { ParamMouthOpenY: 0.75 };
  function pair(id: string, values: PoseValues) {
    add(id, values);
    add(`${id}.blink.speak`, { ...values, ...blink, ...speak });
  }

  pair('neutral', {});
  add('blink.half', { ParamEyeLOpen: 0.5, ParamEyeROpen: 0.5 });
  add('blink', blink);
  add('speak', speak);
  add('gaze.neg1', { ParamEyeBallX: -1 });
  add('gaze.pos1', { ParamEyeBallX: 1 });

  // The neutral and yaw cases already cover the centre row of the 3x3 grid.
  for (const x of [-30, -15, 15, 30]) {
    pair(`yaw.${signed(x)}`, { ParamAngleX: x });
  }
  for (const y of [-30, 30]) {
    pair(`pitch.${signed(y)}`, { ParamAngleY: y });
    for (const x of [-30, 30]) {
      pair(`yaw.${signed(x)}.pitch.${signed(y)}`, { ParamAngleX: x, ParamAngleY: y });
    }
  }

  // Exercise the head/neck seam with the body tilted both with and against the head.
  for (const x of [-18, 18]) {
    for (const y of [-12, 12]) {
      for (const z of [-10, 10]) {
        add(`yaw.${signed(x)}.pitch.${signed(y)}.bodyZ.${signed(z)}`, {
          ParamAngleX: x, ParamAngleY: y, ParamBodyAngleZ: z,
        });
      }
    }
  }

  return {
    version: 1,
    reset: 'parameters.json:default',
    physics: 'paused',
    framing: 'full-canvas',
    note: 'Disable tracking, auto-blink, breathing, motions and expressions. Reset to defaults before each case, then apply absolute values. Skip cases with unmapped inputs.',
    cases,
  };
}
