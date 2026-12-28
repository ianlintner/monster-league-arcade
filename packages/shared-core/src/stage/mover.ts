/**
 * A body on the ground as it is seen: where it is, which way it faces, what it does and for how
 * long. While the engine has it, it is exactly there; when the engine has no place for it (between
 * two plays, before a face-off) it walks to its next place instead of jumping.
 */
import type { Facing, Move, Pose } from './pose';

export interface MoverPace {
  /** Ground units of one full run cycle, both feet. */
  readonly stride: number;
  /** Slower than this counts as standing, in units per second. */
  readonly standing: number;
  /** How fast it walks between plays. */
  readonly pace: number;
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

/** A number of its own for every name, from 0 up to 1. `DL1` and `DL2` are far apart. */
function shareOf(name: string): number {
  let hash = 0;
  for (const letter of name) hash = (hash * 31 + letter.charCodeAt(0)) % 9973;
  return (hash * 0.618034) % 1;
}

/** Longest head start of an idle move, in seconds. */
const HEAD_START = 2.4;
/** A lag so small, in ground units, is none: whoever is held by a hit stands perfectly still. */
const NOTHING = 0.001;
/** What is left of a push after taking it away is rounding, not a step. */
const ROUNDING = 1e-9;
const STILL = { u: 0, w: 0 };

export class Mover {
  u: number;
  w: number;
  /** Speed as seen, in units per second. */
  vu = 0;
  vw = 0;
  facing: Facing;
  move: Move = 'stand';
  /** Seconds since the move began, and strides taken so far. */
  clock = 0;
  strides = 0;
  private readonly settings: MoverPace;
  /** Seconds by which it breathes ahead of the others. */
  private readonly ahead: number;
  /** How far the seen place still is from the engine's, right after a walk. */
  private lagU = 0;
  private lagW = 0;
  private exact = false;

  /** `name` gives it a rhythm of its own. */
  constructor(settings: MoverPace, at: { u: number; w: number; facing: Facing }, name = '') {
    this.settings = settings;
    this.strides = shareOf(name);
    this.ahead = this.strides * HEAD_START;
    this.u = at.u;
    this.w = at.w;
    this.facing = at.facing;
  }

  get pose(): Pose {
    const { move, facing, strides } = this;
    // nobody breathes or jumps in step with the others
    const own = move === 'stand' || move === 'cheer' ? this.ahead : 0;
    return { move, facing, strides, clock: this.clock + own };
  }

  get speed(): number {
    return Math.hypot(this.vu, this.vw);
  }

  get moving(): boolean {
    return this.speed > this.settings.standing;
  }

  /**
   * Be where the engine is. A distance left over from a walk fades out in a quarter second. `shoved`
   * is the part of the way that somebody else has pushed it: it takes no steps for that.
   */
  follow(u: number, w: number, dt: number, shoved = STILL): void {
    if (!this.exact) {
      this.lagU = this.u - u;
      this.lagW = this.w - w;
      this.exact = true;
    }
    const keep = Math.hypot(this.lagU, this.lagW) < NOTHING ? 0 : Math.exp(-dt * 14);
    this.lagU *= keep;
    this.lagW *= keep;
    this.go(u + this.lagU, w + this.lagW, dt, shoved);
  }

  /** Walk to a place, slow down before it and stop there. */
  walkTo(u: number, w: number, dt: number): void {
    this.exact = false;
    const [du, dw] = [u - this.u, w - this.w];
    const far = Math.hypot(du, dw);
    const { pace } = this.settings;
    const step = Math.min(far, Math.min(pace, pace * 0.16 + far * 4) * dt);
    const share = far < 0.02 ? 1 : step / far;
    this.go(this.u + du * share, this.w + dw * share, dt);
  }

  /** Take on a move; its clock starts when it is a new one. */
  act(move: Move, dt: number): void {
    if (move === this.move) this.clock += dt;
    else {
      this.move = move;
      this.clock = 0;
    }
  }

  private go(u: number, w: number, dt: number, shoved = STILL): void {
    if (dt > 0) {
      let [du, dw] = [u - this.u - shoved.u, w - this.w - shoved.w];
      if (Math.hypot(du, dw) < ROUNDING) [du, dw] = [0, 0];
      this.vu = du / dt;
      this.vw = dw / dt;
      this.strides += Math.hypot(du, dw) / this.settings.stride;
    }
    this.u = u;
    this.w = w;
    if (this.moving) this.facing = facingOf(this.vu, this.vw, this.facing);
  }
}
