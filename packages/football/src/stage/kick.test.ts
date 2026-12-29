import { describe, expect, it } from 'vitest';
import type { BallPlace } from './ball';
import { Kick, type Posts } from './kick';

const POSTS: Posts = { w: 120.9, bar: 2.4, top: 6.1, half: 3.1 };

/** Every sixtieth of a second of its way. */
function film(kick: Kick): BallPlace[] {
  const seen: BallPlace[] = [];
  while (!kick.over) {
    seen.push(kick.place);
    kick.clock += 1 / 60;
  }
  return [...seen, kick.place];
}
/** The ball as it passes the posts. */
const atPosts = (seen: readonly BallPlace[]): BallPlace =>
  seen.find(({ w }) => w >= POSTS.w - 0.4)!;

describe('a kick at the goal', () => {
  it.each([98, 84, 70, 52])('goes between the posts and over the bar from %i', (w) => {
    for (const u of [-3, 0, 2]) {
      const gate = atPosts(film(Kick.atGoal({ u, w }, POSTS, true)));
      expect(Math.abs(gate.u)).toBeLessThan(POSTS.half * 0.6);
      expect(gate.lift).toBeGreaterThan(POSTS.bar + 0.4);
      expect(gate.lift).toBeLessThan(POSTS.top);
    }
  });

  it.each([98, 84, 70, 52])('is clearly wide from %i when it is no good', (w) => {
    for (const u of [-3, 0, 2]) {
      const gate = atPosts(film(Kick.atGoal({ u, w }, POSTS, false)));
      expect(Math.abs(gate.u)).toBeGreaterThan(POSTS.half + 1);
    }
  });

  it('is known as soon as it gets to the posts', () => {
    const kick = Kick.atGoal({ u: 0, w: 98 }, POSTS, true);
    expect(kick.seconds).toBeLessThan(1);
    kick.clock = kick.seconds;
    expect(kick.place.w).toBeCloseTo(POSTS.w, 0);
  });

  it.each([true, false])(
    'comes down behind the goal, on its side of the post (good: %s)',
    (good) => {
      const last = film(Kick.atGoal({ u: 0, w: 98 }, POSTS, good)).at(-1)!;
      expect(last).toMatchObject({ lift: 0, how: 'lying' });
      expect(last.w).toBeGreaterThan(POSTS.w);
      const aside = Math.abs(last.u);
      if (good) expect(aside).toBeLessThan(POSTS.half - 1);
      else expect(aside).toBeGreaterThan(POSTS.half + 1);
    },
  );
});

describe('any kick', () => {
  it('stays below the score bar, for which there are eleven yards above the grass', () => {
    const kicks = [95, 60, 35, 10].flatMap((w) => [
      Kick.atGoal({ u: 0, w }, POSTS, true),
      Kick.atGoal({ u: 0, w }, POSTS, false),
      Kick.punt({ u: 0, w }, Math.min(116, w + 45)),
    ]);
    for (const kick of kicks) {
      expect(Math.max(...film(kick).map(({ lift }) => lift))).toBeLessThan(11);
    }
  });
});

describe('a punt', () => {
  it('comes down where the other team gets the ball, after a high bow', () => {
    const kick = Kick.punt({ u: 0, w: 30 }, 74);
    kick.clock = kick.seconds;
    expect(kick.place.w).toBeCloseTo(74);
    kick.clock = 0;
    const seen = film(kick);
    expect(Math.max(...seen.map(({ lift }) => lift))).toBeGreaterThan(9);
    expect(seen.at(-1)!.w).toBeGreaterThan(74);
  });

  it('never rolls out of the field', () => {
    expect(film(Kick.punt({ u: 0, w: 70 }, 116)).at(-1)!.w).toBeLessThanOrEqual(117);
  });

  it('moves without a jump', () => {
    const seen = film(Kick.punt({ u: 2, w: 40 }, 90));
    seen.slice(1).forEach(({ u, w, lift }, i) => {
      const before = seen[i]!;
      expect(Math.hypot(u - before.u, w - before.w)).toBeLessThan(1.2);
      expect(Math.abs(lift - before.lift)).toBeLessThan(1);
    });
  });
});
