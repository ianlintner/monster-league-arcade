/**
 * Pure camera math for the hockey rink. The world is RINK.length x RINK.width
 * feet; the scene renders at a fixed logical size and scales to the viewport
 * with Phaser.Scale.FIT. The camera target keeps the puck and the goal it is
 * approaching in the same frame, with a bias toward the puck so a fast break
 * never pushes the carrier off screen.
 */
import { RINK } from '../sim/types';
import { GOAL_LINE_X } from '../sim/rink';
import type { Vec } from '../sim/types';

export interface CameraFrame {
  /** World-space centre of the view. */
  x: number;
  y: number;
  /** World units visible across the logical canvas width. */
  viewWidth: number;
}

/** Logical drawing size (16:9); the canvas is fit into the host element. */
export const VIEW = { width: 960, height: 540 } as const;

/** Margin outside the boards, in feet, kept around the rink at full-rink zoom. */
export const RINK_MARGIN = 8;

/** Full-rink view: everything, boards included, fits horizontally. */
export const FULL_VIEW_WIDTH = RINK.length + RINK_MARGIN * 2;

export function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

/**
 * Nearest goal mouth to the puck, on the sim's goal line. `home` attacks +x
 * (right net at +GOAL_LINE_X) and `away` attacks -x, matching `defendSign`
 * and the scoring/post geometry in sim/rink.ts.
 */
export function nearestGoalX(puck: Vec): number {
  return puck.x >= 0 ? GOAL_LINE_X : -GOAL_LINE_X;
}

/**
 * Choose a camera frame that holds the puck and the nearest goal with at least
 * `goalPadding` feet of ice between the goal and the frame edge. Zooming in
 * past full-rink is used only when the puck is far from centre; the clamp
 * guarantees the boards are never lost entirely on a phone.
 */
export function cameraForPuck(puck: Vec): CameraFrame {
  // Keep the full 200 ft rink (plus boards and crowd) in frame on every device:
  // readability beats zoom here, and the puck is still ~7 logical px across.
  const viewWidth = FULL_VIEW_WIDTH;
  // No horizontal follow: the whole rink always fits, so both nets stay readable.
  const cx = 0;
  const cy = clamp(puck.y * 0.25, -RINK.width * 0.1, RINK.width * 0.1);
  return { x: cx, y: cy, viewWidth };
}

/** Convert a world point to logical canvas pixels for the given frame. */
export function worldToScreen(p: Vec, frame: CameraFrame): Vec {
  const scale = VIEW.width / frame.viewWidth;
  return {
    x: (p.x - frame.x) * scale + VIEW.width / 2,
    y: (p.y - frame.y) * scale + VIEW.height / 2,
  };
}

/** Puck radius in logical canvas pixels at a given frame. */
export function puckScreenRadius(frame: CameraFrame): number {
  return (RINK.puckRadius * VIEW.width) / frame.viewWidth;
}

/** Smoothly ease the current frame toward the target (dt in seconds). */
export function easeCamera(current: CameraFrame, target: CameraFrame, dt: number): CameraFrame {
  const k = 1 - Math.exp(-dt * 6);
  return {
    x: current.x + (target.x - current.x) * k,
    y: current.y + (target.y - current.y) * k,
    viewWidth: current.viewWidth + (target.viewWidth - current.viewWidth) * k,
  };
}
