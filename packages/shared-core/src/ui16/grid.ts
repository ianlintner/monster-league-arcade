/**
 * Which zoom to use for a window: the short side shows 240 to 320 game pixels and one game pixel is
 * a whole number of device pixels. The picture covers the window; at most one row or column of game
 * pixels is cut by the window edge.
 */
export interface Grid {
  /** Picture size in game pixels. */
  w: number;
  h: number;
  /** Device pixels per game pixel, always whole. */
  zoom: number;
  /** CSS pixels per game pixel. */
  css: number;
}

export const SHORT_MIN = 240;
export const SHORT_MAX = 320;
const SHORT_AIM = 270;

/**
 * The best whole zoom for a short side of `short` device pixels: nearest to 270 game pixels, and
 * inside 240 to 320 whenever a whole number allows it. The match stage uses the same rule, so both
 * pictures always share one grid.
 */
function wholeZoom(short: number): number {
  let best = 1;
  let bestCost = Infinity;
  for (let zoom = 1; zoom <= Math.ceil(short / SHORT_MIN) + 1; zoom++) {
    const lines = Math.ceil(short / zoom);
    const outside = Math.max(0, Math.log(lines / SHORT_MAX), Math.log(SHORT_MIN / lines));
    const cost = outside * 1000 + Math.abs(Math.log(lines / SHORT_AIM));
    if (cost < bestCost) [best, bestCost] = [zoom, cost];
  }
  return best;
}

export function pickGrid(cssW: number, cssH: number, dpr = 1): Grid {
  const ratio = Number.isFinite(dpr) && dpr > 0 ? dpr : 1;
  const dw = Math.max(1, Math.round(cssW * ratio));
  const dh = Math.max(1, Math.round(cssH * ratio));
  const zoom = wholeZoom(Math.min(dw, dh));
  return { w: Math.ceil(dw / zoom), h: Math.ceil(dh / zoom), zoom, css: zoom / ratio };
}
