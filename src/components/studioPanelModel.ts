import { PARAM_DEFINITIONS, type Live2DPartMeta, type ParamDefinition, type ParamGroupId } from '../types/live2d.ts';
import type { RigCapabilities } from '../characters/types';

export const PARAM_GROUP_ORDER: readonly ParamGroupId[] = ['head', 'eyes', 'mouth', 'brows', 'body'];
type PartGroup = Live2DPartMeta['group'];
export type PartFilter = 'all' | Exclude<PartGroup, 'head'>;
export const PART_GROUP_ORDER: readonly PartGroup[] = ['hair', 'head', 'face', 'accessory', 'body'];

interface LayerView {
  filter: PartFilter;
  query: string;
  expanded: readonly PartGroup[];
  beforeSearch?: readonly PartGroup[];
}

export const INITIAL_LAYER_VIEW: LayerView = { filter: 'all', query: '', expanded: [] };

// Only the first filter saves the full list. Nested searches and bulk actions edit the results.
export function filterLayerView(view: LayerView, filter: PartFilter, query: string): LayerView {
  const term = query.trim().toLowerCase();
  if (filter === view.filter && term === view.query.trim().toLowerCase()) return { ...view, query };
  const beforeSearch = view.beforeSearch ?? view.expanded;
  return filter === 'all' && !term
    ? { filter, query, expanded: beforeSearch }
    : { filter, query, expanded: PART_GROUP_ORDER, beforeSearch };
}

export function toggleLayerGroup(view: LayerView, group: PartGroup): LayerView {
  const expanded = view.expanded.includes(group)
    ? view.expanded.filter((g) => g !== group)
    : [...view.expanded, group];
  return { ...view, expanded };
}

export interface PhysicsToggleItem {
  key: 'enabled' | 'breathEnabled' | 'autoBlink' | 'ledPulse';
  title: string;
}

export type Head9AxisToggleStatus = 'active' | 'fallback' | 'off';

/**
 * Resolves the `Params -> Head` 9-axis switch state so the toggle remains visible on every rig,
 * retains the user's enabled preference across rig switches, and clearly indicates 3-axis fallback
 * on legacy rigs without 9-axis data.
 */
export function resolveHead9AxisStatus(
  enabled: boolean,
  supported: boolean
): Head9AxisToggleStatus {
  if (!enabled) return 'off';
  return supported ? 'active' : 'fallback';
}

export function filterParamDefinitionsForCapabilities(
  groupId: ParamGroupId | null,
  capabilities: RigCapabilities
): ParamDefinition[] {
  return PARAM_DEFINITIONS.filter((def) => {
    if (groupId !== null && def.group !== groupId) return false;
    if (!capabilities.ledGlow && def.id === 'ParamCatEarGlow') return false;
    if (!capabilities.whaleTail && def.id === 'ParamTailSway') return false;
    if (!capabilities.bust && (def.id === 'ParamBustX' || def.id === 'ParamBustY')) return false;
    if (!capabilities.starryEyes && def.id === 'ParamEyeStarry') return false;
    return true;
  });
}

export function buildPhysicsToggleItems(
  capabilities: RigCapabilities,
  labels: {
    physicsEngine: string;
    autoBreath: string;
    autoBlink: string;
    ledGlow: string;
  }
): PhysicsToggleItem[] {
  const items: PhysicsToggleItem[] = [
    { key: 'enabled', title: labels.physicsEngine },
    { key: 'breathEnabled', title: labels.autoBreath },
    { key: 'autoBlink', title: labels.autoBlink },
  ];
  if (capabilities.ledGlow) {
    items.push({ key: 'ledPulse', title: labels.ledGlow });
  }
  return items;
}

export function filterAndGroupParts(
  parts: readonly Live2DPartMeta[] | undefined,
  partFilter: PartFilter,
  partQuery: string,
  getPartLabel: (p: Live2DPartMeta) => string
): {
  filteredParts: Live2DPartMeta[];
  groupedParts: Array<{ group: Live2DPartMeta['group']; items: Live2DPartMeta[] }>;
} {
  if (!parts) {
    return { filteredParts: [], groupedParts: [] };
  }
  const q = partQuery.trim().toLowerCase();
  const filteredParts = [...parts]
    .sort((a, b) => b.zIndex - a.zIndex)
    .filter((p) => {
      if (partFilter === 'face') {
        if (p.group !== 'face' && p.group !== 'head') return false;
      } else if (partFilter !== 'all' && p.group !== partFilter) {
        return false;
      }
      if (!q) return true;
      const label = getPartLabel(p).toLowerCase();
      return (
        label.includes(q) ||
        p.name.toLowerCase().includes(q) ||
        p.nameZh.toLowerCase().includes(q) ||
        p.id.toLowerCase().includes(q)
      );
    });

  const buckets = new Map<Live2DPartMeta['group'], Live2DPartMeta[]>();
  for (const g of PART_GROUP_ORDER) buckets.set(g, []);
  for (const p of filteredParts) {
    buckets.get(p.group)?.push(p);
  }
  const groupedParts = PART_GROUP_ORDER.map((group) => ({
    group,
    items: buckets.get(group) ?? [],
  })).filter((entry) => entry.items.length > 0);

  return { filteredParts, groupedParts };
}
