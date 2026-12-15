import { PARAM_DEFINITIONS, type ParamValues } from '../types/live2d.ts';

export type HeadAngles = Pick<ParamValues, 'ParamAngleX' | 'ParamAngleY'>;

const yaw = PARAM_DEFINITIONS.find((def) => def.id === 'ParamAngleX')!;
const pitch = PARAM_DEFINITIONS.find((def) => def.id === 'ParamAngleY')!;

export const headDirections = [pitch.max, pitch.defaultValue, pitch.min].flatMap((ParamAngleY) =>
  [yaw.min, yaw.defaultValue, yaw.max].map((ParamAngleX) => ({ ParamAngleX, ParamAngleY }))
);

export function stepHead(key: string, x: number, y: number): HeadAngles | undefined {
  switch (key) {
    case 'Home': return { ParamAngleX: yaw.defaultValue, ParamAngleY: pitch.defaultValue };
    case 'ArrowLeft': x = Math.max(yaw.min, x - yaw.step); break;
    case 'ArrowRight': x = Math.min(yaw.max, x + yaw.step); break;
    case 'ArrowDown': y = Math.max(pitch.min, y - pitch.step); break;
    case 'ArrowUp': y = Math.min(pitch.max, y + pitch.step); break;
    default: return undefined;
  }
  return { ParamAngleX: x, ParamAngleY: y };
}
