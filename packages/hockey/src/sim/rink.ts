/** Board geometry and collision resolution for the pure hockey sim. */
import { RINK } from './types';
import type { Skater, Vec } from './types';

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function length(x: number, y: number): number {
  return Math.hypot(x, y);
}

const wallX = (radius: number) => RINK.length / 2 - radius;
const wallY = (radius: number) => RINK.width / 2 - radius;
/** x of a goal line / of the net mouth. */
export const GOAL_LINE_X = RINK.length / 2 - RINK.goalLine / 2;
/** Skaters can go behind the net, never into it or through the boards. */
export const SKATER_MAX_X = RINK.length / 2 - RINK.playerRadius;

/** Reflect an entity off the boards, preserving restitution. Returns true on contact. */
export function boardsBounce(pos: Vec, vel: Vec, radius: number, restitution = 0.72): boolean {
  let hit = false;
  const maxX = wallX(radius);
  const maxY = wallY(radius);
  if (pos.x > maxX) {
    pos.x = maxX;
    vel.x = -Math.abs(vel.x) * restitution;
    hit = true;
  } else if (pos.x < -maxX) {
    pos.x = -maxX;
    vel.x = Math.abs(vel.x) * restitution;
    hit = true;
  }
  if (pos.y > maxY) {
    pos.y = maxY;
    vel.y = -Math.abs(vel.y) * restitution;
    hit = true;
  } else if (pos.y < -maxY) {
    pos.y = -maxY;
    vel.y = Math.abs(vel.y) * restitution;
    hit = true;
  }
  return hit;
}

/** Keep skaters inside the boards even if a caller sets a position directly. */
export function confineSkater(skater: Skater): void {
  skater.x = clamp(skater.x, -SKATER_MAX_X, SKATER_MAX_X);
  skater.y = clamp(skater.y, -wallY(RINK.playerRadius), wallY(RINK.playerRadius));
}

/** Where a boxed skater sits out: the bench outside the boards, off the play area. */
export const BOX_X = RINK.length / 2 + 12;
export const BOX_Y = (team: 'home' | 'away') =>
  team === 'home' ? -RINK.width / 2 - 8 : RINK.width / 2 + 8;

/** True when the puck has fully crossed a goal line, front to back, inside the mouth.
 *  The mouth is the whole width between the posts: |y| <= netHalfWidth is a goal, and
 *  the post is the strip outside the mouth, so no puck is ever both. A puck that was
 *  already behind the line (behind the net or in the net) did not cross. */
export function goalScorer(prevX: number, x: number, y: number): 'home' | 'away' | null {
  const cross = GOAL_LINE_X + RINK.puckRadius;
  if (Math.abs(y) > RINK.netHalfWidth) return null;
  if (x > cross && prevX <= cross) return 'home';
  if (x < -cross && prevX >= -cross) return 'away';
  return null;
}

/** Post contact: the puck has reached the goal line outside the mouth, inside the
 *  post's face. A puck inside the mouth is never post (goalScorer wins) and a puck
 *  beyond the post's face is a clean miss that the end wall handles. */
export function hitPost(x: number, y: number, radius = RINK.puckRadius): boolean {
  const ay = Math.abs(y);
  const ax = Math.abs(x);
  return (
    ax >= GOAL_LINE_X - 1 &&
    ax <= RINK.length / 2 - radius &&
    ay > RINK.netHalfWidth &&
    ay < RINK.netHalfWidth + 2
  );
}

/** The end wall behind the net: only the goal mouth lets the puck through to a goal;
 *  anywhere else the boards (plus the net's back) stop it. */
export function endWallBounce(pos: Vec, vel: Vec, radius: number): boolean {
  const wall = wallX(radius);
  if (Math.abs(pos.x) <= wall) return false;
  if (Math.abs(pos.y) < RINK.netHalfWidth - radius && Math.abs(pos.x) > GOAL_LINE_X) return false;
  pos.x = Math.sign(pos.x) * wall;
  vel.x = -Math.sign(pos.x) * Math.abs(vel.x) * 0.7;
  return true;
}

/** Elastic push-apart of two skaters sharing space; keeps both inside the boards.
 *  Skaters already overlapping deeper than the minimum are allowed to separate
 *  (so a check does not get undone); the overlap is only resolved down to zero. */
export function separate(a: Skater, b: Skater): void {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const d = Math.hypot(dx, dy);
  const min = RINK.playerRadius * 2;
  if (d >= min || d === 0) return;
  const push = (min - d) / 2;
  const nx = dx / d;
  const ny = dy / d;
  a.x -= nx * push;
  a.y -= ny * push;
  b.x += nx * push;
  b.y += ny * push;
  confineSkater(a);
  confineSkater(b);
}

/** Distance from a point to a segment, used for pass interception and shot lanes. */
export function distanceToSegment(p: Vec, a: Vec, b: Vec): number {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const len2 = vx * vx + vy * vy;
  if (len2 === 0) return length(p.x - a.x, p.y - a.y);
  const t = clamp(((p.x - a.x) * vx + (p.y - a.y) * vy) / len2, 0, 1);
  return length(p.x - (a.x + t * vx), p.y - (a.y + t * vy));
}

export function unit(dx: number, dy: number): Vec {
  const d = Math.hypot(dx, dy);
  return d === 0 ? { x: 0, y: 0 } : { x: dx / d, y: dy / d };
}
