import { useEffect, useState } from 'react';
import { needsSafariBleed } from '../stage/stageLayout';

/** Extra document paint above the visual viewport so iOS Safari can composite the status bar. */
export const SAFARI_BLEED_TOP = 120;
/** Extra document paint below so the compact tab bar can show the stage through Liquid Glass. */
export const SAFARI_BLEED_BOTTOM = 180;

export type SafariBleed = {
  active: boolean;
  padTop: number;
  padBottom: number;
  visualH: number;
  bandH: number;
};

const INACTIVE: SafariBleed = {
  active: false,
  padTop: 0,
  padBottom: 0,
  visualH: 0,
  bandH: 0,
};

function isStandaloneWebApp(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    Boolean((window.navigator as Navigator & { standalone?: boolean }).standalone)
  );
}

/**
 * iOS 26/27 Safari Liquid Glass only shows page pixels behind the status/tab bars
 * when the *document* is taller than the visual viewport and content is in normal
 * flow (not position:fixed). A 100dvh + overflow:hidden + fixed inset-0 shell
 * clips at the bar edge, so the bars fill with body background (the white strips).
 *
 * Recipe (Kelvin Man / on-device canvas studios): pad the document, scroll to the
 * pad, lock overflow, keep the stage in flow/absolute inside that band.
 */
export function useSafariBleed(enabled: boolean): SafariBleed {
  const [bleed, setBleed] = useState<SafariBleed>(INACTIVE);

  useEffect(() => {
    if (
      !enabled ||
      isStandaloneWebApp() ||
      !needsSafariBleed(navigator.userAgent, navigator.maxTouchPoints)
    ) {
      setBleed(INACTIVE);
      document.documentElement.classList.remove('safari-bleed');
      document.documentElement.style.removeProperty('--safari-bleed-band');
      return;
    }

    const portrait = window.matchMedia('(orientation: portrait)');
    const pin = () => {
      if (!portrait.matches) {
        setBleed(INACTIVE);
        document.documentElement.classList.remove('safari-bleed');
        document.documentElement.style.removeProperty('--safari-bleed-band');
        window.scrollTo(0, 0);
        return;
      }
      const visualH = Math.round(window.visualViewport?.height ?? window.innerHeight);
      const padTop = SAFARI_BLEED_TOP;
      const padBottom = SAFARI_BLEED_BOTTOM;
      const bandH = visualH + padTop + padBottom;
      setBleed({ active: true, padTop, padBottom, visualH, bandH });
      document.documentElement.classList.add('safari-bleed');
      document.documentElement.style.setProperty('--safari-bleed-band', `${bandH}px`);
      window.scrollTo(0, padTop);
    };

    pin();
    let restoreFrame = 0;
    const raf = window.requestAnimationFrame(() => {
      pin();
      if (!portrait.matches) return;
      // Glass bars cache the backdrop until a scroll/layout; nudge then restore.
      window.scrollTo(0, SAFARI_BLEED_TOP + 1);
      restoreFrame = window.requestAnimationFrame(() => {
        if (portrait.matches) window.scrollTo(0, SAFARI_BLEED_TOP);
      });
    });

    const keepPinned = () => {
      // Focusing a control can otherwise scroll the expanded document even with overflow hidden.
      if (
        portrait.matches &&
        window.scrollY !== SAFARI_BLEED_TOP &&
        !document.activeElement?.matches('input:not([type="range"]), textarea, select, [contenteditable]')
      ) {
        window.scrollTo(0, SAFARI_BLEED_TOP);
      }
    };
    window.addEventListener('scroll', keepPinned, { passive: true });
    window.addEventListener('focusin', keepPinned);
    window.addEventListener('focusout', keepPinned);
    portrait.addEventListener('change', pin);
    window.addEventListener('resize', pin);
    window.addEventListener('orientationchange', pin);
    window.visualViewport?.addEventListener('resize', pin);
    return () => {
      window.cancelAnimationFrame(raf);
      window.cancelAnimationFrame(restoreFrame);
      portrait.removeEventListener('change', pin);
      window.removeEventListener('scroll', keepPinned);
      window.removeEventListener('focusin', keepPinned);
      window.removeEventListener('focusout', keepPinned);
      window.removeEventListener('resize', pin);
      window.removeEventListener('orientationchange', pin);
      window.visualViewport?.removeEventListener('resize', pin);
      document.documentElement.classList.remove('safari-bleed');
      document.documentElement.style.removeProperty('--safari-bleed-band');
    };
  }, [enabled]);

  return bleed;
}
