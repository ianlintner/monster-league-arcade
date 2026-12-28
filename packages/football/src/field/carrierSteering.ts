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
export const SCRAMBLE_WINDOW_SECONDS = 2.2;
export const SCRAMBLE_YARD_CAP = 10;
const FIELD_LENGTH_YARDS = 100;
const GOAL_LINE_TURBO_BUFFER = 12;
/**
 * How far past the designed route a held downfield stick may keep driving.
 * Past the final waypoint the play is over for the designed lane; forward
 * control must stay usable (so a held stick never parks the sim in RUNNING)
 * without letting a plain right stick become a free touchdown breakaway.
 */
export const RUN_TAIL_YARDS = 1;

export interface RouteStep {
  heading: Heading;
  /** Waypoint index to resume from next tick (skips waypoints already passed). */
  index: number;
}

/**
 * Heading a scripted route-runner (a receiver, not the carrier) takes toward its
 * next waypoint, skipping waypoints it has already reached. Pure so LivePlay
 * keeps its per-file line budget; the caller persists `index`.
 */
export function nextRouteDirection(
  x: number,
  y: number,
  route: readonly Heading[],
  index: number,
): RouteStep {
  let idx = index;
  while (idx < route.length - 1) {
    const wp = route[idx]!;
    const dx = wp.x - x;
    const dy = wp.y - y;
    const m = Math.hypot(dx, dy);
    if (m < 0.5) {
      idx += 1;
      continue;
    }
    return { heading: { x: dx / m, y: dy / m }, index: idx };
  }
  const wp = route[route.length - 1] ?? route[0];
  if (!wp) return { heading: { x: 1, y: 0 }, index: idx };
  const dx = wp.x - x;
  const dy = wp.y - y;
  const m = Math.hypot(dx, dy) || 1;
  return { heading: { x: dx / m, y: dy / m }, index: idx };
}

/**
 * Should a held downfield stick's down be brought to an end here? True once the
 * carrier has spent the short tail budget past the designed route (run) or the
 * scramble gain cap (pass). For a run play the carrier's x is pinned exactly on
 * the budget so the committed spot is the bound, not a tick of overshoot.
 * `scrambleStartX` is the carrier's x when the pass scramble began.
 */
export function heldStickSpent(
  s: CarrierSteering,
  scrambleStartX: number | null,
  carrier: { x: number },
): boolean {
  if (!s.isPassPlay && s.waypointIndex >= s.route.length) {
    const last = s.route[s.route.length - 1];
    if (last && s.carrier.x > last.x + RUN_TAIL_YARDS) {
      carrier.x = last.x + RUN_TAIL_YARDS;
      return true;
    }
  }
  if (s.isPassPlay && scrambleStartX !== null && s.steerX > 0) {
    return s.carrier.x >= scrambleStartX + SCRAMBLE_YARD_CAP + RUN_TAIL_YARDS;
  }
  return false;
}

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
 * Pace factor for a held downfield stick on a pass play: 1 inside the scramble
 * window, throttled once it closes so a QB who keeps running is slowed and
 * caught instead of the stick being zeroed (stall) or a free touchdown.
 */
export const SCRAMBLE_CLOSED_SPEED_MULT = 0.4;
export function scrambleSpeedMult(s: CarrierSteering): number {
  if (!s.isPassPlay || !steeringDownfield(s)) return 1;
  return scrambleWindowOpen(s) ? 1 : SCRAMBLE_CLOSED_SPEED_MULT;
}

/**
 * Turbo parity rule: sprinting is withheld only while a defender is in the
 * tackle corridor (`defenderNear`) or once the carrier is inside the goal-line
 * buffer. Elsewhere — open field — turbo engages normally. Keeping the gate
 * narrow means "hold turbo" actually sprints when it is safe to do so; the
 * wide 24-yard box that used to live here swallowed every down and made the
 * button a no-op.
 */
export function canSprint(s: CarrierSteering): boolean {
  if (!steeringDownfield(s)) return true;
  return !defenderNear(s) && s.carrier.x < FIELD_LENGTH_YARDS - s.los - GOAL_LINE_TURBO_BUFFER;
}

