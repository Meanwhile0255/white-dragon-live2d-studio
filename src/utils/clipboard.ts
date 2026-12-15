/** Old WebViews can reject both clipboard APIs. Callers must offer a manual copy on false. */
export async function copyTextToClipboard(
  text: string,
  field?: HTMLTextAreaElement | null
): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const previous = document.activeElement;
    const area = field ?? document.createElement('textarea');
    try {
      if (!field) {
        area.value = text;
        area.readOnly = true;
        area.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
        const host = previous?.closest('dialog[open]') ?? document.body;
        host.append(area);
      }
      area.focus({ preventScroll: true });
      area.select();
      return document.execCommand('copy');
    } catch {
      return false;
    } finally {
      if (!field) {
        area.remove();
        if (previous instanceof HTMLElement && previous.isConnected) previous.focus({ preventScroll: true });
      }
    }
  }
}

/** Mobile browsers can set the caret after the click handler, clearing a synchronous select(). */
export function selectCopyField({ currentTarget: area }: { currentTarget: HTMLTextAreaElement }): void {
  area.select();
  requestAnimationFrame(() => {
    if (area === document.activeElement) area.setSelectionRange(0, area.value.length);
  });
}
