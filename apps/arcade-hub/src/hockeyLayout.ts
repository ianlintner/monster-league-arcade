/**
 * Canvas sizing for the hockey page: one aspect-ratio-preserving size for
 * rendering and pointer coordinates.
 *
 * Phaser's FIT scale mode letterboxes the fixed 16:9 logical game inside the
 * canvas element's CSS box, mapping pointer coordinates through the same
 * uniform scale. If CSS sizes that box to a different ratio (a height cap plus
 * `width: auto`), Phaser still fits the internal game, but the frame around it
 * and the page layout disagree about where the picture is. So the page never
 * sets a loose max-height: `fitCanvasBox` computes one width/height pair for
 * the canvas from the space actually available and writes both.
 */
export const LOGICAL = { width: 960, height: 540 } as const;
export const ASPECT = LOGICAL.width / LOGICAL.height;

export interface Box {
  width: number;
  height: number;
}

export interface FitInput {
  /** Width available to the canvas (viewport minus page gutters, bezel padding). */
  availableWidth: number;
  /** Height available to the canvas (viewport minus everything above and below it). */
  availableHeight: number;
  /** Optional cap so a hi-dpi screen does not blow the pixel ratio past 2x. */
  maxWidth?: number;
}

/**
 * Largest 16:9 box that fits inside the available area, never larger than the
 * logical 960x540 (or the given max, for hi-dpi upscales) and never smaller
 * than a floor where the rink is still usable.
 */
export function fitCanvasBox(input: FitInput, max = LOGICAL): Box {
  const capW = Math.min(input.maxWidth ?? max.width, max.width);
  const w = Math.max(160, Math.min(input.availableWidth, capW));
  const h = Math.max(90, Math.min(input.availableHeight, max.height));
  let width = w;
  let height = width / ASPECT;
  if (height > h) {
    height = h;
    width = height * ASPECT;
  }
  width = Math.floor(width);
  height = Math.round(width / ASPECT);
  return { width, height };
}

export interface FitPageInput {
  innerWidth: number;
  innerHeight: number;
  /** Top edge of the stage (what sits above the rink: header, toolbar, scorebug). */
  stageTop: number;
  /** Height of the controls that must stay visible below the rink on this viewport. */
  reserveBelow: number;
  /** Page gutters + bezel around the canvas (see .gsn-chrome padding, bezel chrome). */
  gutterX?: number;
  /** Bezel padding + border on each side (see .gsn-canvas-bezel). */
  bezelX?: number;
  devicePixelRatio?: number;
}

/**
 * Size the canvas to the largest 16:9 box that leaves the whole rink (boards
 * and crowd) inside the viewport: width from the page gutters, height from the
 * stage's top edge and the reserved controls below.
 */
export function fitCanvasInPage(input: FitPageInput): Box {
  const gutterX = input.gutterX ?? 8;
  const bezelX = input.bezelX ?? 18;
  const availableWidth = Math.max(160, Math.min(input.innerWidth, 1180) - gutterX * 2 - bezelX);
  const availableHeight = Math.max(
    90,
    input.innerHeight - input.stageTop - input.reserveBelow - bezelX,
  );
  const maxWidth = Math.round(LOGICAL.width * Math.min(2, input.devicePixelRatio ?? 1));
  return fitCanvasBox({ availableWidth, availableHeight, maxWidth });
}

/** Write the size onto the canvas, clearing any CSS cap that would override it. */
export function applyCanvasBox(canvas: HTMLCanvasElement, box: Box): void {
  canvas.style.width = `${box.width}px`;
  canvas.style.height = `${box.height}px`;
  canvas.style.maxWidth = 'none';
  canvas.style.maxHeight = 'none';
  canvas.style.aspectRatio = `${LOGICAL.width} / ${LOGICAL.height}`;
}
