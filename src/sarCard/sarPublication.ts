import { parseGitHubRepoSpec } from '../accessories/githubAccessoryRepo.ts';
import { itemFileName, itemSlug, type SarItem } from './sarPresets.ts';

/** A ZIP entry, the manifest and the share link must all refer to exactly the same file. */
export function publicationFiles(items: readonly SarItem[]) {
  const paths = new Set<string>();
  return items.map((it) => {
    const name = itemFileName(it);
    let path = 'sar-cards/' + name;
    for (let i = 2; paths.has(path); i++) path = `sar-cards/${i}-${name}`;
    paths.add(path);
    return { it, path };
  });
}

export function publishedCardUrl(base: string, repo: string, path: string): string | null {
  const parsed = parseGitHubRepoSpec(repo);
  if (!parsed || !path) return null;
  const url = new URL(base);
  url.search = '';
  url.hash = '';
  url.searchParams.set('pkg', parsed.spec);
  url.searchParams.set('sar', itemSlug(path));
  return url.href;
}
