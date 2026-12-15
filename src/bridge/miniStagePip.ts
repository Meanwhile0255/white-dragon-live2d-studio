export type MiniStageBackground = 'theme' | 'dark' | 'chroma';

export interface MiniStageWindowOptions {
  width?: number;
  height?: number;
  title?: string;
  theme?: 'light' | 'dark';
  lang?: string;
}

export interface MiniStageVisibilityInput {
  petBridgeAvailable: boolean;
  petBridgeChecked: boolean;
  isMobile: boolean;
  pipSupported: boolean;
}

export const DEFAULT_MINI_STAGE_WIDTH = 340;
export const DEFAULT_MINI_STAGE_HEIGHT = 460;
export const MINI_STAGE_MIN_ZOOM = 0.6;
export const MINI_STAGE_MAX_ZOOM = 2.4;
export const MINI_STAGE_DEFAULT_ZOOM = 0.96;
export const MINI_STAGE_DEFAULT_PAN_X = 0;
export const MINI_STAGE_DEFAULT_PAN_Y = -0.04;

const BG_ORDER: readonly MiniStageBackground[] = ['theme', 'dark', 'chroma'];

export function isDocumentPipSupported(targetWindow?: Pick<Window, 'documentPictureInPicture'> | null): boolean {
  const win = targetWindow === undefined ? (typeof window !== 'undefined' ? window : null) : targetWindow;
  if (!win) return false;
  return (
    'documentPictureInPicture' in win &&
    typeof win.documentPictureInPicture?.requestWindow === 'function'
  );
}

export function shouldShowMiniStageButton(input: MiniStageVisibilityInput): boolean {
  return input.petBridgeChecked && !input.petBridgeAvailable && !input.isMobile && input.pipSupported;
}

export function cycleMiniStageBackground(current: MiniStageBackground): MiniStageBackground {
  const idx = BG_ORDER.indexOf(current);
  return BG_ORDER[(idx + 1) % BG_ORDER.length];
}

export function clampMiniStageZoom(zoom: number): number {
  if (!Number.isFinite(zoom)) return MINI_STAGE_DEFAULT_ZOOM;
  return Math.max(MINI_STAGE_MIN_ZOOM, Math.min(MINI_STAGE_MAX_ZOOM, zoom));
}

export function clampMiniStagePan(pan: number): number {
  if (!Number.isFinite(pan)) return 0;
  return Math.max(-0.8, Math.min(0.8, pan));
}

export interface StyleSyncSourceDocument {
  head?: {
    querySelectorAll?: (selector: string) => Iterable<StyleSourceNode>;
  } | null;
}

export interface StyleSourceNode {
  tagName: string;
  rel?: string;
  href?: string;
  media?: string;
  crossOrigin?: string | null;
  textContent?: string | null;
  sheet?: { cssRules: ArrayLike<{ cssText: string }> } | null;
}

export interface StyleSyncTargetElement {
  textContent: string | null;
  rel?: string;
  href?: string;
  media?: string;
  crossOrigin?: string | null;
}

export interface StyleSyncTargetDocument<TNode extends StyleSyncTargetElement = StyleSyncTargetElement> {
  head?: {
    appendChild: (node: TNode) => unknown;
  } | null;
  createElement: (tagName: 'style' | 'link') => TNode;
}

/**
 * Copies <style> and <link rel="stylesheet"> elements from the opener document
 * into the Document PiP window so Tailwind CSS and theme tokens render identically.
 */
export function syncDocumentStyles<TNode extends StyleSyncTargetElement>(
  sourceDoc: StyleSyncSourceDocument,
  targetDoc: StyleSyncTargetDocument<TNode>
): number {
  if (!sourceDoc.head?.querySelectorAll || !targetDoc.head) return 0;
  let copied = 0;
  const nodes = sourceDoc.head.querySelectorAll('style, link[rel="stylesheet"]');
  for (const node of nodes) {
    const tag = node.tagName.toLowerCase();
    if (tag === 'style') {
      const styleEl = targetDoc.createElement('style');
      styleEl.textContent = node.textContent ?? '';
      targetDoc.head.appendChild(styleEl);
      copied++;
    } else if (tag === 'link' && node.href) {
      // A second request for a stylesheet in an about:blank PiP window can stall or be
      // cancelled. Reuse the opener's loaded rules. Cross-origin sheets still need a link.
      let css = '';
      try {
        if (node.sheet) css = Array.from(node.sheet.cssRules, (rule) => rule.cssText).join('\n');
      } catch {
        // Access to a cross-origin CSSOM is restricted.
      }
      if (css) {
        const style = targetDoc.createElement('style');
        if (node.media) style.media = node.media;
        style.textContent = css;
        targetDoc.head.appendChild(style);
        copied++;
        continue;
      }
      const linkEl = targetDoc.createElement('link');
      linkEl.rel = 'stylesheet';
      linkEl.href = node.href;
      if (node.media) linkEl.media = node.media;
      if (node.crossOrigin) linkEl.crossOrigin = node.crossOrigin;
      targetDoc.head.appendChild(linkEl);
      copied++;
    }
  }
  return copied;
}

export function syncMiniStageTheme(
  pipWindow: Pick<Window, 'document'> | null,
  theme: 'light' | 'dark',
  lang?: string
): void {
  if (!pipWindow?.document?.documentElement) return;
  pipWindow.document.documentElement.setAttribute('data-theme', theme);
  if (lang) {
    pipWindow.document.documentElement.lang = lang;
  }
}

export async function openMiniStageWindow(options: MiniStageWindowOptions = {}): Promise<Window> {
  if (!isDocumentPipSupported(window) || !window.documentPictureInPicture) {
    throw new Error('Document Picture-in-Picture is not supported in this browser.');
  }

  const width = options.width ?? DEFAULT_MINI_STAGE_WIDTH;
  const height = options.height ?? DEFAULT_MINI_STAGE_HEIGHT;
  const pipWindow = await window.documentPictureInPicture.requestWindow({
    width,
    height,
  });

  syncDocumentStyles(document, pipWindow.document);
  syncMiniStageTheme(pipWindow, options.theme ?? 'light', options.lang ?? document.documentElement.lang);

  pipWindow.document.title = options.title ?? document.title;
  pipWindow.document.documentElement.style.margin = '0';
  pipWindow.document.documentElement.style.padding = '0';
  pipWindow.document.documentElement.style.width = '100%';
  pipWindow.document.documentElement.style.height = '100%';
  pipWindow.document.documentElement.style.overflow = 'hidden';

  pipWindow.document.body.style.margin = '0';
  pipWindow.document.body.style.padding = '0';
  pipWindow.document.body.style.width = '100%';
  pipWindow.document.body.style.height = '100%';
  pipWindow.document.body.style.overflow = 'hidden';

  return pipWindow;
}

export function closeMiniStageWindow(pipWindow: Pick<Window, 'closed' | 'close'> | null): void {
  if (!pipWindow || pipWindow.closed) return;
  try {
    pipWindow.close();
  } catch {
    // Ignore close errors if browser already tore down the PiP window.
  }
}
