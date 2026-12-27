/**
 * Which cell of a faction sprite sheet shows a skater right now. Pure, so tests
 * can hold it against the atlas: rows have different lengths, and a cell past
 * the end of its row is blank, which makes the skater blink out of the picture.
 */
import type { Skater } from '../sim/types';

export const SHEET_COLS = 6;
const FRAMES_PER_SECOND = 8;
/** Row 0, facing the camera. Shorter than the run rows. */
const IDLE = { row: 0, frames: 4 } as const;
const RUN_FRAMES = 6;
/** Run rows by direction in 45 degree steps from east, turning clockwise on screen. */
const RUN_ROWS = [3, 2, 1, 8, 7, 6, 5, 4] as const;
/** Slower than this (feet per second) a skater stands. */
const STANDING_SPEED = 0.2;

export function skaterCell(
  skater: Pick<Skater, 'role' | 'vx' | 'vy'>,
  time: number,
  reducedMotion: boolean,
): number {
  const tick = reducedMotion ? 0 : Math.floor(time * FRAMES_PER_SECOND);
  if (skater.role === 3) return IDLE.row * SHEET_COLS;
  if (Math.hypot(skater.vx, skater.vy) <= STANDING_SPEED)
    return IDLE.row * SHEET_COLS + (tick % IDLE.frames);
  const eighth = Math.round(Math.atan2(skater.vy, skater.vx) / (Math.PI / 4));
  const row = RUN_ROWS[(eighth + 8) % 8]!;
  return row * SHEET_COLS + (tick % RUN_FRAMES);
}
