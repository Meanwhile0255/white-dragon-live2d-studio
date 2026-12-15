export type WorkshopPlacement = 'desktop' | 'mobile';

export const WORKSHOP_LAYOUT = {
  /** Extra vertical clearance above the mobile bottom dock + floating mode pill. */
  mobileDockedBottomOffsetPx: 124,
  /** Minimum margin from the bottom edge (or safe-area-inset-bottom when larger). */
  mobileMinSafeBottomPx: 10,
  /** Minimum margin from the top edge (or safe-area-inset-top when larger). */
  mobileMinTopMarginPx: 12,
  /** Minimum horizontal margin on mobile (or safe-area-inset-left/right when larger). */
  mobileMinHorizontalMarginPx: 10,
  /** Maximum height of the expanded mobile sheet on tall viewports. */
  mobileMaxHeightPx: 520,
  /** Target relative height of the expanded mobile sheet on tall viewports. */
  mobilePreferredHeightRatio: 0.68,
  /**
   * Below or at this viewport height (e.g. phone landscape 320-430px), drop the expanded
   * mobile panel closer to the bottom safe edge so the header and artwork remain usable.
   */
  mobileCompactHeightThresholdPx: 520,
  /** Desktop `bottom-4` offset in pixels. */
  desktopBottomPx: 16,
  /** Clearance kept below the desktop top toolbar. */
  desktopTopClearancePx: 72,
  /** Maximum height of the expanded desktop shelf. */
  desktopMaxHeightPx: 620,
} as const;

export interface WorkshopPanelCssStyle {
  bottom?: string;
  left?: string;
  right?: string;
  maxHeight: string;
}

export interface WorkshopNumericLayoutInput {
  placement: WorkshopPlacement;
  viewportHeight: number;
  safeAreaTop?: number;
  safeAreaBottom?: number;
}

export interface WorkshopNumericLayout {
  compactMobile: boolean;
  bottomPx: number;
  maxHeightPx: number;
  minTopPx: number;
}

export function isCompactMobileViewportHeight(viewportHeight: number): boolean {
  return Number.isFinite(viewportHeight) && viewportHeight > 0
    ? viewportHeight <= WORKSHOP_LAYOUT.mobileCompactHeightThresholdPx
    : false;
}

/**
 * Computes exact numeric geometry for unit-testing viewport invariants across
 * mobile portrait, mobile landscape (with/without browser chrome & safe areas),
 * and short desktop viewports.
 */
export function computeWorkshopNumericLayout({
  placement,
  viewportHeight,
  safeAreaTop = 0,
  safeAreaBottom = 0,
}: WorkshopNumericLayoutInput): WorkshopNumericLayout {
  const safeH = Number.isFinite(viewportHeight) && viewportHeight > 0 ? viewportHeight : 0;
  const topInset = Math.max(0, Number.isFinite(safeAreaTop) ? safeAreaTop : 0);
  const bottomInset = Math.max(0, Number.isFinite(safeAreaBottom) ? safeAreaBottom : 0);

  if (placement === 'desktop') {
    const bottomPx = WORKSHOP_LAYOUT.desktopBottomPx;
    const available = Math.max(0, safeH - bottomPx - WORKSHOP_LAYOUT.desktopTopClearancePx);
    const maxHeightPx = Math.min(WORKSHOP_LAYOUT.desktopMaxHeightPx, available);
    return {
      compactMobile: false,
      bottomPx,
      maxHeightPx,
      minTopPx: safeH - bottomPx - maxHeightPx,
    };
  }

  const compactMobile = isCompactMobileViewportHeight(safeH);
  const safeBottom = Math.max(WORKSHOP_LAYOUT.mobileMinSafeBottomPx, bottomInset);
  const safeTop = Math.max(WORKSHOP_LAYOUT.mobileMinTopMarginPx, topInset);
  const bottomPx = compactMobile
    ? safeBottom
    : safeBottom + WORKSHOP_LAYOUT.mobileDockedBottomOffsetPx;
  const available = Math.max(0, safeH - bottomPx - safeTop);
  const maxHeightPx = compactMobile
    ? Math.min(WORKSHOP_LAYOUT.mobileMaxHeightPx, available)
    : Math.min(
        safeH * WORKSHOP_LAYOUT.mobilePreferredHeightRatio,
        WORKSHOP_LAYOUT.mobileMaxHeightPx,
        available,
      );

  return {
    compactMobile,
    bottomPx,
    maxHeightPx,
    minTopPx: safeH - bottomPx - maxHeightPx,
  };
}

