/**
 * What every export carries for the VTube Studio route: the rules the user's AI starts from
 * (AGENTS.md) and get-vts-kit.py, which downloads one pinned release of the conversion kit. The kit
 * itself (scripts that drive PSD2Live) is a separate project, github.com/BEIzzI-awa/langcore-vts-kit,
 * so its third-party versions and hashes are maintained there. Bundled as text, loaded on demand.
 *
 * In the repo the two rule files are named *.export.md so coding agents working on the studio
 * itself do not take them as instructions for this repository.
 */
import studioLicense from '../../LICENSE?raw';

const sources = import.meta.glob('./vtsKit/**/*', { query: '?raw', import: 'default' }) as Record<
  string,
  () => Promise<string>
>;

const RENAMED: Record<string, string> = {
  'AGENTS.export.md': 'AGENTS.md',
  'CLAUDE.export.md': 'CLAUDE.md',
};

export async function loadVtsKitFiles(): Promise<Array<{ path: string; text: string }>> {
  const keys = Object.keys(sources).sort();
  const files = await Promise.all(
    keys.map(async (key) => {
      const rel = key.slice('./vtsKit/'.length);
      return { path: RENAMED[rel] ?? rel, text: await sources[key]() };
    })
  );
  // Keep the full license with the helper source, separate from the creator's model terms.
  files.push({ path: 'licenses/AGPL-3.0.txt', text: studioLicense });
  return files;
}
