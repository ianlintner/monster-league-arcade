/**
 * The try after a touchdown. The match only throws dice for it, so both teams act it out here: they
 * line up in front of the goal while somebody chooses, and then one of them kicks or runs.
 */
import type { ActorPresentationState } from '../scenes/spriteRenderer';
import type { TeamId } from '../sim/index';
import type { FollowTarget } from '@monster-league/shared-core/stage';
import type { BallPlace } from './ball';
import { Kick, type Posts } from './kick';
import type { Spot } from './players';

/** Yards from the near back line to the line of the try, and to the goal line. */
export const TRY_LINE = 107;
const GOAL_LINE = 110;
/** Yards behind the line where somebody holds the ball for the kicker. */
const TEE = 6.4;
/**
 * Yards the camera looks short of the line. Where cards raise the picture for the choice that is
 * enough; without them the kicker would wait below its edge.
 */
const SHORT = { chosen: 3, shown: 5 };
/** Seconds of the run-up, and of the run for two points. */
const RUN_UP = 0.42;
const RUN = 1.05;

/** Where everybody stands, from the middle of the line: to the right, and downfield. */
const ATTACK: Readonly<Record<string, readonly [u: number, w: number]>> = {
  OL1: [-2.3, -0.9],
  OL2: [0, -0.9],
  OL3: [2.3, -0.9],
  'WR/TE': [-4.8, -1.2],
  'RB2/WR': [4.8, -1.2],
  QB: [1.5, -TEE],
  RB1: [-2.9, -TEE - 3.4],
};
const DEFENCE: Readonly<Record<string, readonly [u: number, w: number]>> = {
  DL1: [-2.5, 0.9],
  DL2: [0, 0.9],
  DL3: [2.5, 0.9],
  LB1: [-5, 1.2],
  LB2: [5, 1.2],
  DB1: [-2.8, 4.2],
  DB2: [2.8, 4.2],
};
/** Who closes in on a runner that does not get through, and from which side. */
const HUNTERS: Readonly<Record<string, readonly [u: number, w: number]>> = {
  DL2: [-0.9, 0.9],
  LB1: [-1.7, 0.2],
  DB2: [1.1, 1],
};
const RUNNER = 'RB1';

export type Try = 'KICK' | 'CONVERSION';

const ease = (share: number): number => share * share * (3 - 2 * share);
const between = (from: number, to: number, share: number): number => from + (to - from) * share;

export class ExtraPoint {
  readonly offense: TeamId;
  private readonly posts: Posts;
  private readonly short: number;
  private act: { readonly kind: Try; readonly good: boolean } | null = null;
  /** Seconds since somebody has chosen. */
  private clock = 0;
  private kick: Kick | null = null;

  /** `unasked`: the computer's try, which is shown without cards to choose from. */
  constructor(offense: TeamId, posts: Posts, unasked = false) {
    this.offense = offense;
    this.posts = posts;
    this.short = unasked ? SHORT.shown : SHORT.chosen;
  }

  /** It begins. Returns the seconds until everybody knows how it ends. */
  begin(kind: Try, good: boolean): number {
    this.act = { kind, good };
    this.clock = 0;
    if (kind === 'CONVERSION') return RUN;
    this.kick = Kick.atGoal({ u: 0, w: TRY_LINE - TEE }, this.posts, good);
    this.kick.clock = -RUN_UP;
    return RUN_UP + this.kick.seconds;
  }

  update(dt: number): void {
    if (!this.act) return;
    this.clock += dt;
    if (this.kick) this.kick.clock = this.clock - RUN_UP;
  }

  /** It is over, and what was still in the air has come down. */
  get told(): boolean {
    return this.act !== null && this.clock >= (this.kick ? RUN_UP + this.kick.seconds : RUN);
  }

  /** Whether they still walk to their places. */
  get waiting(): boolean {
    return this.act === null;
  }

  get spots(): Spot[] {
    const defense: TeamId = this.offense === 'home' ? 'away' : 'home';
    const team = (id: TeamId, side: Spot['side'], places: typeof ATTACK): Spot[] =>
      Object.entries(places).map(([slot, place]) => {
        const [u, w] = this.placeOf(slot, place);
        const facing = side === 'OFFENSE' ? 0 : 4;
        return { id: `${id}-${slot}`, team: id, side, u, w: TRY_LINE + w, facing };
      });
    return [...team(this.offense, 'OFFENSE', ATTACK), ...team(defense, 'DEFENSE', DEFENCE)];
  }

  private placeOf(slot: string, [u, w]: readonly [number, number]): readonly [number, number] {
    const { act, clock } = this;
    if (!act) return [u, w];
    if (act.kind === 'KICK') {
      if (slot !== RUNNER) return [u, w];
      // two steps to the ball, and a last one through it
      const share = Math.min(1, clock / (RUN_UP * 1.35));
      return [between(u, 0.2, share), between(w, -TEE + 0.5, share)];
    }
    const share = Math.min(1, clock / RUN);
    const goal = this.runnerAt(share);
    if (slot === RUNNER) return goal;
    const hunter = HUNTERS[slot];
    if (!act.good && hunter) {
      const near = ease(share);
      return [between(u, goal[0] + hunter[0], near), between(w, goal[1] + hunter[1], near)];
    }
    // the line gives way for a good run
    if (/^[OD]L/.test(slot)) return [u * (1 + share * 0.35), w + share * (act.good ? 1.7 : 0.4)];
    return [u, w];
  }

  private runnerAt(share: number): readonly [number, number] {
    const [u, w] = ATTACK[RUNNER]!;
    const end = this.act!.good ? GOAL_LINE - TRY_LINE + 2.4 : GOAL_LINE - TRY_LINE - 1.4;
    return [between(u, 1.1, ease(share)), between(w, end, share)];
  }

  /** What becomes of somebody once it is over. */
  toldOf(id: string): ActorPresentationState | undefined {
    if (!this.told) return undefined;
    const { kind, good } = this.act!;
    const mine = id.startsWith(this.offense);
    if (kind === 'CONVERSION' && !good && id === `${this.offense}-${RUNNER}`)
      return { downed: true };
    return mine === good ? { celebrating: true } : undefined;
  }

  /** Where the camera looks: at the line, then after the ball as far as the goal. */
  target({ u, w }: BallPlace): FollowTarget {
    const line = TRY_LINE - this.short;
    return { u: u * 0.4, w: this.act ? Math.max(line, Math.min(w - 3, 113)) : line, vu: 0, vw: 0 };
  }

  /** The ball has left the foot. */
  get kicked(): boolean {
    return this.kick !== null && this.kick.clock >= 0;
  }

  /** Who carries the ball, or null while it is held for the kick or in the air. */
  get carrier(): string | null {
    return this.act?.kind === 'CONVERSION' ? `${this.offense}-${RUNNER}` : null;
  }

  /** The ball when nobody carries it. */
  get ball(): BallPlace {
    if (this.kicked) return this.kick!.place;
    return { u: 0, w: TRY_LINE - TEE, lift: 0, how: 'upright' };
  }
}
