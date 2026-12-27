/**
 * The rink as it is seen: feet across from the middle (`u`) and feet from the near boards (`w`),
 * always with the goal the player attacks at the top.
 *
 * The engine plays on a plain rectangle with its goal lines five feet from the end boards. A real
 * rink has round corners and eleven feet behind each net, so the view bends the engine's rink a
 * little: the puck follows the round boards and there is room to skate behind the nets. Only what
 * is seen bends; no rule changes.
 */
import type { GroundPoint, WallPoint } from '@monster-league/shared-core/stage';
import { GOAL_LINE_X } from '../sim/rink';
import { RINK, type TeamId, type Vec } from '../sim/types';

export const LENGTH = RINK.length;
export const HALF_WIDTH = RINK.width / 2;
/** Radius of the round corners. */
export const CORNER = 22;
/** Goal lines, from the near boards. */
export const NEAR_GOAL = 11;
export const FAR_GOAL = LENGTH - NEAR_GOAL;

/** Feet from the end boards to the engine's goal line, and to where the view is not bent. */
const ENGINE_GOAL = LENGTH / 2 - GOAL_LINE_X;
const UNBENT = 47;

/** How far from the end boards something is seen that the engine has `gap` feet from them. */
function fromBoards(gap: number): number {
  if (gap >= UNBENT) return gap;
  if (gap <= ENGINE_GOAL) return (gap * NEAR_GOAL) / ENGINE_GOAL;
  const t = (gap - ENGINE_GOAL) / (UNBENT - ENGINE_GOAL);
  return gap + (NEAR_GOAL - ENGINE_GOAL) * (1 - t * t * (3 - 2 * t));
}

/** Where a spot of the engine is seen by a player whose team is `up`. */
export function toView(x: number, y: number, up: TeamId): GroundPoint {
  const side = up === 'home' ? 1 : -1;
  const reach = LENGTH / 2 - fromBoards(LENGTH / 2 - Math.abs(x));
  const dw = reach - (LENGTH / 2 - CORNER);
  const du = Math.abs(y) - (HALF_WIDTH - CORNER);
  let [along, across] = [Math.sign(x) * reach, y];
  if (dw > 0 && du > 0) {
    // Squeeze the corner's square onto a quarter circle, along lines from its inner corner.
    const pull = Math.max(du, dw) / Math.hypot(du, dw);
    along = Math.sign(x) * (LENGTH / 2 - CORNER + dw * pull);
    across = Math.sign(y) * (HALF_WIDTH - CORNER + du * pull);
  }
  return { u: across * side || 0, w: LENGTH / 2 + along * side };
}

/** A direction on the ground as seen (right, up) as the engine's direction. */
export function toRink(right: number, up: number, team: TeamId): Vec {
  const side = team === 'home' ? 1 : -1;
  return { x: up * side || 0, y: right * side || 0 };
}

/** Whether a seen spot is inside the boards, give or take `slack` feet. */
export function insideBoards(u: number, w: number, slack = 0): boolean {
  const across = Math.abs(u);
  const along = Math.abs(w - LENGTH / 2);
  const du = across - (HALF_WIDTH - CORNER);
  const dw = along - (LENGTH / 2 - CORNER);
  if (du > 0 && dw > 0) return Math.hypot(du, dw) <= CORNER + slack;
  return across <= HALF_WIDTH + slack && along <= LENGTH / 2 + slack;
}

/** The foot of the boards, once around: from the near end up the left side, back on the right. */
export function outline(step = 1): WallPoint[] {
  const path: WallPoint[] = [];
  const add = (u: number, w: number): void => {
    const last = path.at(-1);
    const far = last ? Math.hypot(u - last.u, w - last.w) : 0;
    if (last && far < 1e-6) return;
    path.push({ u, w, along: (last?.along ?? 0) + far });
  };
  const line = (u0: number, w0: number, u1: number, w1: number): void => {
    const count = Math.ceil(Math.hypot(u1 - u0, w1 - w0) / step);
    for (let i = 0; i <= count; i++) {
      add(u0 + ((u1 - u0) * i) / count, w0 + ((w1 - w0) * i) / count);
    }
  };
  const [side, far] = [HALF_WIDTH - CORNER, LENGTH - CORNER];
  /** A quarter turn to the right around a corner's middle, starting at `from` degrees. */
  const bend = (u: number, w: number, from: number): void => {
    const count = Math.ceil((CORNER * Math.PI) / 2 / step);
    for (let i = 0; i <= count; i++) {
      const turn = ((from - (90 * i) / count) * Math.PI) / 180;
      add(u + CORNER * Math.cos(turn), w + CORNER * Math.sin(turn));
    }
  };
  line(-HALF_WIDTH, CORNER, -HALF_WIDTH, far);
  bend(-side, far, 180);
  line(-side, LENGTH, side, LENGTH);
  bend(side, far, 90);
  line(HALF_WIDTH, far, HALF_WIDTH, CORNER);
  bend(side, CORNER, 0);
  line(side, 0, -side, 0);
  bend(-side, CORNER, -90);
  return path;
}
