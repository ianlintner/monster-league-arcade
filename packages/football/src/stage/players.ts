/**
 * The players as they are seen: where each one stands, which way it faces and what it does.
 *
 * During a play they are exactly where the match engine has them. Between plays the engine has no
 * players at all, so here they jog to the huddle and from the huddle to their places.
 */
import type { Facing, Move, Pose } from '@monster-league/shared-core/stage';
import type { LiveActorState } from '../field/LivePlay';
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import { OFFENSE_SLOTS, DEFENSE_SLOTS } from '../sim/Roster';
import type { TeamId } from '../sim/index';

/** Yards of one full run cycle, both feet. */
const STRIDE = 2.6;
/** Slower than this is standing, in yards per second. */
const STANDING = 0.7;
/** How fast players jog between plays. */
const JOG = 9.5;

export interface Spot {
  readonly id: string;
  readonly team: TeamId;
  readonly side: 'OFFENSE' | 'DEFENSE';
  readonly u: number;
  readonly w: number;
  /** Way to face when standing. */
  readonly facing: Facing;
}

/** Yards from the near back line to the engine's line of scrimmage at `los`. */
export const lineW = (los: number): number => 10 + los;

/** Where the engine has a player. Its `x` runs downfield, its `y` to the offence's right. */
export function spotOf(actor: LiveActorState, los: number): Spot {
  return {
    id: actor.id,
    team: actor.team,
    side: actor.side,
    u: actor.y,
    w: lineW(los) + actor.x,
    facing: actor.side === 'OFFENSE' ? 0 : 4,
  };
}

/** The offence in a circle behind the ball, the defence loose in front of it. */
export function huddleSpots(offense: TeamId, los: number): Spot[] {
  const defense: TeamId = offense === 'home' ? 'away' : 'home';
  const line = lineW(los);
  const circle = OFFENSE_SLOTS.map((slot, i): Spot => {
    // The quarterback stands at the open, near side and looks into the circle.
    const turn = ((slot === 'QB' ? 0 : i + 0.35) / OFFENSE_SLOTS.length) * Math.PI * 2;
    const [u, w] = [-Math.sin(turn) * 4.3, line - 8.5 - Math.cos(turn) * 3.2];
    const facing = facingOf(-u, line - 8.5 - w, 0);
    return { id: `${offense}-${slot}`, team: offense, side: 'OFFENSE', u, w, facing };
  });
  const loose = DEFENSE_SLOTS.map((slot, i): Spot => {
    const u = [-3.4, 0, 3.4, -6.5, 6.5, -10.5, 10.5][i]!;
    const w = line + [2.4, 2.8, 2.4, 5.4, 5.8, 9, 8.6][i]!;
    return { id: `${defense}-${slot}`, team: defense, side: 'DEFENSE', u, w, facing: 4 };
  });
  return [...circle, ...loose];
}

/**
 * The way a move points, in eighths of a turn clockwise from up the screen. It keeps the way it
 * had until the move clearly points elsewhere, so bodies do not twitch between two drawings.
 */
export function facingOf(du: number, dw: number, before: Facing): Facing {
  const turn = (Math.atan2(du, dw) / (Math.PI / 4) + 8) % 8;
  const away = Math.abs(((turn - before + 12) % 8) - 4);
  return away < 0.68 ? before : ((Math.round(turn) % 8) as Facing);
}

/** What the match says about a player besides its place. */
export interface Orders {
  readonly state?: LiveActorState;
  readonly told?: ActorPresentationState;
  readonly passing?: 'aim' | 'throw' | null;
}

export class Player {
  readonly id: string;
  readonly team: TeamId;
  readonly side: 'OFFENSE' | 'DEFENSE';
  u: number;
  w: number;
  /** Speed as seen, in yards per second. */
  vu = 0;
  vw = 0;
  facing: Facing;
  move: Move = 'stand';
  clock = 0;
  strides = 0;
  /** How far the seen place still is from the engine's, right after the snap. */
  private lagU = 0;
  private lagW = 0;
  private exact = false;

  constructor(spot: Spot) {
    this.id = spot.id;
    this.team = spot.team;
    this.side = spot.side;
    this.u = spot.u;
    this.w = spot.w;
    this.facing = spot.facing;
  }

  get pose(): Pose {
    return { move: this.move, facing: this.facing, clock: this.clock, strides: this.strides };
  }

  /** Go where the engine is. A leftover distance from the jog fades out in a quarter second. */
  track(spot: Spot, dt: number, orders: Orders): void {
    if (!this.exact) {
      this.lagU = this.u - spot.u;
      this.lagW = this.w - spot.w;
      this.exact = true;
    }
    const keep = Math.exp(-dt * 14);
    this.lagU *= keep;
    this.lagW *= keep;
    this.go(spot.u + this.lagU, spot.w + this.lagW, dt, orders, spot.facing);
  }

  /** Jog to a place and stop there. */
  jog(spot: Spot, dt: number, orders: Orders = {}): void {
    this.exact = false;
    const [du, dw] = [spot.u - this.u, spot.w - this.w];
    const far = Math.hypot(du, dw);
    const step = Math.min(far, Math.min(JOG, 1.5 + far * 4) * dt);
    const share = far < 0.02 ? 1 : step / far;
    this.go(this.u + du * share, this.w + dw * share, dt, orders, spot.facing);
  }

  private go(u: number, w: number, dt: number, orders: Orders, rest: Facing): void {
    if (dt > 0) {
      const covered = Math.hypot(u - this.u, w - this.w);
      this.vu = (u - this.u) / dt;
      this.vw = (w - this.w) / dt;
      this.strides += covered / STRIDE;
    }
    this.u = u;
    this.w = w;
    const speed = Math.hypot(this.vu, this.vw);
    const engaged = orders.state?.engaged === true && speed < 2;
    if (speed > STANDING && !engaged) this.facing = facingOf(this.vu, this.vw, this.facing);
    else if (dt > 0) this.facing = rest;
    // Blockers push on the spot: their feet keep working.
    if (engaged) this.strides += dt * 1.6;
    this.act(moveFor(orders, engaged || speed > STANDING), dt);
  }

  private act(move: Move, dt: number): void {
    if (move === this.move) this.clock += dt;
    else {
      this.move = move;
      this.clock = 0;
    }
  }
}

/** What to draw. How a play ended for a player outranks how it moves. */
function moveFor({ state, told, passing }: Orders, moving: boolean): Move {
  if (told?.dead) return 'die';
  if (told?.downed || state?.downed) return 'fall';
  if (told?.celebrating) return 'cheer';
  if (state?.diving) return 'dive';
  if (passing) return passing;
  return moving ? 'run' : 'stand';
}