/**
 * Builds CSS positioning & `maxHeight` rules using `100dvh` + `env(safe-area-inset-*)`
 * so the expanded panel can never overflow above the top of the viewport even while mobile
 * browser chrome animates between frames.
 */
export function buildWorkshopPanelStyle(
  placement: WorkshopPlacement,
  viewportHeight: number,
): WorkshopPanelCssStyle {
  if (placement === 'desktop') {
    const reserved = WORKSHOP_LAYOUT.desktopBottomPx + WORKSHOP_LAYOUT.desktopTopClearancePx;
    return {
      maxHeight: `min(${WORKSHOP_LAYOUT.desktopMaxHeightPx}px, calc(100dvh - ${reserved}px))`,
    };
  }

  const safeBottom = `max(${WORKSHOP_LAYOUT.mobileMinSafeBottomPx}px, env(safe-area-inset-bottom))`;
  const safeTop = `max(${WORKSHOP_LAYOUT.mobileMinTopMarginPx}px, env(safe-area-inset-top))`;
  const left = `max(${WORKSHOP_LAYOUT.mobileMinHorizontalMarginPx}px, env(safe-area-inset-left))`;
  const right = `max(${WORKSHOP_LAYOUT.mobileMinHorizontalMarginPx}px, env(safe-area-inset-right))`;
  const compactMobile = isCompactMobileViewportHeight(viewportHeight);

  if (compactMobile) {
    return {
      bottom: safeBottom,
      left,
      right,
      maxHeight: `min(${WORKSHOP_LAYOUT.mobileMaxHeightPx}px, calc(100dvh - ${safeBottom} - ${safeTop}))`,
    };
  }

  const dockedOffset = WORKSHOP_LAYOUT.mobileDockedBottomOffsetPx;
  return {
    bottom: `calc(${safeBottom} + ${dockedOffset}px)`,
    left,
    right,
    maxHeight: `min(${Math.round(WORKSHOP_LAYOUT.mobilePreferredHeightRatio * 100)}dvh, ${WORKSHOP_LAYOUT.mobileMaxHeightPx}px, calc(100dvh - ${safeBottom} - ${dockedOffset}px - ${safeTop}))`,
  };
}

export type WorkshopEscapeAction = 'none' | 'prompt' | 'panel';

export interface WorkshopEscapeInput {
  open: boolean;
  promptOpen: boolean;
  key: string;
  isComposing?: boolean;
  hasExternalModal?: boolean;
}

export function resolveWorkshopEscapeAction({
  open,
  promptOpen,
  key,
  isComposing = false,
  hasExternalModal = false,
}: WorkshopEscapeInput): WorkshopEscapeAction {
  if (!open || key !== 'Escape' || isComposing) return 'none';
  if (promptOpen) return 'prompt';
  if (hasExternalModal) return 'none';
  return 'panel';
}

export interface WorkshopOutsidePointerInput {
  open: boolean;
  promptOpen: boolean;
  isInsidePanel: boolean;
  hasExternalModal?: boolean;
}

export function shouldDismissWorkshopOnOutsidePointerDown({
  open,
  promptOpen,
  isInsidePanel,
  hasExternalModal = false,
}: WorkshopOutsidePointerInput): boolean {
  if (!open || promptOpen || isInsidePanel || hasExternalModal) return false;
  return true;
}
