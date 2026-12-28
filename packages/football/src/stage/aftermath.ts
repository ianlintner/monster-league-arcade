/**
 * What everybody does once the ball is dead. The match knows only the result. Here the one who was
 * tackled goes down together with whoever has brought him down, a scorer is cheered by his team, and
 * those he has beaten walk off.
 */
import { facingOf, type Facing, type Move } from '@monster-league/shared-core/stage';
import type { PlayResult } from '../sim/index';

/** What a play was worth, as far as the players care. */
export type Ending = 'touchdown' | 'stolen' | 'new downs' | 'gain' | 'stop' | 'goal' | 'none';

export function endingOf(r: PlayResult): Ending {
  if (r.touchdown) return 'touchdown';
  if (r.turnover && (r.fumble || r.kind === 'INTERCEPTION')) return 'stolen';
  if (r.kind === 'PUNT' || r.kind === 'FIELD_GOAL' || r.kind === 'FORFEIT') return 'none';
  if (r.turnoverOnDowns || r.kind === 'SACK' || r.safety) return 'stop';
  if (r.kind === 'PASS_INCOMPLETE' || r.kind === 'INTERCEPTION') return 'none';
  if (r.firstDown) return 'new downs';
  return r.yards > 0 ? 'gain' : 'stop';
}

interface Spot {
  readonly u: number;
  readonly w: number;
}
export interface Body extends Spot {
  readonly id: string;
  readonly side: 'OFFENSE' | 'DEFENSE';
}

/** What somebody does now. */
export interface Role {
  readonly does: Move;
  /** Seconds of that move that are over when he begins with it. */
  readonly from?: number;
  /** He goes there first, so many times as fast as he jogs. */
  readonly goes?: Spot;
  readonly haste?: number;
  readonly facing?: Facing;
}
interface Cue {
  /** Seconds after the whistle. */
  readonly at: number;
  readonly role: Role;
}

/** Toward us. */
const US: Facing = 4;
/** Where team-mates cheer around a scorer: beside and behind him, for he is the one to be seen. */
const AROUND: readonly Spot[] = [
  { u: -4.3, w: 0.6 },
  { u: 4.3, w: 0.6 },
  { u: -8.2, w: -0.4 },
  { u: 8.2, w: -0.4 },
  { u: -6.3, w: 3.8 },
  { u: 6.3, w: 3.8 },
];
/** The back line, and the furthest that anybody goes to the side. */
const LAST = { w: 118.6, u: 25 };
const RUNS_TO_HIM = 1.55;
/** So close to him somebody goes down as well, and so close he has had a hand on him. */
const BEATEN = 2.6;
const ARM = 2.5;
/** Somebody who stopped him is cheered from so far away, in yards. */
const SAW = 9;
/** The others walk off: so far, and so slowly. */
const OFF = { aside: 9, back: 6, haste: 0.42 };
/** The part of a dive that nobody has seen, in seconds. */
const LEAP = 0.2;

const apart = (a: Spot, b: Spot): number => Math.hypot(a.u - b.u, a.w - b.w);

export class Aftermath {
  /** Seconds since the whistle. */
  clock = 0;
  /** Whoever it was about. */
  readonly star: string | null;
  /** He has scored, or has stolen the ball. */
  readonly glory: boolean;
  private readonly cues = new Map<string, readonly Cue[]>();

  /** `star` has the ball now, if anybody has it. `ball` is where it is. */
  constructor(
    ending: Ending,
    bodies: readonly Body[],
    star: string | null,
    tackled: boolean,
    ball: Spot,
  ) {
    this.star = star;
    this.glory = ending === 'touchdown' || ending === 'stolen';
    const hero = bodies.find(({ id }) => id === star);
    const spot = hero ?? ball;
    const others = bodies.filter((body) => body !== hero);
    others.sort((a, b) => apart(a, spot) - apart(b, spot));
    if (ending === 'goal') this.cheer(others.concat(hero ?? []), 'OFFENSE');
    else if (hero && this.glory) this.party(hero, others);
    else {
      const foes = others.filter(({ side }) => side !== 'OFFENSE');
      if (hero && tackled) this.tackle(hero, foes, ending);
      if (ending === 'stop') this.cheer(foes.filter((one) => apart(one, spot) < SAW));
    }
  }

  update(dt: number): void {
    this.clock += dt;
  }

  /** What somebody does, or null while it does not matter. */
  roleOf(id: string): Role | null {
    const cues = this.cues.get(id) ?? [];
    return cues.filter(({ at }) => this.clock >= at).at(-1)?.role ?? null;
  }

  private party(hero: Body, others: readonly Body[]): void {
    this.cues.set(hero.id, [{ at: 0.1, role: { does: 'cheer', facing: US } }]);
    const free = [...AROUND];
    const spotOf = (place: Spot): Spot => ({
      u: Math.max(-LAST.u, Math.min(LAST.u, hero.u + place.u)),
      w: Math.min(LAST.w, hero.w + place.w),
    });
    others.forEach((one, i) => {
      const at = 0.12 + i * 0.05;
      if (one.side === hero.side) {
        free.sort((a, b) => apart(spotOf(a), one) - apart(spotOf(b), one));
        const place = free.shift();
        if (!place) return;
        const facing = place.u > 0 ? 5 : 3;
        const role: Role = { does: 'cheer', goes: spotOf(place), haste: RUNS_TO_HIM, facing };
        this.cues.set(one.id, [{ at, role }]);
      } else {
        const side = one.u < hero.u ? -1 : 1;
        const goes = { u: one.u + side * OFF.aside, w: one.w - OFF.back };
        const off: Role = { does: 'stand', goes, haste: OFF.haste };
        // who had a hand on him lies there for a moment, and then he goes as well
        const dives = apart(one, hero) < BEATEN ? [this.dives(one, hero)] : [];
        this.cues.set(one.id, [...dives, { at: dives.length ? 0.6 : at, role: off }]);
      }
    });
  }

  private tackle(hero: Body, foes: readonly Body[], ending: Ending): void {
    const up = [{ at: 0.8, role: { does: 'rise' } }] as const;
    const proud = [...up, { at: 1.3, role: { does: 'cheer', facing: US } }] as const;
    const falls: Cue = { at: 0, role: { does: 'fall' } };
    this.cues.set(hero.id, [falls, ...(ending === 'new downs' ? proud : [])]);
    const [first, second] = foes;
    if (first && apart(first, hero) < ARM)
      this.cues.set(first.id, [this.dives(first, hero), ...(ending === 'stop' ? proud : up)]);
    if (second && apart(second, hero) < ARM * 0.75)
      this.cues.set(second.id, [this.dives(second, hero), ...up]);
  }

  private dives(one: Body, hero: Body): Cue {
    const facing = facingOf(hero.u - one.u, hero.w - one.w, one.side === 'OFFENSE' ? 0 : US);
    return { at: 0, role: { does: 'dive', from: LEAP, facing } };
  }

  /** Everybody who has nothing better to do. */
  private cheer(who: readonly Body[], side?: Body['side']): void {
    who.forEach((one, i) => {
      if (this.cues.has(one.id) || (side && one.side !== side)) return;
      this.cues.set(one.id, [{ at: 0.2 + i * 0.07, role: { does: 'cheer', facing: US } }]);
    });
  }
}
