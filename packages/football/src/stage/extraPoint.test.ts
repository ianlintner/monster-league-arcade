import { describe, expect, it } from 'vitest';
import { ExtraPoint, TRY_LINE, type Try } from './extraPoint';
import type { Posts } from './kick';

const POSTS: Posts = { w: 120.9, bar: 2.4, top: 6.1, half: 3.1 };
const FRAME = 1 / 60;

function play(kind: Try, good: boolean, offense: 'home' | 'away' = 'home') {
  const extra = new ExtraPoint(offense, POSTS);
  const seconds = extra.begin(kind, good);
  const frames: { spots: ExtraPoint['spots']; ball: ExtraPoint['ball'] }[] = [];
  for (let t = 0; t < seconds + FRAME; t += FRAME) {
    frames.push({ spots: extra.spots, ball: extra.ball });
    extra.update(FRAME);
  }
  return { extra, seconds, frames };
}
const at = (extra: ExtraPoint, id: string) => extra.spots.find((spot) => spot.id === id)!;

describe('the try after a touchdown', () => {
  it.each(['home', 'away'] as const)(
    'has both teams face each other before the goal: %s',
    (team) => {
      const { spots } = new ExtraPoint(team, POSTS);
      expect(new Set(spots.map(({ id }) => id)).size).toBe(14);
      for (const spot of spots) {
        const attacks = spot.team === team;
        expect(spot.w < TRY_LINE, spot.id).toBe(attacks);
        expect(spot.facing).toBe(attacks ? 0 : 4);
        for (const other of spots) {
          if (other !== spot) {
            expect(Math.hypot(other.u - spot.u, other.w - spot.w), spot.id).toBeGreaterThan(1.6);
          }
        }
      }
    },
  );

  it('is told within a moment, whatever is chosen', () => {
    for (const kind of ['KICK', 'CONVERSION'] as const) {
      for (const good of [true, false]) {
        const { extra, seconds } = play(kind, good);
        expect(seconds).toBeGreaterThan(0.8);
        expect(seconds).toBeLessThan(1.3);
        expect(extra.told).toBe(true);
      }
    }
  });

  it('is a kick from the ground, after two steps', () => {
    const { frames, extra } = play('KICK', true);
    expect(frames[0]!.ball).toMatchObject({ how: 'upright', lift: 0 });
    const away = frames.findIndex(({ ball }) => ball.how === 'flying');
    const kicker = frames[away]!.spots.find(({ id }) => id === 'home-RB1')!;
    const tee = frames[0]!.ball;
    expect(Math.hypot(kicker.u - tee.u, kicker.w - tee.w)).toBeLessThan(1);
    expect(extra.ball.w).toBeGreaterThanOrEqual(POSTS.w - 0.5);
    expect(extra.toldOf('home-QB')).toEqual({ celebrating: true });
    expect(extra.toldOf('away-DL1')).toBeUndefined();
  });

  it('or a run that gets in, or is stopped before the line', () => {
    const good = play('CONVERSION', true).extra;
    expect(good.carrier).toBe('home-RB1');
    expect(at(good, 'home-RB1').w).toBeGreaterThan(111);
    const bad = play('CONVERSION', false).extra;
    const runner = at(bad, 'home-RB1');
    expect(runner.w).toBeLessThan(110);
    expect(bad.toldOf('home-RB1')).toEqual({ downed: true });
    expect(bad.toldOf('away-DL2')).toEqual({ celebrating: true });
    for (const id of ['away-DL2', 'away-LB1', 'away-DB2']) {
      const { u, w } = at(bad, id);
      expect(Math.hypot(u - runner.u, w - runner.w), id).toBeLessThan(2);
    }
  });

  it('moves nobody by a jump', () => {
    for (const kind of ['KICK', 'CONVERSION'] as const) {
      for (const good of [true, false]) {
        const { frames } = play(kind, good);
        frames.slice(1).forEach(({ spots }, i) => {
          spots.forEach(({ id, u, w }, n) => {
            const before = frames[i]!.spots[n]!;
            expect(Math.hypot(u - before.u, w - before.w), id).toBeLessThan(0.35);
          });
        });
      }
    }
  });
});
