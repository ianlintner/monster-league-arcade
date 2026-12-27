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
  /** Snap-time line of scrimmage, used for goal-line pacing. */
  los: number;
  /** Downfield yard where a QB scramble began, or null when not scrambling. */
  scrambleStartX: number | null;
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

// A scramble is an escape hatch, not a design feature: cap it in time and gain.
const SCRAMBLE_WINDOW_SECONDS = 2.2;
const SCRAMBLE_YARD_CAP = 10;
const FIELD_LENGTH_YARDS = 100;
const GOAL_LINE_TURBO_BUFFER = 12;

/** Inside the limited scramble window (time, gain and distance to the goal). */
export function scrambleWindowOpen(s: CarrierSteering): boolean {
  return (
    s.isPassPlay &&
    s.scrambleStartX !== null &&
    s.t <= SCRAMBLE_WINDOW_SECONDS &&
    s.carrier.x - s.scrambleStartX <= SCRAMBLE_YARD_CAP &&
    s.carrier.x <= FIELD_LENGTH_YARDS - s.los - SCRAMBLE_YARD_CAP
  );
}

/**
 * Turbo parity rule: keep the idle pace while any defender is in closing
 * range and inside the red-zone corridor. A faster carrier can arrive at the
 * design's final waypoint while the pursuit is still inside its last-second
 * close (past the 8-yard `defenderNear` lane corridor), so a sprint that ends
 * there can finish behind the idle route; withhold it for the whole approach.
 */
export function canSprint(s: CarrierSteering): boolean {
  if (!steeringDownfield(s)) return true;
  return !defenderClosing(s) && s.carrier.x < FIELD_LENGTH_YARDS - s.los - GOAL_LINE_TURBO_BUFFER;
}

/** True when a defender is within sprint-closing range (or in the lane corridor). */
function defenderClosing(s: CarrierSteering): boolean {
  if (defenderNear(s)) return true;
  const c = s.carrier;
  return s.actors.some(
    (a) =>
      a.side === 'DEFENSE' &&
      !a.downed &&
      a.x - c.x >= -GOAL_LINE_TURBO_BUFFER &&
      a.x - c.x <= GOAL_LINE_TURBO_BUFFER &&
      Math.abs(a.y - c.y) <= GOAL_LINE_TURBO_BUFFER,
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
    // A pass carrier may step up out of pressure only inside a short, capped
    // scramble window. Anywhere else — and once the window closes — the play
    // follows its designed route exactly like letting go of the stick, so a
    // held steer cannot turn a sack into a free touchdown.
    return scrambleWindowOpen(s) && defenderNear(s) ? steer : forwardRouteHeading(s, false);
  }

  // Mirror the idle path whenever it already makes forward progress; only
  // replace sideways/backward/zero route headings with a downfield lane. This
  // keeps a held downfield stick from finishing behind an untouched carrier on
  // plays whose designed route is already sound.
  const idleHeading = forwardRouteHeading(s, false);
  if (defenderNear(s) || idleHeading.x >= 0.35) return idleHeading;
  const lane = forwardRouteHeading(s, true);
  const lateral = clamp(lane.y * 0.5, -1, 1);
  const norm = Math.hypot(0.85, lateral);
  return { x: 0.85 / norm, y: lateral / norm };
}
