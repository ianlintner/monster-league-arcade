/**
 * The pixel grid: every game pixel on the screen has one size.
 *
 * The picture's short side is 240 to 320 game pixels, and one game pixel is a whole number of
 * device pixels, so nothing is ever stretched or smeared. The picture covers the window; the part
 * that does not divide evenly (less than one game pixel) hangs over the right and bottom edge.
 *
 * No whole number lands inside 240 to 320 when the short side is 321 to 479 or 641 to 719 device
 * pixels. Those small windows get the nearest one instead of a fraction.
 */

/** Allowed short side of the picture in game pixels, and the size we like best. */
export const SHORT_SIDE = { min: 240, ideal: 270, max: 320 } as const;

export interface PixelGrid {
  /** Device pixels per game pixel, always a whole number. */
  readonly scale: number;
  /** Picture size in game pixels. */
  readonly width: number;
  readonly height: number;
  /** Size of the picture on the page, in CSS pixels. */
  readonly cssWidth: number;
  readonly cssHeight: number;
  /** Device pixels per CSS pixel the grid was made for. */
  readonly dpr: number;
  readonly portrait: boolean;
}

/** Whole device pixels in a CSS length; browsers round the same way at odd zoom levels. */
function devicePixels(css: number, dpr: number): number {
  return Math.max(1, Math.round(Math.max(0, css) * dpr));
}

/**
 * How many device pixels long a box is. The browser may report the exact number; it only counts
 * when it agrees with the CSS length times the ratio, because a simulated phone reports the CSS
 * length itself.
 */
export function deviceLength(css: number, ratio: number, reported?: number): number {
  if (reported !== undefined && reported >= 1 && Math.abs(reported - css * ratio) <= 1.5) {
    return reported;
  }
  return devicePixels(css, ratio);
}

/** The whole number of device pixels per game pixel for a short side of `short` device pixels. */
function wholeScale(short: number): number {
  let best = 1;
  let bestCost = Infinity;
  for (let scale = 1; scale <= Math.ceil(short / SHORT_SIDE.min) + 1; scale++) {
    const lines = Math.ceil(short / scale);
    const outside = Math.max(0, Math.log(lines / SHORT_SIDE.max), Math.log(SHORT_SIDE.min / lines));
    const cost = outside * 1000 + Math.abs(Math.log(lines / SHORT_SIDE.ideal));
    if (cost < bestCost) {
      best = scale;
      bestCost = cost;
    }
  }
  return best;
}

/** Fit the picture to a window of `cssWidth` x `cssHeight` CSS pixels. */
export function fitPixelGrid(cssWidth: number, cssHeight: number, dpr = 1): PixelGrid {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  return fitDevicePixels(devicePixels(cssWidth, ratio), devicePixels(cssHeight, ratio), ratio);
}

/** Fit the picture to a window that is exactly so many device pixels big. */
export function fitDevicePixels(
  deviceWidth: number,
  deviceHeight: number,
  ratio: number,
): PixelGrid {
  const scale = wholeScale(Math.min(deviceWidth, deviceHeight));
  const width = Math.ceil(deviceWidth / scale);
  const height = Math.ceil(deviceHeight / scale);
  return {
    scale,
    width,
    height,
    cssWidth: (width * scale) / ratio,
    cssHeight: (height * scale) / ratio,
    dpr: ratio,
    portrait: deviceHeight > deviceWidth,
  };
}

/** The game pixel under a point given in CSS pixels from the top left of the picture. */
export function windowToPicture(
  grid: PixelGrid,
  cssX: number,
  cssY: number,
): { x: number; y: number } {
  return {
    x: Math.floor((cssX * grid.dpr) / grid.scale),
    y: Math.floor((cssY * grid.dpr) / grid.scale),
  };
}
