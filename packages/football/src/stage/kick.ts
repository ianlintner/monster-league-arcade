/**
 * A kick as it is seen. The match knows only how it ended, so the way through the air is made up
 * here: over the bar and between the posts, wide of them, or high and far down the field.
 */
import type { BallPlace } from './ball';

/** The goal as it is drawn, in yards. */
export interface Posts {
  readonly w: number;
  readonly bar: number;
  readonly top: number;
  /** Half the way from one post to the other. */
  readonly half: number;
}

interface Spot {
  readonly u: number;
  readonly w: number;
}

/** Height of the ball on a foot, in yards. */
const FOOT = 0.4;
/** A bad kick comes down so many yards behind the goal, after so many seconds. */
const BEHIND = 3.4;
const DROP = 0.55;
/** Yards by which a bad kick misses the post, and by which a good one is not quite in the middle. */
const WIDE = 1.9;
const OFF = 0.5;
/** The web in the goal catches the ball: it swings in it by so many yards, for so many seconds. */
const SWING = 0.55;
const CAUGHT = 0.7;
/** Yards above the grass at the top of a punt, and how far it rolls. */
const HIGH = 12;
const ROLL = 3;

/** One bow through the air, from one height to another. */
interface Bow {
  readonly from: Spot & { readonly lift: number };
  readonly to: Spot & { readonly lift: number };
  /** Yards by which its middle is above the straight way. */
  readonly bend: number;
  readonly seconds: number;
}

/** The same number for the same spot: which side of the post a kick goes. */
const sideOf = ({ u, w }: Spot): number => (Math.round(w * 3 + u * 5) % 2 === 0 ? 1 : -1);

export class Kick {
  /** Seconds since the ball has left the foot. */
  clock = 0;
  private readonly bows: readonly Bow[];
  /** It ends in the web between the posts. */
  private readonly caught: boolean;

  private constructor(bows: readonly Bow[], caught = false) {
    this.bows = bows;
    this.caught = caught;
  }

  /** At the goal, from wherever the kicker stands. */
  static atGoal(from: Spot, posts: Posts, good: boolean): Kick {
    const far = posts.w - from.w;
    const side = sideOf(from);
    const lift = posts.bar + (posts.top - posts.bar) * 0.45;
    // a hand's breadth before the web, so that the ball hangs in front of it
    const gate = { u: side * (good ? OFF : posts.half + WIDE), w: posts.w - 0.1, lift };
    const bend = far * 0.11;
    const flight = { from: { ...from, lift: FOOT }, to: gate, bend, seconds: 0.55 + far * 0.013 };
    if (good) return new Kick([flight], true);
    const rest = { u: gate.u * 1.2, w: posts.w + BEHIND, lift: 0 };
    return new Kick([flight, { from: gate, to: rest, bend: 1, seconds: DROP }]);
  }

  /** Down the field, to where the match says that the other team gets the ball. */
  static punt(from: Spot, w: number): Kick {
    const u = sideOf(from) * 5;
    const spot = { u, w, lift: 0 };
    const rest = { u: u * 1.2, w: w + Math.min(ROLL, Math.max(0, 117 - w)), lift: 0 };
    const seconds = 1 + Math.max(0, w - from.w) * 0.013;
    return new Kick([
      { from: { ...from, lift: FOOT }, to: spot, bend: HIGH, seconds },
      { from: spot, to: rest, bend: 1.1, seconds: 0.35 },
    ]);
  }

  /** Seconds from the foot to the moment in which everybody knows how it ended. */
  get seconds(): number {
    return this.bows[0]!.seconds;
  }

  /** The ball lies still. */
  get over(): boolean {
    const flying = this.bows.reduce((sum, bow) => sum + bow.seconds, 0);
    return this.clock >= flying + (this.caught ? CAUGHT : 0);
  }

  get place(): BallPlace {
    let t = this.clock;
    for (const { from, to, bend, seconds } of this.bows) {
      if (t < seconds) {
        const share = Math.max(0, t / seconds);
        const straight = from.lift + (to.lift - from.lift) * share;
        return {
          u: from.u + (to.u - from.u) * share,
          w: from.w + (to.w - from.w) * share,
          lift: straight + bend * 4 * share * (1 - share),
          how: 'flying',
          large: true,
        };
      }
      t -= seconds;
    }
    const { u, w, lift } = this.bows.at(-1)!.to;
    // the web gives way, and swings until it is still
    const swing = this.caught ? SWING * Math.exp(-4 * t) * Math.sin(16 * t) : 0;
    return { u, w, lift: Math.max(0, lift - swing), how: 'lying', large: true };
  }
}
