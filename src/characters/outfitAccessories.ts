import type { Live2DPartMeta } from '../types/live2d';

/**
 * Body features that live in the `accessory` group but belong to the character itself
 * (same id prefixes `deriveRigCapabilities` reads) — never treated as removable outfit pieces.
 */
const ANATOMY_ID_PREFIXES = ['cat_ear', 'whale_tail', 'head_fin'] as const;

export interface OutfitAccessoryRig {
  readonly neckPivot: readonly [number, number];
  readonly parts: readonly Pick<Live2DPartMeta, 'id' | 'group' | 'bounds' | 'visible'>[];
}

/**
 * Lists the accessory layers worn on the outfit (straps, ribbons, pouches, charms …), derived
 * purely from the rig so no character is hardcoded:
 * `accessory` group, shown by default, not a declared prop, not an anatomy feature, and sitting
 * below the neck pivot (head-worn pieces such as bows and headdresses stay on).
 * Order follows the rig's part order.
 */
export function resolveOutfitAccessoryIds(
  rig: OutfitAccessoryRig,
  propIds: Iterable<string> = []
): string[] {
  const props = new Set(propIds);
  const neckY = rig.neckPivot[1];
  const out: string[] = [];
  for (const part of rig.parts) {
    if (part.group !== 'accessory') continue;
    if (!part.visible) continue;
    if (props.has(part.id) || part.id.startsWith('prop_')) continue;
    if (ANATOMY_ID_PREFIXES.some((prefix) => part.id.startsWith(prefix))) continue;
    const centerY = part.bounds.y + part.bounds.h * 0.5;
    if (centerY <= neckY) continue;
    out.push(part.id);
  }
  return out;
}

/** How many of the given outfit accessories are currently worn (missing state = rig default on). */
export function countWornOutfitAccessories(
  ids: readonly string[],
  partStates: Readonly<Record<string, { visible: boolean } | undefined>>
): number {
  let worn = 0;
  for (const id of ids) {
    if (partStates[id]?.visible ?? true) worn++;
  }
  return worn;
}
