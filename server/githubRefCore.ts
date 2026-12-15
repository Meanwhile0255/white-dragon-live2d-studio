export const GITHUB_REF_CACHE_SEC = 60;
export const GITHUB_REF_FETCH_TIMEOUT_MS = 5_000;
export const GITHUB_REF_MAX_BYTES = 256 * 1024; // 256 KiB

const GITHUB_OWNER_RE = /^[A-Za-z0-9](?:[A-Za-z0-9-]{0,38})$/;
const GITHUB_REPO_RE = /^[A-Za-z0-9._-]{1,100}$/;
const GITHUB_REF_RE = /^[A-Za-z0-9._/-]{1,80}$/;
const GIT_SHA_RE = /^[0-9a-f]{40}$/i;
const GIT_NULL_SHA = '0000000000000000000000000000000000000000';
const PKT_HEX_RE = /^[0-9a-f]{4}$/i;

export interface GitHubRefTarget {
  readonly owner: string;
  readonly repo: string;
  readonly ref: string;
}

/** Validates `owner`, `repo`, and `ref` query params against strict GitHub identifier rules. */
export function parseGitHubRefQuery(url: URL): GitHubRefTarget | null {
  const owner = (url.searchParams.get('owner') ?? '').trim();
  const repo = (url.searchParams.get('repo') ?? '').trim().replace(/\.git$/i, '');
  const rawRef = (url.searchParams.get('ref') ?? '').trim();
  const ref = rawRef || 'main';

  if (
    !GITHUB_OWNER_RE.test(owner) ||
    !GITHUB_REPO_RE.test(repo) ||
    repo === '.' ||
    repo === '..' ||
    !GITHUB_REF_RE.test(ref) ||
    ref.includes('..') ||
    ref.includes('//') ||
    ref.startsWith('/') ||
    ref.endsWith('/')
  ) {
    return null;
  }

  return { owner, repo, ref };
}

/** Normalizes the cache key URL so arbitrary extra query parameters cannot bypass edge cache. */
export function buildGitHubRefCacheUrl(requestUrl: URL, target: GitHubRefTarget): string {
  const params = new URLSearchParams({
    owner: target.owner.toLowerCase(),
    repo: target.repo.toLowerCase(),
    ref: target.ref,
  });
  return `${requestUrl.origin}${requestUrl.pathname}?${params.toString()}`;
}

export function buildGitHubInfoRefsUrl(target: Pick<GitHubRefTarget, 'owner' | 'repo'>): string {
  return `https://github.com/${target.owner}/${target.repo}.git/info/refs?service=git-upload-pack`;
}

export function buildGitHubRefHeaders(): Record<string, string> {
  return {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': `public, max-age=${GITHUB_REF_CACHE_SEC}, s-maxage=${GITHUB_REF_CACHE_SEC}`,
    'x-content-type-options': 'nosniff',
    'referrer-policy': 'no-referrer',
  };
}

export interface GitPktLineScanResult {
  readonly branchSha: string | null;
  readonly peeledTagSha: string | null;
  readonly tagSha: string | null;
  readonly consumedBytes: number;
  readonly sawValidHeader: boolean;
  readonly malformed: boolean;
}

const textDecoder = new TextDecoder('utf-8');
const textEncoder = new TextEncoder();

/**
 * Incrementally parses Git smart HTTP pkt-lines over raw UTF-8 bytes so non-ASCII branch/tag
 * names elsewhere in the repository never skew packet byte lengths.
 */
export function scanGitUploadPackPktLines(
  bytes: Uint8Array,
  ref: string,
  prev?: Pick<GitPktLineScanResult, 'peeledTagSha' | 'tagSha' | 'sawValidHeader'>
): GitPktLineScanResult {
  const targetBranch = `refs/heads/${ref}`;
  const targetTag = `refs/tags/${ref}`;
  const targetPeeledTag = `refs/tags/${ref}^{}`;

  let offset = 0;
  let sawValidHeader = prev?.sawValidHeader ?? false;
  let peeledTagSha = prev?.peeledTagSha ?? null;
  let tagSha = prev?.tagSha ?? null;

  while (offset + 4 <= bytes.length) {
    const lenHex = String.fromCharCode(
      bytes[offset],
      bytes[offset + 1],
      bytes[offset + 2],
      bytes[offset + 3]
    );
    if (!PKT_HEX_RE.test(lenHex)) {
      return { branchSha: null, peeledTagSha, tagSha, consumedBytes: offset, sawValidHeader, malformed: true };
    }
    const pktLen = parseInt(lenHex, 16);
    if (pktLen === 0) {
      offset += 4;
      continue;
    }
    if (pktLen < 4) {
      return { branchSha: null, peeledTagSha, tagSha, consumedBytes: offset, sawValidHeader, malformed: true };
    }
    if (offset + pktLen > bytes.length) {
      // Wait for more bytes in streaming mode
      break;
    }

    const payloadBytes = bytes.subarray(offset + 4, offset + pktLen);
    offset += pktLen;

    const payload = textDecoder.decode(payloadBytes);
    if (payload.replace(/\r?\n$/, '') === '# service=git-upload-pack') {
      sawValidHeader = true;
      continue;
    }
    if (payload.startsWith('#')) {
      continue;
    }

    const nulIdx = payload.indexOf('\0');
    const line = (nulIdx >= 0 ? payload.slice(0, nulIdx) : payload).replace(/\r?\n$/, '');
    const spIdx = line.indexOf(' ');
    if (spIdx !== 40) continue;
    const sha = line.slice(0, 40);
    if (!GIT_SHA_RE.test(sha) || sha === GIT_NULL_SHA) continue;
    const refName = line.slice(41);

    if (refName === targetBranch) {
      return {
        branchSha: sha.toLowerCase(),
        peeledTagSha,
        tagSha,
        consumedBytes: offset,
        sawValidHeader,
        malformed: false,
      };
    }
    if (refName === targetPeeledTag) {
      peeledTagSha = sha.toLowerCase();
    } else if (refName === targetTag) {
      tagSha = sha.toLowerCase();
    }
  }

  return {
    branchSha: null,
    peeledTagSha,
    tagSha,
    consumedBytes: offset,
    sawValidHeader,
    malformed: false,
  };
}

/**
 * Resolves a branch (`refs/heads/<ref>`) or tag (`refs/tags/<ref>^{}` / `refs/tags/<ref>`)
 * commit SHA from a Git smart HTTP `git-upload-pack` advertisement.
 */
export function parseGitUploadPackRefSha(
  advertisement: Uint8Array | string,
  ref: string
): string | null {
  const bytes = typeof advertisement === 'string' ? textEncoder.encode(advertisement) : advertisement;
  const result = scanGitUploadPackPktLines(bytes, ref);
  if (result.malformed || !result.sawValidHeader) return null;
  return result.branchSha ?? result.peeledTagSha ?? result.tagSha;
}
