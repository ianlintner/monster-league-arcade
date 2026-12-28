/**
 * The ground picture: the field or the ice, as colour numbers, in several levels of detail.
 *
 * A level is drawn for one range of distances, so it is made at the size it is shown: far grass
 * has its own, calmer drawing instead of a shrunken copy of the near one. A screen line always
 * uses a level whose pixels are at least one screen pixel big, so no ground pixel can fall
 * between two screen pixels and flicker.
 */
import type { GroundView } from './groundView';

export interface GroundLevel {
  /** Ground pixels per unit across and per unit ahead. */
  readonly perU: number;
  readonly perW: number;
  readonly width: number;
  readonly height: number;
  /**
   * Colour numbers, near row first. What they look like is the business of the floor's colour
   * table, so a new colour table is all it takes to swap the end zones.
   */
  readonly texels: Uint8Array;
  /**
   * Draws a row before it is first shown, and tells whether it had to. Without it every row is there
   * from the start.
   */
  readonly need?: (row: number) => boolean;
}

export interface GroundPicture {
  /** Ground point of the near left corner. */
  readonly u0: number;
  readonly w0: number;
  /** Finest level first. */
  readonly levels: readonly GroundLevel[];
}

/** An empty level for a ground of `size` units. */
export function groundLevel(
  size: { across: number; along: number },
  perU: number,
  perW: number,
): GroundLevel {
  const width = Math.ceil(size.across * perU);
  const height = Math.ceil(size.along * perW);
  return { perU, perW, width, height, texels: new Uint8Array(width * height) };
}

/** The ground pixel of a level that holds a ground point. */
export function texelAt(
  ground: GroundPicture,
  level: number,
  u: number,
  w: number,
): { column: number; row: number } {
  const { perU, perW } = ground.levels[level]!;
  return { column: Math.floor((u - ground.u0) * perU), row: Math.floor((w - ground.w0) * perW) };
}

/**
 * The levels a view needs, finest first. Each is made for one line, and serves the lines below it
 * until its pixels would be `most` times as big as those of the picture. `reach` is how far away
 * the furthest ground lies that can ever be seen.
 */
export function levelsOf(
  view: GroundView,
  reach: number,
  most = 1.15,
): { readonly perU: number; readonly perW: number }[] {
  const levels: { perU: number; perW: number }[] = [];
  for (let y = Math.max(view.top, Math.floor(view.rowOf(reach))); y < view.height; y++) {
    const [perU, perW] = [view.scale[y]!, view.depthScaleAt(y)];
    const last = levels[0];
    if (last && perU <= last.perU * most && perW <= last.perW * most) continue;
    levels.unshift({ perU, perW });
  }
  return levels;
}
