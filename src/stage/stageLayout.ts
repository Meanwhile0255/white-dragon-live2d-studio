import { slotOffsets } from './castCore.ts';

type CanvasSize = { canvasWidth: number; canvasHeight: number };

/** Fit the rig to the shorter axis. For groups, also reserve space for the Studio controls. */
export function stageHome(width: number, height: number, guests = 0, rig?: CanvasSize | null) {
  const desktop = width >= 1024;
  const aspect = width / Math.max(1, height);
  // A tall rig fills more of the viewport height at the same zoom. Match the
  // renderer's aspect fit without enlarging wider packs beyond the usual 3:4 frame.
  const modelAspect = rig ? Math.min(0.75, rig.canvasWidth / rig.canvasHeight) : 0.75;
  const fit = Math.min(1, aspect / modelAspect);
  const fill = width > height ? 0.78 : height < 680 ? 0.79 : 0.87;
  if (!guests) {
    if (desktop) return { zoom: 0.88, panX: 0, panY: -0.06 };
    // Narrow phones show a second row of quick actions above the model.
    const panY = -0.1;
    const maxFill = width < 568 ? Math.max(0.42, 1 - panY - 2 * 108 / height) : 1;
    return { zoom: Math.min(1.53, Math.min(fill, maxFill) / fit), panX: 0, panY };
  }

  const { xs, scale } = slotOffsets(guests + 1);
  // The desktop dock ends at 276px and the inspector occupies 324px on the right.
  const available = desktop ? (width - 600) / width : 0.97;
  const extent = Math.max(...xs) + 0.8 * scale * Math.min(1, 0.75 / aspect);
  const landscape = !desktop && width > height;
  // Leave room for the header and both rows of touch controls in landscape.
  const vertical = landscape ? Math.max(0.42, (height - 180) / height) / scale : Math.min(1.05, fill / fit);
  const zoom = Math.min(desktop ? 0.88 : vertical, available / extent);
  const center = desktop ? 0 : landscape ? 54 / height : 0.08;
  return { zoom, panX: desktop ? -48 / width : 0, panY: center + (1 - scale) * zoom };
}

type StageView = ReturnType<typeof stageHome>;

export function isHomeView(view: StageView, home: StageView): boolean {
  return Math.abs(view.zoom - home.zoom) < 0.006 &&
    Math.abs(view.panX - home.panX) < 0.006 && Math.abs(view.panY - home.panY) < 0.006;
}

/** Only the iOS Safari tab bars sample the overscan area. Ordinary webviews must not scroll. */
export function needsSafariBleed(userAgent: string, touchPoints: number) {
  const appleMobile = /iP(hone|ad|od)/.test(userAgent) || (/Macintosh/.test(userAgent) && touchPoints > 1);
  return appleMobile && /Version\/.*Safari\//.test(userAgent) && !/CriOS|FxiOS|EdgiOS|OPiOS/.test(userAgent);
}
