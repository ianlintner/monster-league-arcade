/**
 * Carrier steering rules for a live football down.
 *
 * Downfield input ("run toward the end zone with the arrows") follows the
 * designed run lane rather than ploughing into the first defender, while a
 * sideways/backward stick stays a manual cut. The rules are pure functions over
 * a small snapshot of LivePlay state so the steering policy stays testable and
 * LivePlay doesn't grow past the repo's per-file size budget.
 */

import type { LiveActorState, LiveWaypoint } from './LivePlay';

export interface Heading {
  x: number;
  y: number;
}

/** Mutable steering state owned by LivePlay; waypointIndex advances in place. */
export interface CarrierSteering {
  carrier: LiveActorState;
  actors: readonly LiveActorState[];
  route: LiveWaypoint[];
  waypointIndex: number;
  steerX: number;
  steerY: number;
  isPassPlay: boolean;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

/** Heading toward the current scripted waypoint, advancing waypoint progress. */
export function routeHeadingForCarrier(s: CarrierSteering, continueDownfield = false): Heading {
  const route = s.route;
  if (route.length === 0) return { x: 1, y: 0 };
  if (s.waypointIndex >= route.length) {
    // Past the last waypoint a held stick keeps running forward; idle holds the
    // designed spot so pursuit can arrive.
    return continueDownfield ? { x: 1, y: 0 } : { x: 0, y: 0 };
  }
  const wp = route[s.waypointIndex]!;
  const dx = wp.x - s.carrier.x;
  const dy = wp.y - s.carrier.y;
  const m = Math.hypot(dx, dy);
  if (m < 0.5) {
    s.waypointIndex += 1;
    if (s.waypointIndex >= route.length) return continueDownfield ? { x: 1, y: 0 } : { x: 0, y: 0 };
    return routeHeadingForCarrier(s, continueDownfield);
  }
  return { x: dx / m, y: dy / m };
}

/** Is the stick pointed toward the offense's goal rather than a manual cut? */
export function steeringDownfield(s: CarrierSteering): boolean {
  const m = Math.hypot(s.steerX, s.steerY);
  return m > 0.1 && s.steerX / m > 0.35 && Math.abs(s.steerY / m) < s.steerX / m;
}

/** A defender near enough that sprinting could change the down's outcome. */
export function defenderNear(s: CarrierSteering): boolean {
  const c = s.carrier;
  return s.actors.some(
    (a) =>
      a.side === 'DEFENSE' &&
      !a.downed &&
      a.x - c.x >= -2 &&
      a.x - c.x <= 8 &&
      Math.abs(a.y - c.y) <= 8,
  );
}

/**
 * Heading for the carrier. A sideways/backward stick is a manual cut and always
 * wins. A stick pointed downfield on a pass is a QB scramble (ignore the
 * dropback route). On a run it follows the play lane; with a defender close,
 * heading and pace mirror idle exactly so sprinting cannot turn a safe gain
 * into an early tackle. Past the final waypoint it keeps driving forward.
 */
export function carrierHeading(s: CarrierSteering): Heading {
  if (!steeringDownfield(s)) {
    const m = Math.hypot(s.steerX, s.steerY);
    return m > 0.1 ? { x: s.steerX / m, y: s.steerY / m } : routeHeadingForCarrier(s);
  }
  const m = Math.hypot(s.steerX, s.steerY);
  const steer = { x: s.steerX / m, y: s.steerY / m };
  if (s.isPassPlay) return steer;

  const lane = routeHeadingForCarrier(s, true);
  // With a defender near, mirror the idle play's heading and pace; the sprint
  // governor in LivePlay mirrors the pace. Past the final waypoint `lane` is
  // forward even though idle holds, so the carrier never freezes mid-down.
  if (defenderNear(s) || lane.x >= 0.35) return lane;
  // A sideways, backward or stationary waypoint can't be "toward the end zone":
  // keep its lateral bias but insist on real forward progress.
  const lateral = clamp(lane.y * 0.5, -1, 1);
  const norm = Math.hypot(0.85, lateral);
  return { x: 0.85 / norm, y: lateral / norm };
}
