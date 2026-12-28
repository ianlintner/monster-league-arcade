/**
 * Room for every body in a pile. The rules count players as points and let them share one spot; on the
 * screen one of them would hide the others. So everybody steps aside until he can be seen, and most of
 * all whoever stands between us and the ball. This is only how it looks: the one with the ball is always
 * exactly where the rules have him, and so is everybody who has room.
 */
import type { Spot } from './players';

/** Yards between two bodies, side by side and one behind the other. */
interface Room {
  readonly wide: number;
  readonly deep: number;
}
const BODY: Room = { wide: 1.8, deep: 2.2 };
/** Blocker and rusher: they fight, face to face, and one looks past the other's shoulder. */
const FIGHT: Room = { wide: 1.35, deep: 2.4 };
const FACE = 1.15;
/** So far beyond his blocker, in yards, a rusher has got past him. */
const THROUGH = -0.6;
/** Around the one with the ball: who is nearer to us would hide him, who is behind him would vanish. */
const BEFORE: Room = { wide: 2.15, deep: 5 };
const BEYOND: Room = { wide: 1.55, deep: 1.7 };

/** Yards a second at which they make room, and how far they go at most. */
const PACE = 7;
const MOST = 4.2;
/** How quickly they come back: hardly, while somebody is in the way. */
const RETURN = { pressed: 0.6, free: 3.4 };
/** From so many yards on, whoever is to the left of somebody is also seen to the left of him. */
const APART = 0.7;
/** How often in a frame everybody looks around. */
const ROUNDS = 8;

interface Body {
  readonly spot: Spot;
  u: number;
  w: number;
  /** 0 for whoever stands like a rock. */
  readonly gives: number;
  /** Somebody is in his way. */
  pressed: boolean;
}
interface Aside {
  readonly u: number;
  readonly w: number;
}
const NOWHERE: Aside = { u: 0, w: 0 };

const clamp = (value: number, most: number): number => Math.max(-most, Math.min(most, value));

export class Elbowroom {
  /** How far everybody has to step aside, and how far he has got. */
  private readonly goals = new Map<string, Aside & { readonly pressed: boolean }>();
  private readonly aside = new Map<string, Aside>();

  /** `star` has the ball, or waits for it. */
  make(spots: readonly Spot[], star: string | null, dt: number): Spot[] {
    const bodies = spots.map((spot): Body => {
      const goal = this.goals.get(spot.id);
      const gives = spot.id === star ? 0 : 1;
      const keep = gives * Math.exp(-dt * (goal?.pressed ? RETURN.pressed : RETURN.free));
      const { u, w } = goal ?? NOWHERE;
      return { spot, u: spot.u + u * keep, w: spot.w + w * keep, gives, pressed: false };
    });
    // whoever has the ball has the last word: he must be seen, whatever the others need
    const hero = bodies.find(({ gives }) => gives === 0);
    const crowd = bodies.filter((body) => body !== hero);
    for (let round = 0; round < ROUNDS && dt > 0; round++) {
      crowd.forEach((one, i) => {
        for (const other of crowd.slice(i + 1)) part(one, other);
      });
      if (hero) for (const one of crowd) part(one, hero);
      for (const one of crowd) {
        one.u = one.spot.u + clamp(one.u - one.spot.u, MOST);
        one.w = one.spot.w + clamp(one.w - one.spot.w, MOST);
      }
    }
    return bodies.map(({ spot, u, w, pressed }) => {
      const goal = { u: u - spot.u, w: w - spot.w, pressed };
      this.goals.set(spot.id, goal);
      const before = this.aside.get(spot.id) ?? NOWHERE;
      // whoever has the ball is where the rules have him, at once
      const share = spot.id === star ? 1 : stepTo(before, goal, PACE * dt);
      const now = {
        u: before.u + (goal.u - before.u) * share,
        w: before.w + (goal.w - before.w) * share,
      };
      this.aside.set(spot.id, now);
      const pushed = { u: now.u - before.u, w: now.w - before.w };
      return { ...spot, u: spot.u + now.u, w: spot.w + now.w, pushed };
    });
  }

  /** Everybody is somewhere else now. */
  clear(): void {
    this.goals.clear();
    this.aside.clear();
  }
}

/** The share of the way from one place to another that is so many yards long. */
function stepTo(from: Aside, to: Aside, step: number): number {
  const far = Math.hypot(to.u - from.u, to.w - from.w);
  return far <= step ? 1 : step / far;
}

/** Two bodies make room for each other. */
function part(one: Body, other: Body): void {
  const both = one.gives + other.gives;
  if (both === 0) return;
  const [du, dw] = [other.u - one.u, other.w - one.w];
  const against = one.spot.side !== other.spot.side;
  const room = roomFor(one, other, dw, against);
  const deep = dw / room.deep;
  if (Math.abs(deep) >= 1) return;
  // sideways: somebody who stands behind somebody else cannot be seen
  const way = sideOf(one, other, du);
  const missing = room.wide * Math.sqrt(1 - deep * deep) - du * way;
  if (missing <= 0) return;
  one.pressed = other.pressed = true;
  const push = (missing * way) / both;
  one.u -= push * one.gives;
  other.u += push * other.gives;
  if (!against || both < 2) return;
  // each on his own side of the line, unless one has broken through
  const beyond = other.spot.side === 'DEFENSE' ? 1 : -1;
  const back = FACE - dw * beyond;
  if (back <= 0 || dw * beyond < THROUGH) return;
  one.w -= (back * beyond) / 2;
  other.w += (back * beyond) / 2;
}

function roomFor(one: Body, other: Body, dw: number, against: boolean): Room {
  if (one.gives && other.gives) return against ? FIGHT : BODY;
  // the one that gives is nearer to us
  return (one.gives ? dw : -dw) > 0 ? BEFORE : BEYOND;
}

/** To which side `other` goes. When they stand on one spot, always the same one. */
function sideOf(one: Body, other: Body, du: number): number {
  const real = other.spot.u - one.spot.u;
  if (Math.abs(real) > APART) return Math.sign(real);
  if (Math.abs(du) > 0.02) return Math.sign(du);
  return one.spot.id < other.spot.id ? 1 : -1;
}
