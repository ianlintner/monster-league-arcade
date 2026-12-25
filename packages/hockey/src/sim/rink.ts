/** Board geometry and collision resolution for the pure hockey sim. */
import { RINK } from './types';
import type { Skater, Vec } from './types';

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function length(x: number, y: number): number {
  return Math.hypot(x, y);
}

/** Reflect an entity off the boards, preserving restitution. Returns true on contact. */
export function boardsBounce(pos: Vec, vel: Vec, radius: number, restitution = 0.72): boolean {
  let hit = false;
  const maxX = RINK.length / 2 - radius;
  const maxY = RINK.width / 2 - radius;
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

/** Keep skaters inside the boards (and in front of the goal line) even if a
 * caller sets a position directly. */
export function confineSkater(skater: Skater): void {
  const maxX = RINK.length / 2 - RINK.goalLine / 2;
  const maxY = RINK.width / 2 - RINK.playerRadius;
  skater.x = clamp(skater.x, -maxX, maxX);
  skater.y = clamp(skater.y, -maxY, maxY);
}

/** Which team's net is at this x (- = home defends left, + = away defends left? no:
 *  home defends -x, away defends +x). Returns null unless the puck crossed a goal line. */
export function goalScorer(x: number, y: number): 'home' | 'away' | null {
  const line = RINK.length / 2 - RINK.goalLine / 2;
  if (Math.abs(x) < line) return null;
  if (Math.abs(y) > RINK.netHalfWidth) return null;
  return x > 0 ? 'home' : 'away';
}

/** Post contact: puck within the goal line band, outside the net mouth. */
export function hitPost(x: number, y: number): boolean {
  const line = RINK.length / 2 - RINK.goalLine / 2;
  return (
    Math.abs(Math.abs(x) - line) < 1.5 &&
    Math.abs(y) >= RINK.netHalfWidth &&
    Math.abs(y) < RINK.netHalfWidth + 2
  );
}

/** Round puck corners behind the goal line into a rebound rather than letting it escape. */
export function endWallBounce(pos: Vec, vel: Vec, radius: number): boolean {
  const goalX = RINK.length / 2 - RINK.goalLine / 2;
  const wall = RINK.length / 2 - radius;
  if (Math.abs(pos.x) <= wall) return false;
  if (Math.abs(pos.y) < RINK.netHalfWidth + radius && Math.abs(pos.x) > goalX) return false;
  pos.x = Math.sign(pos.x) * wall;
  vel.x = -Math.sign(pos.x) * Math.abs(vel.x) * 0.7;
  return true;
}

/** Elastic push-apart of two skaters sharing space; keeps both inside the boards. */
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
