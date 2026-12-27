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
  /** Elapsed down time, used to bound QB scrambles. */
  t: number;
}

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

// An unsteered QB is sacked in ~1.9 s. Give the stick a short window to step up
// out of pressure, then hand the play back to its designed route so holding a
// direction cannot become a free 75-yard scramble touchdown.
const PASS_SCRAMBLE_WINDOW_SECONDS = 2.2;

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

const forwardRouteHeading = (s: CarrierSteering, continueDownfield: boolean): Heading => {
  // A dive burst can overshoot a waypoint; heading back to it would drive the
  // carrier into the line for a loss. Skip waypoints already behind us.
  while (s.waypointIndex < s.route.length && s.route[s.waypointIndex]!.x < s.carrier.x - 0.25) {
    s.waypointIndex += 1;
  }
  return routeHeadingForCarrier(s, continueDownfield);
};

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
 * into an early tackle. Once clear of the tackle corridor, and past the final
 * waypoint, a held downfield stick keeps driving forward.
 */
export function carrierHeading(s: CarrierSteering): Heading {
  if (!steeringDownfield(s)) {
    const m = Math.hypot(s.steerX, s.steerY);
    return m > 0.1 ? { x: s.steerX / m, y: s.steerY / m } : routeHeadingForCarrier(s);
  }
  const m = Math.hypot(s.steerX, s.steerY);
  const steer = { x: s.steerX / m, y: s.steerY / m };
  if (s.isPassPlay) {
    // A pass carrier may step up out of pressure, but must not sprint through a
    // vacant secondary for a free 75-yard touchdown. Scrambling is only allowed
    // while a defender is close; once the pocket has emptied the play reverts to
    // its designed route, exactly like letting go of the stick.
    return defenderNear(s) && s.t <= PASS_SCRAMBLE_WINDOW_SECONDS
      ? steer
      : forwardRouteHeading(s, false);
  }

  // With a defender near, mirror the idle play's heading and pace exactly; the
  // sprint governor in LivePlay mirrors the pace. This also avoids an off-by-one
  // at waypoint arrival: the idle route advances its waypoint index on the same
  // tick, so the two paths stay in lockstep instead of sprinting past the spot.
  if (defenderNear(s)) return forwardRouteHeading(s, false);
  const lane = forwardRouteHeading(s, true);
  // A sideways, backward or stationary waypoint can't be "toward the end zone":
  // keep its lateral bias but insist on real forward progress.
  const lateral = clamp(lane.y * 0.5, -1, 1);
  const norm = Math.hypot(0.85, lateral);
  return { x: 0.85 / norm, y: lateral / norm };
}
