/**
 * What the field does while a throw is in the air. The match stands still until the ball comes down,
 * and its rule looks only at where everybody stood when it was thrown. So the stage asks that rule at
 * once and shows how it comes to that: the receiver turns back to the ball, defenders close in, and
 * whoever gets a hand on it gets it where it passes him.
 */
import { buildFlight, resolvePass } from '../field/Ballistics';
import type { LiveActorState } from '../field/LivePlay';
import type { BallPlace } from './ball';
import type { Shift } from './formation';
import type { MatchView } from './matchView';
import { lineW } from './players';

type Flight = NonNullable<MatchView['ballFlight']>;

/** Yards a second of somebody who wants to be where the ball comes down, and of a blocker behind it. */
const CHASE = 7.4;
const TRUDGE = 1.7;
/** How near they get to that spot, in yards, one after the other. */
const RING = [1.4, 2.6, 4.6];
/** All the others only turn to it: they come nearer by a part of the way, and no nearer than this. */
const WATCH = { share: 0.3, from: 6.5 };
/** A receiver runs on and comes back, so many yards at most; the others keep some of their pace. */
const LOOP = 2.6;
const ONWARD = 0.6;
/** Yards above the grass at which a throw begins and ends, and what a jumping defender can reach. */
export const THROWN = 1.9;
const REACH = 3.3;
/** Yards that an interceptor runs back, and how fast. */
const RETURN = { far: 6, pace: 6.4 };
/** A ball that somebody has knocked down: where it falls, in yards, and how long it takes. */
const TIPPED = { aside: 2.2, on: 1.1, up: 1.5, seconds: 0.6, turns: 17 };
/** No hand gets to the ball sooner than this, in seconds. */
const SOONEST = 0.12;
/** Seconds before the ball comes down in which somebody jumps for it, and until he has landed. */
const JUMP = { before: 0.17, after: 0.22 };

/** Yards in the match: `x` downfield from the line, `y` to the right. */
interface Point {
  readonly x: number;
  readonly y: number;
}
/** Somebody is so many yards from where the match has him, so many seconds after the throw. */
interface Stop extends Point {
  readonly at: number;
}
interface Way {
  readonly stops: readonly Stop[];
  /** On top of it: away and back again, at its furthest halfway. */
  readonly loop?: Point;
}
const STILL: Way = { stops: [] };

const RUNNERS = /-(WR\/TE|RB2\/WR|RB1)$/;

/** The spot on the way of the ball that is nearest to somebody, and how much of the way lies before. */
function passing({ fromX, fromY, toX, toY }: Flight, { x, y }: Point): Point & { share: number } {
  const [dx, dy] = [toX - fromX, toY - fromY];
  const long = dx * dx + dy * dy || 1;
  const share = Math.max(0, Math.min(1, ((x - fromX) * dx + (y - fromY) * dy) / long));
  return { x: fromX + dx * share, y: fromY + dy * share, share };
}

export class Airborne {
  /** Since the ball has left the hand. */
  seconds = 0;
  private readonly flight: Flight;
  private readonly line: number;
  private readonly ways: ReadonlyMap<string, Way>;
  /** The defender who gets a hand on it, when and where. */
  private readonly hand: { id: string; at: number; spot: Point & { share: number } } | null = null;
  private readonly catches: boolean = false;
  /** Whoever the throw was meant for. */
  readonly target: string | null;

  constructor(match: MatchView & { readonly ballFlight: Flight }) {
    const flight = match.ballFlight;
    const { actors, carrier } = match.live!;
    this.flight = flight;
    this.line = lineW(match.liveLos);
    const { fromX, fromY, toX, toY, style, dur } = flight;
    const from = { x: fromX, y: fromY };
    const to = { x: toX, y: toY };
    const defenders = actors.filter(({ side }) => side === 'DEFENSE');
    const told = resolvePass(buildFlight({ from, to, style }), defenders);
    const by = defenders.find(({ id }) => id === told.defenderId);
    if (by && told.kind !== 'CLEAN_CATCH') {
      const spot = passing(flight, by);
      this.hand = { id: by.id, at: Math.max(SOONEST, spot.share * dur), spot };
      this.catches = told.kind === 'INTERCEPTION';
    }
    this.target =
      actors
        .filter(({ id }) => RUNNERS.test(id) && id !== carrier.id)
        .sort((a, b) => far(a, to) - far(b, to))[0]?.id ?? null;
    this.ways = this.plan(actors, carrier.id);
  }

  /** The match lets time pass for the ball alone, and after the whistle not even for that. */
  update(dt: number, flight: Flight | null): void {
    this.seconds = flight ? flight.t : Math.max(this.flight.dur, this.seconds + dt);
  }

  /** How far somebody is from where the match has him. */
  shift(id: string): Shift {
    const way = this.ways.get(id);
    if (!way) return { du: 0, dw: 0 };
    const { seconds } = this;
    let [x, y] = [0, 0];
    let since = 0;
    for (const stop of way.stops) {
      const share = Math.max(0, Math.min(1, (seconds - since) / (stop.at - since)));
      x += (stop.x - x) * share;
      y += (stop.y - y) * share;
      since = stop.at;
      if (seconds < stop.at) break;
    }
    const round = Math.sin(Math.PI * this.share);
    return { du: y + (way.loop?.y ?? 0) * round, dw: x + (way.loop?.x ?? 0) * round };
  }

