/**
 * Who stops a run. When the stick points up the field, the match ends a run where its play was drawn
 * to end, whether or not a defender is there; most of them hang on a blocker until then. The spot is
 * known, so the nearest ones break free in time and get to him just when the whistle goes. Whoever cuts
 * to the side is on his own again, and so are they.
 */
import type { LivePlay } from '../field/LivePlay';
import { RUN_TAIL_YARDS } from '../field/carrierSteering';
import type { Shift } from './formation';

/** Seconds before the end of the run in which they break free. */
const AHEAD = 1.1;
/** Yards that somebody can make up in that time, the first and the second of them. */
const REACH = [12, 9] as const;
/** Where they hit him: beside him, and a little beyond. */
const HIT = { aside: 1.3, beyond: 0.5 };
/** No faster than this, in yards a second, and so fast back when he has cut away from them. */
const SPRINT = 13;
const BACK = 7;
/** Slower than this he does not run anywhere. */
const RUNS = 2;
/** Whoever is this near to him, or stands in his lane, needs no help to stop him. */
const CLOSE = 3;
const LANE = 1.6;

const NONE: Shift = { du: 0, dw: 0 };

export class Pursuit {
  /** Yards from the line to the spot where the run ends, if anybody knows. */
  private readonly end: number | null;
  private readonly shifts = new Map<string, Shift>();

  constructor(live: LivePlay | null) {
    const last = live?.input.isPassPlay ? undefined : live?.input.carrierRoute.at(-1);
    this.end = last ? last.x + RUN_TAIL_YARDS : null;
  }

  /** The match has moved on. After the whistle everybody stays where he has got to. */
  update(dt: number, { carrier, actors }: LivePlay): void {
    if (this.end === null || dt <= 0) return;
    const left = Math.max(0, this.end - carrier.x) / Math.max(RUNS, carrier.vx);
    const soon = carrier.vx > RUNS && left < AHEAD;
    const spot = { x: this.end + HIT.beyond, y: carrier.y + carrier.vy * left };
    const there = ({ x, y }: { x: number; y: number }): boolean =>
      Math.hypot(x - carrier.x, y - carrier.y) < CLOSE ||
      (x > carrier.x && x < spot.x && Math.abs(y - spot.y) < LANE);
    const near = actors
      .filter(({ side, downed }) => side === 'DEFENSE' && !downed)
      .map((actor) => ({ actor, gap: Math.hypot(actor.x - spot.x, actor.y - spot.y) }))
      .sort((a, b) => a.gap - b.gap);
    const taken = new Set<number>();
    let helpers = 0;
    near.forEach(({ actor, gap }) => {
      const reach = REACH[helpers] ?? 0;
      const goes = soon && gap < reach && !there(actor);
      if (goes) helpers++;
      let goal = NONE;
      if (goes) {
        // each from his own side
        let side = actor.y >= spot.y ? 1 : -1;
        if (taken.has(side)) side = -side;
        taken.add(side);
        goal = { du: spot.y + side * HIT.aside - actor.y, dw: spot.x - actor.x };
      }
      const now = this.shift(actor.id);
      const [du, dw] = [goal.du - now.du, goal.dw - now.dw];
      const far = Math.hypot(du, dw);
      const pace = goes ? Math.min(SPRINT, far / Math.max(dt, left)) : BACK;
      const share = far > 0 ? Math.min(1, (pace * dt) / far) : 1;
      this.shifts.set(actor.id, { du: now.du + du * share, dw: now.dw + dw * share });
    });
  }

  /** How far somebody is from where the match has him. */
  shift(id: string): Shift {
    return this.shifts.get(id) ?? NONE;
  }
}