/**
 * Turn a downfield steer into a heading that always keeps positive forward
 * component (blending lateral drift toward the stick's y). The stick was already
 * checked as downfield, so x > 0; this just tempers a hard diagonal.
 */
const blendForward = (steer: Heading, route: Heading): Heading => {
  const lateral = clamp(steer.y * 0.5, -1, 1);
  const norm = Math.hypot(0.85, lateral);
  const blended = { x: 0.85 / norm, y: lateral / norm };
  // Keep the designed route's lateral aim when it is still moving forward, so
  // the scramble stays inside the play instead of drifting off it.
  return route.x >= 0.35 ? { x: blended.x, y: route.y * 0.5 + blended.y * 0.5 } : blended;
};

/**
 * Heading for the carrier. A sideways/backward stick is a manual cut and always
 * wins. The stick only ever *adds* forward control:
 *
 * - On a pass play, forward input inside the capped scramble window drives the
 *   QB out of pressure; outside the window the play follows its designed route
 *   exactly like letting go, so a held steer cannot turn a sack into a score.
 * - On a run, the designed lane is followed whenever it already makes forward
 *   progress (and the tackle corridor mirrors idle so a sprint cannot turn a
 *   safe gain into an earlier tackle). Wherever the route stalls — sideways,
 *   backward or exhausted — a held downfield stick keeps the carrier driving
 *   toward the end zone, so the down always ends in a whistle from the pursuit
 *   or the goal line instead of parking in a clear field.
 */
export function carrierHeading(s: CarrierSteering): Heading {
  if (!steeringDownfield(s)) {
    const m = Math.hypot(s.steerX, s.steerY);
    return m > 0.1 ? { x: s.steerX / m, y: s.steerY / m } : routeHeadingForCarrier(s);
  }
  const m = Math.hypot(s.steerX, s.steerY);
  const steer = { x: s.steerX / m, y: s.steerY / m };
  if (s.isPassPlay) {
    // A held forward stick always keeps positive downfield motion — never the
    // zero heading of an exhausted dropback route, which parked the QB in open
    // field. The scramble window (time, gain, distance to the goal) governs
    // *pace* instead: inside it the QB moves at normal speed, outside it the
    // carrier is throttled (`scrambleSpeedMult`) so pursuit can catch him
    // rather than the stick being zeroed or a free touchdown being handed out.
    const routeHeading = forwardRouteHeading(s, false);
    if (scrambleWindowOpen(s)) {
      return defenderNear(s) ? steer : blendForward(steer, routeHeading);
    }
    return blendForward(steer, routeHeading);
  }

  // Mirror the idle path whenever it already makes forward progress; only
  // replace sideways/backward/zero route headings with a downfield lane. This
  // keeps a held downfield stick from finishing behind an untouched carrier on
  // plays whose designed route is already sound.
  const idleHeading = forwardRouteHeading(s, false);
  if (idleHeading.x === 0 && idleHeading.y === 0) {
    // The designed route has ended or stalled. If the carrier is still short of
    // the final waypoint, converge on it first — idle is still driving toward
    // it and a faster sprint that breaks away a tick early would finish behind
    // the untouched carrier. Only once the waypoint is actually reached does a
    // held downfield stick keep driving forward (the bounded tail), so forward
    // control stays available past the route and the down ends in a whistle
    // instead of the carrier parking in open field.
    const last = s.route[s.route.length - 1];
    if (last && s.carrier.x < last.x - 0.1) {
      const dx = last.x - s.carrier.x;
      const dy = last.y - s.carrier.y;
      const d = Math.hypot(dx, dy);
      if (d > 1e-3) return { x: dx / d, y: dy / d };
    }
    return steer;
  }
  if (defenderNear(s) || idleHeading.x >= 0.35) return idleHeading;
  const lane = forwardRouteHeading(s, true);
  const lateral = clamp(lane.y * 0.5, -1, 1);
  const norm = Math.hypot(0.85, lateral);
  return { x: 0.85 / norm, y: lateral / norm };
}
