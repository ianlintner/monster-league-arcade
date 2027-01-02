/** Bodies in a pile: everybody can be seen, and nobody is where the rules do not have him. */
import { describe, expect, it } from 'vitest';
import { Elbowroom } from './elbowroom';
import type { Spot } from './players';

const FRAME = 1 / 60;
const spot = (id: string, u: number, w: number): Spot => ({
  id,
  team: id.startsWith('home') ? 'home' : 'away',
  side: id.startsWith('home') ? 'OFFENSE' : 'DEFENSE',
  u,
  w,
  facing: 0,
});
/** A runner with five on his back, and two more on top. */
const PILE = [
  spot('home-RB1', 0, 50),
  spot('home-OL1', 0.2, 49.4),
  spot('away-DL1', 0, 50.3),
  spot('away-DL2', -0.1, 49.8),
  spot('away-LB1', 0.3, 48.9),
  spot('away-LB2', 0, 49.2),
  spot('away-DB1', -0.4, 50.1),
];

function settle(spots: readonly Spot[], star: string | null, seconds = 1) {
  const room = new Elbowroom();
  const frames: Spot[][] = [];
  for (let t = 0; t < seconds; t += FRAME) frames.push(room.make(spots, star, FRAME));
  return { room, frames, last: frames.at(-1)! };
}
const at = (spots: readonly Spot[], id: string): Spot => spots.find((one) => one.id === id)!;

describe('a pile', () => {
  it('leaves whoever has the ball exactly where the rules have him', () => {
    const { frames } = settle(PILE, 'home-RB1');
    for (const spots of frames) expect(at(spots, 'home-RB1')).toMatchObject({ u: 0, w: 50 });
  });

  it('opens up before him, so that nobody who is nearer to us hides him', () => {
    const { last } = settle(PILE, 'home-RB1');
    for (const { id, u, w } of last) {
      if (id !== 'home-RB1' && w < 50) expect(Math.abs(u), id).toBeGreaterThan(1.7);
    }
  });

  it('shows every other body, too', () => {
    const { last } = settle(PILE, 'home-RB1');
    last.forEach((a, i) => {
      for (const b of last.slice(i + 1)) {
        const apart = Math.hypot((a.u - b.u) / 1.3, (a.w - b.w) / 1.6);
        expect(apart, `${a.id} ${b.id}`).toBeGreaterThan(0.85);
      }
    });
  });

  it('takes nobody far from where he is', () => {
    const { last } = settle(PILE, 'home-RB1', 3);
    for (const { id, u, w } of last) {
      const { u: u0, w: w0 } = at(PILE, id);
      expect(Math.hypot(u - u0, w - w0), id).toBeLessThan(4.5);
    }
  });

  it('comes apart step by step, and then stands still', () => {
    const { frames } = settle(PILE, 'home-RB1', 2.5);
    const step = (a: Spot[], b: Spot[]): number =>
      Math.max(...a.map((one, i) => Math.hypot(one.u - b[i]!.u, one.w - b[i]!.w)));
    frames.slice(1).forEach((spots, i) => {
      expect(step(spots, frames[i]!)).toBeLessThan(0.2);
      if (i > 100) expect(step(spots, frames[i]!)).toBeLessThan(0.01);
    });
  });

  it('holds perfectly still while the match does', () => {
    const { room, last } = settle(PILE, 'home-RB1', 0.2);
    expect(room.make(PILE, 'home-RB1', 0)).toEqual(
      last.map((one) => ({ ...one, pushed: { u: 0, w: 0 } })),
    );
  });
});

describe('two who block each other', () => {
  it('stand face to face, and both can be seen', () => {
    const pair = [spot('home-OL1', 0, 40), spot('away-DL1', 0, 40.2), spot('home-QB', 0, 33)];
    const { last } = settle(pair, 'home-QB');
    const [blocker, rusher] = [at(last, 'home-OL1'), at(last, 'away-DL1')];
    expect(rusher.w - blocker.w).toBeGreaterThan(0.9);
    expect(Math.abs(rusher.u - blocker.u)).toBeGreaterThan(0.6);
    expect(Math.abs(rusher.u - blocker.u)).toBeLessThan(2);
  });
});

describe('whoever has room', () => {
  it('stays where he is, and goes back when the others have gone', () => {
    const far = PILE.map((one, i) => ({ ...one, u: (i - 3) * 5 }));
    expect(settle(far, 'home-RB1', 0.1).last.map(({ u, w }) => [u, w])).toEqual(
      far.map(({ u, w }) => [u, w]),
    );
    const { room } = settle(PILE, 'home-RB1');
    let spots: Spot[] = [];
    for (let t = 0; t < 2; t += FRAME) spots = room.make(far, 'home-RB1', FRAME);
    spots.forEach(({ u }, i) => expect(u).toBeCloseTo(far[i]!.u, 1));
  });
});
