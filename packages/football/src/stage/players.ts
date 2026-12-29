/**
 * The players as they are seen: where each one stands, which way it faces and what it does.
 *
 * During a play they are exactly where the match engine has them. Between plays the engine has no
 * players at all, so here they jog to the huddle and from the huddle to their places.
 */
import {
  Mover,
  facingOf,
  type Facing,
  type Move,
  type MoverPace,
} from '@monster-league/shared-core/stage';
import type { LiveActorState } from '../field/LivePlay';
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import { OFFENSE_SLOTS, DEFENSE_SLOTS } from '../sim/Roster';
import type { TeamId } from '../sim/index';
import type { Role } from './aftermath';
import type { Shift } from './formation';

/** So near to his place, in yards, a player is ready for the snap. */
const THERE = 0.4;
/** Yards of a run cycle, and how fast players jog between plays. */
const PACE: MoverPace = { stride: 2.6, standing: 0.7, pace: 9.5 };
/** Getting up takes so many seconds of its drawing, and goes so many times as fast as it was drawn. */
const RISE = 0.8;
const RISE_HASTE = 1.7;

export interface Spot {
  readonly id: string;
  readonly team: TeamId;
  readonly side: 'OFFENSE' | 'DEFENSE';
  readonly u: number;
  readonly w: number;
  /** Way to face when standing. */
  readonly facing: Facing;
  /** So much of his last step was a shove, in yards. */
  readonly pushed?: { readonly u: number; readonly w: number };
}

const IN_PLACE: Shift = { du: 0, dw: 0 };

/** Yards from the near back line to the engine's line of scrimmage at `los`. */
export const lineW = (los: number): number => 10 + los;

/** The fences stand a little beyond the field. So far from the middle, and no further, anybody goes. */
const ROOM = { u: 28.2, w: 122 };

/** The rules let a man run on for ever. On the screen he stops in front of the fence. */
export function inFront(spot: Spot): Spot {
  const u = Math.max(-ROOM.u, Math.min(ROOM.u, spot.u));
  const w = Math.min(ROOM.w, spot.w);
  return u === spot.u && w === spot.w ? spot : { ...spot, u, w };
}

/**
 * Where the engine has a player, or a little beside it at the start of a play. Its `x` runs
 * downfield, its `y` to the offence's right.
 */
export function spotOf(actor: LiveActorState, los: number, { du, dw } = IN_PLACE): Spot {
  return {
    id: actor.id,
    team: actor.team,
    side: actor.side,
    u: actor.y + du,
    w: lineW(los) + actor.x + dw,
    facing: actor.side === 'OFFENSE' ? 0 : 4,
  };
}

/** Yards from the middle of the field to each huddle, and from its middle to those who stand in it. */
const HUDDLE = { aside: 9, across: 2.8, along: 4 };
/** Where each of seven stands in his huddle, in degrees from the near side: three look at us. */
const PLACES = [180, -138, 138, -90, 90, -29, 29];

/** Both teams put their heads together, side by side: the home team on the left, as in the score. */
export function huddleSpots(offense: TeamId, los: number): Spot[] {
  const defense: TeamId = offense === 'home' ? 'away' : 'home';
  const line = lineW(los);
  const huddle = (team: TeamId, side: Spot['side'], slots: readonly string[]): Spot[] =>
    slots.map((slot, i) => {
      const turn = (PLACES[i]! * Math.PI) / 180;
      const [du, dw] = [Math.sin(turn) * HUDDLE.across, -Math.cos(turn) * HUDDLE.along];
      const u = (team === 'home' ? -HUDDLE.aside : HUDDLE.aside) + du;
      return { id: `${team}-${slot}`, team, side, u, w: line + dw, facing: facingOf(-du, -dw, 0) };
    });
  return [
    ...huddle(offense, 'OFFENSE', OFFENSE_SLOTS),
    ...huddle(defense, 'DEFENSE', DEFENSE_SLOTS),
  ];
}

/** What the match says about a player besides its place, and what the stage makes of it. */
export interface Orders {
  readonly state?: LiveActorState;
  readonly told?: ActorPresentationState;
  readonly passing?: 'aim' | 'throw' | null;
  /** The ball is under his arm. */
  readonly carries?: boolean;
  /** This and nothing else, however he moves. */
  readonly role?: Role | null;
}

export class Player extends Mover {
  readonly id: string;
  readonly team: TeamId;
  readonly side: 'OFFENSE' | 'DEFENSE';
  /** The name of the position he plays, like `QB`. */
  readonly position: string;

  constructor(spot: Spot) {
    super(PACE, spot, spot.id);
    this.id = spot.id;
    this.team = spot.team;
    this.side = spot.side;
    this.position = spot.id.slice(spot.team.length + 1);
  }

  /** Go where the engine is. */
  track(spot: Spot, dt: number, orders: Orders): void {
    const { state, role } = orders;
    // whoever fights, flies or lies is pushed aside without a step of his own
    const held = state?.engaged || state?.diving || state?.downed || Boolean(role);
    this.follow(spot.u, spot.w, dt, held ? spot.pushed : undefined);
    this.settle(role?.facing ?? spot.facing, dt, orders);
  }

  /**
   * Jog to a place and stop there, `haste` times as fast as usual, and do what there is to do. Returns
   * whether he is there.
   */
  jog(spot: Spot, dt: number, haste = 1, orders: Orders = {}): boolean {
    if (this.rises(dt)) return false;
    this.walkTo(spot.u, spot.w, dt * haste);
    const there = Math.hypot(spot.u - this.u, spot.w - this.w) < THERE;
    this.settle(spot.facing, dt, there && !this.moving ? orders : {});
    return there;
  }

  /** Whoever lies on the grass gets up before he goes anywhere. Returns whether he is still at it. */
  private rises(dt: number): boolean {
    const { move } = this;
    if (move === 'rise' ? this.clock >= RISE : move !== 'fall' && move !== 'dive') return false;
    this.walkTo(this.u, this.w, dt);
    this.act('rise', dt * RISE_HASTE);
    return true;
  }

  /** Stay here: the match is over. */
  stay(dt: number, orders: Orders): void {
    this.walkTo(this.u, this.w, dt);
    this.settle(this.facing, dt, orders);
  }

  private settle(rest: Facing, dt: number, orders: Orders): void {
    // Blockers push on the spot: they look at each other and their feet keep working.
    const engaged = orders.state?.engaged === true && this.speed < 2;
    if (dt > 0 && (engaged || !this.moving)) this.facing = rest;
    if (engaged) this.strides += dt * 1.6;
    const [before, now] = [this.move, moveFor(orders, engaged, this.moving)];
    this.act(now, now === 'rise' ? dt * RISE_HASTE : dt);
    if (now !== before) this.clock = orders.role?.from ?? 0;
  }
}

/** What to draw. How a play ended for a player outranks how it moves. */
function moveFor(orders: Orders, engaged: boolean, moving: boolean): Move {
  const { state, told, passing, carries, role } = orders;
  if (told?.dead) return 'die';
  if (role) return role.does;
  if (told?.downed || state?.downed) return 'fall';
  if (told?.celebrating) return 'cheer';
  if (state?.diving) return 'dive';
  if (passing) return passing;
  if (engaged) return 'push';
  if (!moving) return 'stand';
  return carries ? 'carry' : 'run';
}
