import { describe, expect, it } from 'vitest';
import type { PlayResult } from '../sim/index';
import { Aftermath, endingOf, type Body, type Ending } from './aftermath';

const FRAME = 1 / 60;
const body = (id: string, u: number, w: number): Body => ({
  id,
  side: id.startsWith('home') ? 'OFFENSE' : 'DEFENSE',
  u,
  w,
});
const FIELD = [
  body('home-RB1', 0, 60),
  body('home-QB', -2, 48),
  body('home-OL1', 5, 52),
  body('home-WR/TE', 14, 66),
  body('away-DL1', 1.2, 60.4),
  body('away-LB1', -1.5, 60.9),
  body('away-DB1', -6, 64),
  body('away-DB2', 15, 70),
];
const after = (ending: Ending, { star = 'home-RB1', tackled = true, bodies = FIELD } = {}) =>
  new Aftermath(ending, bodies, star, tackled, { u: 0, w: 60 });
const at = (seconds: number, one: Aftermath): Aftermath => {
  for (let t = 0; t < seconds; t += FRAME) one.update(FRAME);
  return one;
};

describe('a tackle', () => {
  it('brings down two: the runner, and whoever got him', () => {
    const play = after('gain');
    expect(play.roleOf('home-RB1')?.does).toBe('fall');
    expect(play.roleOf('away-DL1')?.does).toBe('dive');
    expect(play.roleOf('away-DB1')).toBeNull();
    expect(at(0.9, play).roleOf('away-DL1')?.does).toBe('rise');
    expect(play.roleOf('home-RB1')?.does, 'he waits for the huddle').toBe('fall');
  });

  it('is nothing to cheer about, unless it was a stop', () => {
    const cheers = (ending: Ending): string[] => {
      const play = at(1.5, after(ending));
      return FIELD.filter(({ id }) => play.roleOf(id)?.does === 'cheer').map(({ id }) => id);
    };
    expect(cheers('gain')).toEqual([]);
    expect(cheers('stop')).toEqual(['away-DL1', 'away-DB1']);
    expect(cheers('new downs')).toEqual(['home-RB1']);
  });

  it('has nobody go down who is far away, and nobody without a tackle', () => {
    const lonely = [body('home-RB1', 0, 60), body('away-DL1', 5, 60)];
    expect(after('gain', { bodies: lonely }).roleOf('away-DL1')).toBeNull();
    const out = after('gain', { tackled: false });
    for (const { id } of FIELD) expect(out.roleOf(id), id).toBeNull();
  });
});

describe('a touchdown', () => {
  it('is cheered by the whole team around the scorer, and nobody hides him', () => {
    const play = at(1, after('touchdown', { tackled: false }));
    expect(play.roleOf('home-RB1')).toMatchObject({ does: 'cheer', facing: 4 });
    const places = ['home-QB', 'home-OL1', 'home-WR/TE'].map((id) => play.roleOf(id)!);
    for (const { does, goes } of places) {
      expect(does).toBe('cheer');
      expect(Math.hypot(goes!.u, goes!.w - 60)).toBeLessThan(9);
      // room for two bodies with their arms up
      expect(Math.abs(goes!.u)).toBeGreaterThan(4);
    }
    expect(new Set(places.map(({ goes }) => `${goes!.u} ${goes!.w}`)).size).toBe(3);
  });

  it('is the end of it for those who were beaten', () => {
    const play = at(0.4, after('touchdown', { tackled: false }));
    expect(play.roleOf('away-DL1')?.does, 'he had a hand on him').toBe('dive');
    expect(at(0.4, play).roleOf('away-DL1')?.goes).toBeDefined();
    const off = play.roleOf('away-DB1')!;
    expect(off).toMatchObject({ does: 'stand' });
    // away from him, and slowly
    expect(Math.abs(off.goes!.u)).toBeGreaterThan(6);
    expect(off.haste).toBeLessThan(0.5);
  });

  it('happens on the grass, also at the back line and in a corner', () => {
    const corner = FIELD.map((one) => ({ ...one, u: one.u + 24, w: one.w + 58 }));
    const play = at(1, after('touchdown', { tackled: false, bodies: corner }));
    for (const { id, side } of corner) {
      const goes = play.roleOf(id)?.goes;
      if (side !== 'OFFENSE' || !goes) continue;
      expect(goes.w).toBeLessThan(120);
      expect(goes.u).toBeLessThan(26);
    }
  });
});

describe('a ball that was stolen', () => {
  it('is cheered by the team that has it now', () => {
    const play = at(1, after('stolen', { star: 'away-DB1', tackled: false }));
    expect(play.roleOf('away-DB1')?.does).toBe('cheer');
    expect(play.roleOf('away-LB1')?.does).toBe('cheer');
    expect(play.roleOf('home-WR/TE')?.does).toBe('stand');
  });
});

describe('what a play was worth', () => {
  const result = (change: Partial<PlayResult>): PlayResult =>
    ({ kind: 'RUN', yards: 4, turnover: false, fumble: false, ...change }) as PlayResult;
  it.each([
    [{ touchdown: true }, 'touchdown'],
    [{ kind: 'INTERCEPTION', turnover: true }, 'stolen'],
    [{ fumble: true, turnover: true }, 'stolen'],
    [{ turnoverOnDowns: true, turnover: true }, 'stop'],
    [{ kind: 'SACK', yards: -6 }, 'stop'],
    [{ yards: -1 }, 'stop'],
    [{ kind: 'PASS_INCOMPLETE', yards: 0 }, 'none'],
    [{ kind: 'PUNT', turnover: true }, 'none'],
    [{ yards: 12, firstDown: true }, 'new downs'],
    [{ yards: 4 }, 'gain'],
  ] as const)('%o: %s', (change, ending) => {
    expect(endingOf(result(change as Partial<PlayResult>))).toBe(ending);
  });
});