  /** How much of its way the ball has behind it. */
  get share(): number {
    return Math.max(0, Math.min(1, this.seconds / this.flight.dur));
  }

  /** A defender has touched the ball. */
  get touched(): boolean {
    return this.hand !== null && this.seconds >= this.hand.at;
  }

  /** Whether somebody jumps for the ball right now. */
  jumps(id: string): boolean {
    const { hand, seconds } = this;
    const at = hand
      ? id === hand.id
        ? hand.at
        : Infinity
      : id === this.target
        ? this.flight.dur
        : Infinity;
    return seconds > at - JUMP.before && seconds < at + JUMP.after;
  }

  /** Whoever has the ball or waits for it: nobody may hide him. */
  get star(): string | null {
    return this.thief ?? this.target;
  }

  /** The defender who runs with the ball now. */
  get thief(): string | null {
    return this.catches && this.touched ? this.hand!.id : null;
  }

  /** Yards above the straight way at the top of the throw: one that a defender gets is a low one. */
  arc(usual: number): number {
    const share = this.hand?.spot.share ?? 0;
    const rise = 4 * share * (1 - share);
    return rise > 0 ? Math.min(usual, (REACH - THROWN) / rise) : usual;
  }

  /** The ball after it was knocked down. */
  get tipped(): BallPlace | null {
    const { hand, catches, line, seconds } = this;
    if (!hand || catches || !this.touched) return null;
    const share = Math.min(1, (seconds - hand.at) / TIPPED.seconds);
    const side = hand.spot.y > 0 ? -1 : 1;
    return {
      u: hand.spot.y + side * TIPPED.aside * share,
      w: line + hand.spot.x + TIPPED.on * share,
      lift: REACH * (1 - share) + TIPPED.up * 4 * share * (1 - share),
      how: share < 1 ? 'flying' : 'lying',
      turn: seconds * TIPPED.turns,
    };
  }

  private plan(actors: readonly LiveActorState[], passer: string): ReadonlyMap<string, Way> {
    const { hand, catches, target } = this;
    const { toX, toY, dur } = this.flight;
    const landing = { x: toX, y: toY };
    const thief = catches ? actors.find(({ id }) => id === hand!.id) : undefined;
    const back = thief && this.runBack(hand!.spot);
    /** Where the ball is in the end, and everybody wants to be. */
    const goal = back ?? landing;
    const away = (one: Point): number => Math.hypot(one.x - goal.x, one.y - goal.y);
    const ways = new Map<string, Way>();
    let ring = 0;
    for (const one of [...actors].sort((a, b) => away(a) - away(b))) {
      const { id, side, x, y } = one;
      const to = (at: number, spot: Point): Stop => ({ at, x: spot.x - x, y: spot.y - y });
      if (hand && id === hand.id) {
        const stops = [to(hand.at, hand.spot), ...(back ? [to(dur, back)] : [])];
        ways.set(id, { stops: stops.filter(({ at }, i) => i === 0 || at > hand.at) });
      } else if (one.downed || id === passer) ways.set(id, STILL);
      else if (id === target && !thief) {
        const pace = Math.hypot(one.vx, one.vy);
        // out at the pace he has, and back in time
        const loop = pace > 0.5 ? Math.min(LOOP, (pace * dur) / Math.PI) / pace : 0;
        ways.set(id, { stops: [], loop: { x: one.vx * loop, y: one.vy * loop } });
      } else if (one.engaged) ways.set(id, STILL);
      else if ((side === 'DEFENSE') !== Boolean(thief)) {
        // those without the ball close in on it
        const gap = away(one);
        const near = RING[ring++];
        const goes = near === undefined ? (gap - WATCH.from) * WATCH.share : gap - near;
        const step = Math.min(CHASE * dur, Math.max(0, goes));
        const share = gap > 0 ? step / gap : 0;
        const spot = { x: x + (goal.x - x) * share, y: y + (goal.y - y) * share };
        ways.set(id, { stops: [to(dur, spot)] });
      } else if (RUNNERS.test(id)) {
        ways.set(id, { stops: [{ at: dur, x: one.vx * ONWARD * dur, y: one.vy * ONWARD * dur }] });
      } else
        ways.set(id, {
          stops: [{ at: dur, x: (side === 'OFFENSE' ? 1 : -1) * TRUDGE * dur, y: 0 }],
        });
    }
    return ways;
  }

  /** Where an interceptor gets to until the whistle: back up the field, and to the outside. */
  private runBack({ x, y }: Point): Point {
    const far = Math.min(RETURN.far, RETURN.pace * Math.max(0, this.flight.dur - this.hand!.at));
    const side = y > 0 ? 1 : -1;
    return { x: x - far * 0.86, y: Math.max(-24, Math.min(24, y + side * far * 0.5)) };
  }
}

const far = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);
