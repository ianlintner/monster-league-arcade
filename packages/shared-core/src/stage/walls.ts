/**
 * Walls that run away from the camera, drawn column by column: the fence along a football field,
 * the boards and the glass of a rink.
 *
 * A side line of the ground is straight on screen, so every picture column meets it on one line.
 * From there the wall goes up, as tall as things are at that distance.
 */
import type { GroundCamera, GroundView } from './groundView';

export interface WallColumn {
  /** Picture column, and the line where the wall meets the ground. */
  readonly x: number;
  readonly y: number;
  /** Distance along the wall in ground units, and pixels per unit there. */
  readonly w: number;
  readonly scale: number;
}

/**
 * Visit the picture columns of a wall that stands on the side line `u` from `w0` to `w1`.
 * `rise` is the wall's height in units: columns whose foot is below the picture still count.
 */
export function wallColumns(
  view: GroundView,
  camera: GroundCamera,
  u: number,
  w0: number,
  w1: number,
  rise: number,
  visit: (column: WallColumn) => void,
): void {
  const across = u - camera.u;
  if (Math.abs(across) < 1e-3) return;
  const last = view.height - 1;
  const top = Math.max(0, view.rowOf(w1 - camera.w));
  const bottom = Math.min(last + rise * view.nearScale * 1.6, view.rowOf(w0 - camera.w));
  if (bottom < top) return;
  const columnAt = (row: number): number => view.width / 2 + across * view.scaleAt(row);
  const from = Math.max(0, Math.floor(Math.min(columnAt(top), columnAt(bottom))));
  const to = Math.min(view.width - 1, Math.ceil(Math.max(columnAt(top), columnAt(bottom))));
  for (let x = from; x <= to; x++) {
    // Turn the column's scale back into its line: scale runs evenly down the picture.
    const scale = (x + 0.5 - view.width / 2) / across;
    const ratio = scale / view.nearScale;
    const y = Math.round(((ratio - view.farRatio) / (1 - view.farRatio)) * last);
    if (y < top - 1 || y > bottom + 1) continue;
    visit({ x, y, w: camera.w + view.aheadOf(y), scale });
  }
}
