import { useEffect } from 'react';

const EDITOR = '.studio-sheet, [data-extension-hub], .sar-root, .studio-keyboard-dialog';

/** Keep the active editor inside the visual viewport without resizing the stage or reacting to pinch zoom. */
export function useMobileKeyboard(enabled: boolean) {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!enabled || !viewport) return;

    let editor: HTMLElement | null = null;
    let frame = 0;
    const clear = () => {
      editor?.removeAttribute('data-soft-keyboard');
      editor?.style.removeProperty('--keyboard-inset');
      editor?.style.removeProperty('--keyboard-height-available');
      editor = null;
    };
    const update = () => {
      const input = document.activeElement;
      if (
        !input ||
        !input.matches(
          'input:is([type="search"], [type="text"], [type="url"], [type="password"], :not([type])), textarea:not([readonly])'
        ) ||
        viewport.scale !== 1 ||
        innerHeight - viewport.height < 80
      )
        return clear();
      const next = input.closest<HTMLElement>(EDITOR);
      if (next !== editor) clear();
      if (!next) return;
      editor = next;
      const inset = Math.max(0, innerHeight - viewport.offsetTop - viewport.height);
      editor.setAttribute('data-soft-keyboard', '');
      editor.style.setProperty('--keyboard-inset', inset + 'px');
      editor.style.setProperty('--keyboard-height-available', viewport.height + 'px');
      const rect = input.getBoundingClientRect();
      if (rect.top < viewport.offsetTop || rect.bottom > viewport.offsetTop + viewport.height) {
        input.scrollIntoView({ block: 'nearest' });
      }
    };
    const schedule = () => {
      window.cancelAnimationFrame(frame);
      frame = window.requestAnimationFrame(update);
    };
    document.addEventListener('focusin', schedule);
    document.addEventListener('focusout', schedule);
    viewport.addEventListener('resize', schedule);
    viewport.addEventListener('scroll', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('focusin', schedule);
      document.removeEventListener('focusout', schedule);
      viewport.removeEventListener('resize', schedule);
      viewport.removeEventListener('scroll', schedule);
      clear();
    };
  }, [enabled]);
}
