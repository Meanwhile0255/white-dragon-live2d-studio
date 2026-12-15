/**
 * Zero-React-overhead delegated fast tooltip controller.
 *
 * Performance properties:
 * - Single lazily-created DOM node reused across the entire Document (zero per-button React wrappers or re-renders).
 * - Only listens to element boundary / lifecycle events (never `pointermove`, never global MutationObserver / RAF).
 * - Ignores touch pointers and active drag gestures (`event.buttons !== 0`).
 * - Uses GPU-composited `translate3d` positioning and hides (`hidden = true`) when idle so no compositor layer stays allocated.
 */

export const STUDIO_TOOLTIP_ID = 'studio-fast-tooltip';
export const TOOLTIP_OPEN_DELAY_MS = 280;
export const TOOLTIP_SKIP_WINDOW_MS = 380;
export const TOOLTIP_HIDE_CLEANUP_MS = 120;
export const TOOLTIP_OFFSET_PX = 8;
export const TOOLTIP_VIEWPORT_PADDING_PX = 8;

export type TooltipSide = 'top' | 'bottom' | 'left' | 'right';

export interface ParsedTooltipText {
  label: string;
  shortcut: string | null;
}

export interface RectLike {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export interface TooltipPositionInput {
  anchor: RectLike;
  tooltipWidth: number;
  tooltipHeight: number;
  viewportWidth: number;
  viewportHeight: number;
  preferredSide?: TooltipSide;
  offset?: number;
  padding?: number;
}

export interface TooltipPositionResult {
  x: number;
  y: number;
  side: TooltipSide;
}

export interface FastTooltipOptions {
  openDelayMs?: number;
  skipWindowMs?: number;
  hideCleanupMs?: number;
  now?: () => number;
}

const TRAILING_PARENS_RE = /^(.*\S)\s+\(([^()]+)\)$/;

/**
 * Strict keyboard shortcut grammar so prose parentheticals like
 * "View post on X (Twitter)" or "Recenter view (double-click)"
 * are never misclassified as keyboard shortcuts.
 */
const SHORTCUT_TOKEN_RE =
  /^(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Esc|Tab|Space|Enter|[⌘⇧⌥⌃]+(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Esc|Tab|Space|Enter|⌫|↵|↑|↓|←|→)|(?:(?:Ctrl|Cmd|Alt|Opt|Shift|Meta)\+)+(?:[A-Z0-9]|F(?:[1-9]|1[0-2])|Esc|Tab|Space|Enter))$/;

export function parseTooltipText(rawText: string, explicitShortcut?: string | null): ParsedTooltipText {
  const trimmed = rawText.trim();
  const explicit = explicitShortcut?.trim();
  if (explicit) {
    return { label: trimmed, shortcut: explicit };
  }

  const match = TRAILING_PARENS_RE.exec(trimmed);
  if (!match) {
    return { label: trimmed, shortcut: null };
  }

  const candidate = match[2].trim();
  if (!SHORTCUT_TOKEN_RE.test(candidate)) {
    return { label: trimmed, shortcut: null };
  }

  return {
    label: match[1].trim(),
    shortcut: candidate,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

export function computeTooltipPosition({
  anchor,
  tooltipWidth,
  tooltipHeight,
  viewportWidth,
  viewportHeight,
  preferredSide = 'top',
  offset = TOOLTIP_OFFSET_PX,
  padding = TOOLTIP_VIEWPORT_PADDING_PX,
}: TooltipPositionInput): TooltipPositionResult {
  const spaceAbove = anchor.top - padding;
  const spaceBelow = viewportHeight - anchor.bottom - padding;
  const spaceLeft = anchor.left - padding;
  const spaceRight = viewportWidth - anchor.right - padding;

  const neededV = tooltipHeight + offset;
  const neededH = tooltipWidth + offset;

  let side: TooltipSide = preferredSide;
  if (preferredSide === 'top') {
    if (spaceAbove < neededV && spaceBelow > spaceAbove) {
      side = 'bottom';
    }
  } else if (preferredSide === 'bottom') {
    if (spaceBelow < neededV && spaceAbove > spaceBelow) {
      side = 'top';
    }
  } else if (preferredSide === 'left') {
    if (spaceLeft < neededH && spaceRight > spaceLeft) {
      side = 'right';
    }
  } else if (preferredSide === 'right') {
    if (spaceRight < neededH && spaceLeft > spaceRight) {
      side = 'left';
    }
  }

  const maxX = viewportWidth - tooltipWidth - padding;
  const maxY = viewportHeight - tooltipHeight - padding;

  let rawX: number;
  let rawY: number;

  if (side === 'top') {
    rawX = anchor.left + (anchor.width - tooltipWidth) / 2;
    rawY = anchor.top - tooltipHeight - offset;
  } else if (side === 'bottom') {
    rawX = anchor.left + (anchor.width - tooltipWidth) / 2;
    rawY = anchor.bottom + offset;
  } else if (side === 'left') {
    rawX = anchor.left - tooltipWidth - offset;
    rawY = anchor.top + (anchor.height - tooltipHeight) / 2;
  } else {
    rawX = anchor.right + offset;
    rawY = anchor.top + (anchor.height - tooltipHeight) / 2;
  }

  return {
    x: Math.round(clamp(rawX, padding, maxX)),
    y: Math.round(clamp(rawY, padding, maxY)),
    side,
  };
}

function parseSideAttr(value: string | null): TooltipSide {
  if (value === 'bottom' || value === 'left' || value === 'right' || value === 'top') {
    return value;
  }
  return 'top';
}

function findTooltipTarget(node: EventTarget | null): HTMLElement | null {
  if (!node || typeof node !== 'object') return null;
  const el = 'closest' in node
    ? (node as Element)
    : ('parentElement' in node ? (node as Node).parentElement : null);
  if (!el || typeof el.closest !== 'function') return null;
  return el.closest('[data-tooltip]') as HTMLElement | null;
}

function shouldSuppressTarget(el: HTMLElement): boolean {
  // Don't cover an open dropdown / popover menu triggered by this button.
  if (el.getAttribute('aria-expanded') === 'true' && el.hasAttribute('aria-haspopup')) {
    return true;
  }
  return false;
}

function attachDescribedBy(target: HTMLElement): void {
  const current = target.getAttribute('aria-describedby');
  if (!current) {
    target.setAttribute('aria-describedby', STUDIO_TOOLTIP_ID);
    return;
  }
  const tokens = current.split(/\s+/);
  if (!tokens.includes(STUDIO_TOOLTIP_ID)) {
    target.setAttribute('aria-describedby', `${current} ${STUDIO_TOOLTIP_ID}`);
  }
}

function detachDescribedBy(target: HTMLElement): void {
  const current = target.getAttribute('aria-describedby');
  if (!current) return;
  const next = current
    .split(/\s+/)
    .filter((token) => token && token !== STUDIO_TOOLTIP_ID)
    .join(' ');
  if (next) {
    target.setAttribute('aria-describedby', next);
  } else {
    target.removeAttribute('aria-describedby');
  }
}

function isFocusVisible(el: HTMLElement): boolean {
  try {
    return typeof el.matches === 'function' && el.matches(':focus-visible');
  } catch {
    return false;
  }
}

export function createFastTooltipController(doc: Document, options: FastTooltipOptions = {}): () => void {
  const openDelayMs = options.openDelayMs ?? TOOLTIP_OPEN_DELAY_MS;
  const skipWindowMs = options.skipWindowMs ?? TOOLTIP_SKIP_WINDOW_MS;
  const hideCleanupMs = options.hideCleanupMs ?? TOOLTIP_HIDE_CLEANUP_MS;
  const now = options.now ?? (() => Date.now());
  const win = doc.defaultView ?? (typeof window !== 'undefined' ? window : null);

  let rootEl: HTMLDivElement | null = null;
  let labelEl: HTMLSpanElement | null = null;
  let kbdEl: HTMLElement | null = null;

  let pointerTarget: HTMLElement | null = null;
  let focusTarget: HTMLElement | null = null;
  let activeTarget: HTMLElement | null = null;
  let activeSource: 'pointer' | 'focus' | null = null;
  let describedTarget: HTMLElement | null = null;
  let suppressedTarget: HTMLElement | null = null;
  let isOpen = false;
  let lastClosedAt = 0;

  let openTimer: ReturnType<typeof setTimeout> | null = null;
  let hideCleanupTimer: ReturnType<typeof setTimeout> | null = null;

  function ensureTooltipElement(): boolean {
    if (rootEl && rootEl.isConnected) return true;
    if (!doc.body) return false;

    const root = doc.createElement('div');
    root.id = STUDIO_TOOLTIP_ID;
    root.className = 'studio-tooltip';
    root.setAttribute('role', 'tooltip');
    root.setAttribute('aria-hidden', 'true');
    root.dataset.state = 'closed';
    root.dataset.side = 'top';
    root.dataset.instant = 'false';
    root.hidden = true;

    const surface = doc.createElement('span');
    surface.className = 'studio-tooltip-surface';

    const label = doc.createElement('span');
    label.className = 'studio-tooltip-label';

    const kbd = doc.createElement('kbd');
    kbd.className = 'studio-tooltip-kbd';
    kbd.hidden = true;

    surface.appendChild(label);
    surface.appendChild(kbd);
    root.appendChild(surface);
    doc.body.appendChild(root);

    rootEl = root;
    labelEl = label;
    kbdEl = kbd;
    return true;
  }

  function clearOpenTimer(): void {
    if (openTimer !== null) {
      clearTimeout(openTimer);
      openTimer = null;
    }
  }

  function clearHideCleanupTimer(): void {
    if (hideCleanupTimer !== null) {
      clearTimeout(hideCleanupTimer);
      hideCleanupTimer = null;
    }
  }

  function hideTooltip(recordSkipWindow: boolean): void {
    clearOpenTimer();

    if (describedTarget) {
      detachDescribedBy(describedTarget);
      describedTarget = null;
    }
    activeTarget = null;
    activeSource = null;

    if (!isOpen) return;
    isOpen = false;

    if (recordSkipWindow) {
      lastClosedAt = now();
    } else {
      lastClosedAt = 0;
    }

    if (!rootEl) return;
    rootEl.dataset.instant = 'false';
    rootEl.dataset.state = 'closed';
    rootEl.setAttribute('aria-hidden', 'true');

    clearHideCleanupTimer();
    hideCleanupTimer = setTimeout(() => {
      hideCleanupTimer = null;
      if (!isOpen && rootEl) {
        rootEl.hidden = true;
      }
    }, hideCleanupMs);
  }

  function showTooltip(target: HTMLElement, source: 'pointer' | 'focus', instant: boolean): void {
    clearOpenTimer();
    if (!target.isConnected || shouldSuppressTarget(target)) {
      hideTooltip(false);
      return;
    }

    const rawText = target.getAttribute('data-tooltip');
    if (!rawText || !rawText.trim()) {
      hideTooltip(false);
      return;
    }

    const anchor = target.getBoundingClientRect();
    const viewportWidth = win?.innerWidth ?? doc.documentElement?.clientWidth ?? 0;
    const viewportHeight = win?.innerHeight ?? doc.documentElement?.clientHeight ?? 0;

    // Abort if anchor is hidden, collapsed, or off-screen (e.g. .chrome-off).
    if (
      (anchor.width === 0 && anchor.height === 0) ||
      anchor.right < 0 ||
      anchor.bottom < 0 ||
      (viewportWidth > 0 && anchor.left > viewportWidth) ||
      (viewportHeight > 0 && anchor.top > viewportHeight)
    ) {
      hideTooltip(false);
      return;
    }

    if (!ensureTooltipElement() || !rootEl || !labelEl || !kbdEl) return;

    const { label, shortcut } = parseTooltipText(rawText, target.getAttribute('data-tooltip-kbd'));
    if (!label && !shortcut) {
      hideTooltip(false);
      return;
    }

    if (describedTarget && describedTarget !== target) {
      detachDescribedBy(describedTarget);
      describedTarget = null;
    }

    clearHideCleanupTimer();

    labelEl.textContent = label;
    if (shortcut) {
      kbdEl.textContent = shortcut;
      kbdEl.hidden = false;
    } else {
      kbdEl.textContent = '';
      kbdEl.hidden = true;
    }

    const preferredSide = parseSideAttr(target.getAttribute('data-tooltip-side'));
    const wasOpen = isOpen;

    // Set initial closed/side state BEFORE measuring so cold-open runs a single clean layout flush.
    rootEl.dataset.instant = instant ? 'true' : 'false';
    if (!wasOpen) {
      rootEl.dataset.side =
        preferredSide === 'top' && anchor.top < 64 ? 'bottom' : preferredSide;
      rootEl.dataset.state = 'closed';
    }
    rootEl.hidden = false;

    const tooltipWidth = rootEl.offsetWidth;
    const tooltipHeight = rootEl.offsetHeight;

    const pos = computeTooltipPosition({
      anchor,
      tooltipWidth,
      tooltipHeight,
      viewportWidth: viewportWidth || anchor.right + tooltipWidth,
      viewportHeight: viewportHeight || anchor.bottom + tooltipHeight,
      preferredSide,
    });

    rootEl.dataset.side = pos.side;
    rootEl.style.transform = `translate3d(${pos.x}px, ${pos.y}px, 0)`;
    rootEl.dataset.state = 'open';
    rootEl.setAttribute('aria-hidden', 'false');

    activeTarget = target;
    activeSource = source;
    isOpen = true;

    // Only link aria-describedby when the tooltip adds info beyond aria-label (avoids duplicate screen-reader speech).
    const ariaLabel = target.getAttribute('aria-label')?.trim() ?? '';
    const duplicatesAriaLabel = !shortcut && ariaLabel.length > 0 && ariaLabel === label;
    if (!duplicatesAriaLabel) {
      attachDescribedBy(target);
      describedTarget = target;
    } else if (describedTarget === target) {
      detachDescribedBy(target);
      describedTarget = null;
    }
  }

  function scheduleOpen(target: HTMLElement): void {
    clearOpenTimer();

    if (shouldSuppressTarget(target)) {
      if (activeSource === 'pointer') hideTooltip(false);
      return;
    }

    const warm =
      (isOpen && activeSource === 'pointer') ||
      (lastClosedAt > 0 && now() - lastClosedAt <= skipWindowMs);
    if (warm || openDelayMs <= 0) {
      showTooltip(target, 'pointer', true);
      return;
    }

    openTimer = setTimeout(() => {
      openTimer = null;
      if (pointerTarget === target) {
        showTooltip(target, 'pointer', false);
      }
    }, openDelayMs);
  }

  const onPointerOver = (event: PointerEvent): void => {
    // Only hover-capable pointers; skip touch taps and active drag gestures.
    if (event.pointerType === 'touch' || event.buttons !== 0) return;

    const target = findTooltipTarget(event.target);
    if (!target) {
      if (
        (pointerTarget && !pointerTarget.isConnected) ||
        (activeSource === 'pointer' && activeTarget && !activeTarget.isConnected)
      ) {
        pointerTarget = null;
        suppressedTarget = null;
        hideTooltip(false);
      }
      return;
    }
    if (target === pointerTarget) return;
    if (target === suppressedTarget) {
      pointerTarget = target;
      return;
    }

    pointerTarget = target;
    suppressedTarget = null;
    scheduleOpen(target);
  };

  const onPointerOut = (event: PointerEvent): void => {
    if (event.pointerType === 'touch') return;
    if (!pointerTarget && !suppressedTarget && activeSource !== 'pointer') return;

    const from = event.target as Node | null;
    const related = event.relatedTarget as Node | null;

    if (
      suppressedTarget &&
      (!from || suppressedTarget.contains(from)) &&
      (!related || !suppressedTarget.contains(related))
    ) {
      suppressedTarget = null;
    }

    if (
      pointerTarget &&
      from &&
      pointerTarget.contains(from) &&
      (!related || !pointerTarget.contains(related))
    ) {
      const leavingTarget = pointerTarget;
      pointerTarget = null;
      clearOpenTimer();
      if (activeSource === 'pointer' && activeTarget === leavingTarget) {
        hideTooltip(true);
      }
    }
  };

  const onPointerDown = (event: PointerEvent): void => {
    if (!pointerTarget && !isOpen && openTimer === null) return;
    suppressedTarget = findTooltipTarget(event.target) ?? pointerTarget;
    hideTooltip(false);
  };

  const onFocusIn = (event: FocusEvent): void => {
    const target = findTooltipTarget(event.target);
    if (!target || !isFocusVisible(target)) return;
    focusTarget = target;
    suppressedTarget = null;
    showTooltip(target, 'focus', false);
  };

  const onFocusOut = (event: FocusEvent): void => {
    if (!focusTarget && activeSource !== 'focus') return;
    const from = event.target as Node | null;
    const related = event.relatedTarget as Node | null;
    const current = focusTarget ?? (activeSource === 'focus' ? activeTarget : null);
    if (!current) return;
    if (from && !current.contains(from)) return;
    if (related && current.contains(related)) return;

    focusTarget = null;
    if (activeSource === 'focus') {
      hideTooltip(false);
    }
  };

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!isOpen && openTimer === null) return;
    // Let Tab move focus cleanly to the next element (focusin will show its tooltip).
    if (event.key === 'Tab') return;
    if (event.key === 'Escape') {
      suppressedTarget = pointerTarget;
    }
    hideTooltip(false);
  };

  const onScroll = (): void => {
    if (!isOpen && openTimer === null) return;
    hideTooltip(false);
  };

  const onWindowBlur = (): void => {
    pointerTarget = null;
    focusTarget = null;
    suppressedTarget = null;
    hideTooltip(false);
  };

  doc.addEventListener('pointerover', onPointerOver, { passive: true });
  doc.addEventListener('pointerout', onPointerOut, { passive: true });
  doc.addEventListener('pointerdown', onPointerDown, { capture: true, passive: true });
  doc.addEventListener('focusin', onFocusIn, { passive: true });
  doc.addEventListener('focusout', onFocusOut, { passive: true });
  doc.addEventListener('keydown', onKeyDown, { capture: true, passive: true });
  doc.addEventListener('scroll', onScroll, { capture: true, passive: true });
  win?.addEventListener('blur', onWindowBlur);
  win?.addEventListener('resize', onScroll, { passive: true });

  return () => {
    clearOpenTimer();
    clearHideCleanupTimer();
    if (describedTarget) {
      detachDescribedBy(describedTarget);
      describedTarget = null;
    }
    activeTarget = null;
    activeSource = null;
    pointerTarget = null;
    focusTarget = null;
    suppressedTarget = null;
    isOpen = false;

    doc.removeEventListener('pointerover', onPointerOver);
    doc.removeEventListener('pointerout', onPointerOut);
    doc.removeEventListener('pointerdown', onPointerDown, true);
    doc.removeEventListener('focusin', onFocusIn);
    doc.removeEventListener('focusout', onFocusOut);
    doc.removeEventListener('keydown', onKeyDown, true);
    doc.removeEventListener('scroll', onScroll, true);
    win?.removeEventListener('blur', onWindowBlur);
    win?.removeEventListener('resize', onScroll);

    if (rootEl && rootEl.parentNode) {
      rootEl.parentNode.removeChild(rootEl);
    }
    rootEl = null;
    labelEl = null;
    kbdEl = null;
  };
}

const installedDocs = new WeakMap<Document, () => void>();

/**
 * Idempotently installs the delegated fast tooltip controller on a Document
 * (main Studio window, Electron pet window, or Document PiP Mini Stage).
 */
export function installFastTooltips(doc: Document | null | undefined): () => void {
  if (!doc) return () => {};
  const existing = installedDocs.get(doc);
  if (existing) return existing;

  const dispose = createFastTooltipController(doc);
  const cleanup = () => {
    if (installedDocs.get(doc) === cleanup) {
      installedDocs.delete(doc);
      dispose();
    }
  };
  installedDocs.set(doc, cleanup);
  return cleanup;
}
