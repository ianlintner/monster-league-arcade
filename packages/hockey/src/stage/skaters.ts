/**
 * The skaters and goalies as they are seen: which way they face, how they skate, fall and cheer,
 * and where the blade of their stick is.
 */
import {
  Mover,
  SIZE_STEPS,
  facingOf,
  type Extra,
  type Facing,
  type MoverPace,
} from '@monster-league/shared-core/stage';
import type { TeamId } from '../sim/types';
import { drawGloves, drawGoalieHands, drawPads, drawStick, type StickLine } from './gear';

/** Feet of one full skating cycle, and how fast they glide to a face-off. */
const PACE: MoverPace = { stride: 15, standing: 2.4, pace: 26 };
/** How long a checked skater slides on the ice before getting up. */
const DOWN_SECONDS = 0.75;
const SWING_SECONDS = 0.28;
const GOALIE = 3;

/** The stick's blade, in feet ahead of and to the right of the skater. */
const BLADE = { ahead: 2.7, right: 2.1 };

export interface SkaterLook {
  readonly id: string;
  readonly team: TeamId;
  readonly role: number;
  /** Whether his team attacks up the screen. */
  readonly up: boolean;
  /** Colour of his gloves, as a picture colour. */
  readonly gloves: number;
}

export class SkaterView extends Mover {
  readonly id: string;
  readonly team: TeamId;
  readonly goalie: boolean;
  /** True for the team that attacks up the screen. */
  private readonly up: boolean;
  private down = 0;
  private swing = 0;

  /** Colour of the gloves, as a picture colour. */
  private readonly gloves: number;

  constructor(who: SkaterLook, at: { u: number; w: number }) {
    const { id, team, role, up, gloves } = who;
    super(PACE, { ...at, facing: up ? 0 : 4 }, id);
    this.gloves = gloves;
    this.id = id;
    this.team = team;
    this.goalie = role === GOALIE;
    this.up = up;
  }

  /** Checked: down on the ice for a moment. */
  knockDown(): void {
    this.down = DOWN_SECONDS;
  }

  /** Shoots or passes: the stick swings. */
  swingStick(): void {
    this.swing = SWING_SECONDS;
  }

  /** Decide how to look after moving. `puck` is what everybody watches. */
  settle(puck: { u: number; w: number }, cheering: boolean, dt: number): void {
    this.down = Math.max(0, this.down - dt);
    this.swing = Math.max(0, this.swing - dt);
    if (this.goalie) this.facing = this.guard(puck);
    else if (!this.moving && dt > 0) {
      this.facing = facingOf(puck.u - this.u, puck.w - this.w, this.facing);
    }
    if (this.down > 0) this.act('fall', dt);
    else if (cheering) this.act('cheer', dt);
    else this.act(this.moving && !this.goalie ? 'run' : 'stand', dt);
  }

  /** Goalies keep their back to their net and only turn a little toward the puck. */
  private guard(puck: { u: number }): Facing {
    const aside = puck.u - this.u;
    const turn = aside > 14 ? 1 : aside < -14 ? -1 : 0;
    return (this.up ? (turn + 8) % 8 : 4 - turn) as Facing;
  }

  /** Where the blade is on the ice: the carried puck lies there. */
  get blade(): { u: number; w: number } {
    const turn = (this.facing * Math.PI) / 4;
    const [sin, cos] = [Math.sin(turn), Math.cos(turn)];
    // The puck moves from one side of the blade to the other while skating.
    const dribble = this.moving ? Math.sin(this.strides * Math.PI * 4) * 0.7 : 0;
    const right = BLADE.right + dribble;
    return {
      u: this.u + sin * BLADE.ahead + cos * right,
      w: this.w + cos * BLADE.ahead - sin * right,
    };
  }

  /** Stick, gloves and pads, on the side of the body that the camera sees them on. */
  get gear(): { behind?: Extra; infront?: Extra } {
    if (this.move === 'fall' || this.move === 'cheer') return {};
    const away = this.facing === 0 || this.facing === 1 || this.facing === 7;
    if (this.goalie) return this.goalieGear();
    const stick: Extra = (picture, x, y, size) => {
      const line = this.stickLine(x, y, size);
      drawStick(picture, line, size);
      drawGloves(picture, line, size, this.gloves);
    };
    return away ? { behind: stick } : { infront: stick };
  }

  private goalieGear(): { behind?: Extra; infront?: Extra } {
    const stick: Extra = (picture, x, y, size) => {
      const step = SIZE_STEPS[size]!;
      // His right hand holds the stick: on the right of the picture when his back is to us.
      const side = this.up ? 1 : -1;
      const blocker = { x: x + side * Math.round(15 * step), y: y - Math.round(17 * step) };
      const catcher = { x: x - side * Math.round(16 * step), y: y - Math.round(20 * step) };
      const heel = {
        x: x + side * Math.round(6 * step),
        y: y + (this.up ? -7 : 6) - this.lift(step),
      };
      drawStick(picture, { hand: blocker, heel, goalie: true }, size);
      drawGoalieHands(picture, blocker, catcher, size, this.gloves);
    };
    if (this.up) {
      return {
        behind: (picture, x, y, size) => {
          stick(picture, x, y, size);
          drawPads(picture, x, y, size);
        },
      };
    }
    return {
      infront: (picture, x, y, size) => {
        drawPads(picture, x, y, size);
        stick(picture, x, y, size);
      },
    };
  }

  /** The shaft runs across the belly, from the left hip down to the blade on the right. */
  private stickLine(x: number, y: number, size: number): StickLine {
    const step = SIZE_STEPS[size]!;
    const { u, w } = this.blade;
    const turn = (this.facing * Math.PI) / 4;
    return {
      goalie: false,
      hand: {
        x: x - Math.round(Math.cos(turn) * 6 * step),
        y: y - Math.round((19 + Math.sin(turn) * 2) * step) - (this.lift(step) >> 1),
      },
      heel: {
        x: x + Math.round((u - this.u) * PER_FOOT.across * step),
        y: y - Math.round((w - this.w) * PER_FOOT.ahead * step) - this.lift(step),
      },
    };
  }

  /** How high the blade is off the ice, in pixels, while the stick swings. */
  private lift(step: number): number {
    return Math.round(Math.sin((this.swing / SWING_SECONDS) * Math.PI) * 22 * step);
  }
}

/** Pixels per foot at full size, where the action rests. */
const PER_FOOT = { across: 5.4, ahead: 2.4 };
