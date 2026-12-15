export const COMMAND_GROUPS = ['expressions', 'modes', 'stage', 'edit', 'share', 'help'] as const;
export const COMMAND_TABS = ['all', ...COMMAND_GROUPS] as const;
export type CommandTab = typeof COMMAND_TABS[number];

export interface SearchableCommand {
  group: typeof COMMAND_GROUPS[number];
  title: string;
  subtitle?: string;
  keywords: string;
}

function scoreCommand(item: SearchableCommand, q: string): number {
  const haystack = `${item.title} ${item.subtitle ?? ''} ${item.keywords}`.toLowerCase();
  const titleLower = item.title.toLowerCase();

  if (titleLower === q) return 1000;
  if (titleLower.startsWith(q)) return 600;
  if (haystack.includes(q)) return 400;

  const tokens = q.split(/\s+/).filter(Boolean);
  if (tokens.length > 1 && tokens.every((tk) => haystack.includes(tk))) {
    return 320;
  }

  // Fuzzy subsequence check on title/keywords for fast typing
  let qi = 0;
  for (let i = 0; i < haystack.length && qi < q.length; i++) {
    if (haystack[i] === q[qi]) qi++;
  }
  if (qi === q.length) return 120;

  return 0;
}

// Keep the long parameter list out of the default view. It is available in Edit
// and in global searches, with exact matches ranked ahead of fuzzy matches.
export function findCommands<T extends SearchableCommand>(
  commands: readonly T[],
  parameters: readonly T[],
  tab: CommandTab,
  query: string,
): T[] {
  const q = query.trim().toLowerCase();
  const available = tab === 'edit' || (tab === 'all' && q) ? [...commands, ...parameters] : commands;
  const scoped = tab === 'all' ? available : available.filter((item) => item.group === tab);
  if (!q) {
    return tab === 'all'
      ? COMMAND_GROUPS.flatMap((group) => scoped.filter((item) => item.group === group))
      : [...scoped];
  }
  return scoped
    .map((item) => ({ item, score: scoreCommand(item, q) }))
    .filter(({ score }) => score > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

export function nextCommandTab(current: CommandTab, key: string): CommandTab | null {
  const n = COMMAND_TABS.length;
  const index = COMMAND_TABS.indexOf(current);
  if (key === 'Home') return COMMAND_TABS[0];
  if (key === 'End') return COMMAND_TABS[n - 1];
  if (key === 'ArrowRight') return COMMAND_TABS[(index + 1) % n];
  if (key === 'ArrowLeft') return COMMAND_TABS[(index - 1 + n) % n];
  return null;
}
