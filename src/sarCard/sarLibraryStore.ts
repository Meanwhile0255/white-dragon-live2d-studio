// Card library state that lives in the browser: the GitHub repos the user follows for SAR cards and the
// items they favourited. Cards themselves come from IndexedDB (sarWorkshopStore.ts) and from the repos.
import { parseGitHubRepoSpec } from '../accessories/githubAccessoryRepo.ts';
import { fetchGitHubPackage } from '../packages/githubPackageRepo.ts';
import type { SarItem } from './sarPresets.ts';

const REPOS_KEY = 'langcore-sar-repos';
const FAVORITES_KEY = 'langcore-sar-favorites';
export const MAX_REPOS = 8;
const MAX_FAVORITES = 300;

function readList(key: string, max: number): string[] {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) ?? '[]');
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === 'string' && v.length <= 300).slice(0, max) : [];
  } catch {
    return [];
  }
}
function writeList(key: string, list: readonly string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(list));
  } catch {
    /* private mode or full: the list just lasts for this visit */
  }
}

/** Canonical `owner/repo[@ref]` or null when the text is not a GitHub repo. */
export function normalizeRepo(input: string): string | null {
  return parseGitHubRepoSpec(input)?.spec ?? null;
}

export function loadRepos(): string[] {
  const seen = new Set<string>();
  for (const v of readList(REPOS_KEY, MAX_REPOS)) {
    const spec = normalizeRepo(v);
    if (spec) seen.add(spec);
  }
  return [...seen];
}
export const saveRepos = (list: readonly string[]) => writeList(REPOS_KEY, list.slice(0, MAX_REPOS));

export const loadFavorites = () => new Set(readList(FAVORITES_KEY, MAX_FAVORITES));
export const saveFavorites = (set: ReadonlySet<string>) => writeList(FAVORITES_KEY, [...set].slice(-MAX_FAVORITES));

export interface RepoCards {
  spec: string;
  /** Package name from langcore.json. */
  name: string;
  items: SarItem[];
}

/** Loads one repo's `sarCards` through the shared package loader (same checks as characters / accessories). */
export async function fetchRepoCards(spec: string, signal?: AbortSignal, fetchImpl: typeof fetch = fetch): Promise<RepoCards> {
  const pkg = await fetchGitHubPackage(spec, fetchImpl, signal);
  return { spec: pkg.repo.spec, name: pkg.name, items: pkg.sarCards };
}
