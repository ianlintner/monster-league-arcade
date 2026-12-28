/** The numbers on the result screen are the ones the rules engine reported, nothing else. */
import { describe, expect, it } from 'vitest';
import { DEFENSE_PLAYS, GameSession, type PlayResult } from '@monster-league/football/sim';
import { LabStats } from './labStats';

/** A match at first and ten on the 50, home with the ball, a play called. */
function down(offense = 'INSIDE_GORE_RUN'): GameSession {
  const s = new GameSession({ seed: 7 });
  s.coinToss('home');
  s.kickoff({ touchback: true });
  s.los = 50;
  s.selectPlays(offense, Object.keys(DEFENSE_PLAYS)[0]!);
  return s;
}
const PASS = 'QUICK_SLANTS';

function rows(...plays: PlayResult[]): Record<string, [number, number]> {
  const stats = new LabStats();
  for (const p of plays) stats.count(p);
  return Object.fromEntries(stats.rows().map((r) => [r.label, [r.home, r.away]]));
}

describe('statistics', () => {
  it('takes the loss of a sack off passing and total yards', () => {
    const pass = down(PASS).snap({ force: { sacked: false, complete: true, yards: 12 } });
    const sack = down(PASS).snap({ force: { sacked: true, yards: -7 } });
    expect([pass.kind, sack.kind]).toEqual(['PASS_COMPLETE', 'SACK']);
    expect(rows(pass, sack)).toMatchObject({
      PASSING: [5, 0],
      RUSHING: [0, 0],
      'TOTAL YARDS': [5, 0],
    });
    expect(rows(sack)).toMatchObject({ PASSING: [-7, 0], 'TOTAL YARDS': [-7, 0] });
  });

  it('adds up what is shown, also when the ball stood between two yard lines', () => {
    const run = down().snap({ force: { yards: 3.4, fumble: false } });
    const pass = down(PASS).snap({ force: { sacked: false, complete: true, yards: 3.4 } });
    const got = rows(run, pass);
    expect(got).toMatchObject({ RUSHING: [3, 0], PASSING: [3, 0], 'TOTAL YARDS': [6, 0] });
  });

  it('counts a ball that was lost as a turnover, and never a kick or a fourth down', () => {
    const lost = down().snap({ force: { yards: 2, fumble: true } });
    const picked = down(PASS).snap({
      force: { sacked: false, complete: false, intercepted: true, yards: 9 },
    });
    const punt = down('PUNT').snap();
    const missed = down('FIELD_GOAL').snap({ force: { fieldGoalGood: false } });
    const last = down();
    last.down = 4;
    const stopped = last.snap({ force: { yards: 1, fumble: false } });
    expect([lost, picked, punt, missed, stopped].map((r) => r.turnover)).toEqual(
      Array(5).fill(true),
    );
    expect(rows(punt, missed, stopped).TURNOVERS).toEqual([0, 0]);
    expect(rows(lost, picked).TURNOVERS).toEqual([2, 0]);
    expect(
      rows(lost, picked, punt, missed, stopped)['FIRST DOWNS'],
      'new downs for the others',
    ).toEqual([0, 0]);
  });

  it('counts new downs won by a run and those won by a flag', () => {
    const run = down().snap({ force: { yards: 11, fumble: false } });
    const s = down();
    s.yardsToGo = 6;
    s.callNasty('home', 'BRIBE_REF');
    const flag = s.snap({ force: { yards: 2, fumble: false } });
    expect(flag.firstDown, 'the engine names only the ones a play has won').toBe(false);
    expect([flag.down, s.possession]).toEqual([1, 'home']);
    const none = down().snap({ force: { yards: 2, fumble: false } });
    // one by one: a wrong one could stand in for a right one in the sum
    expect([run, flag, none].map((r) => rows(r)['FIRST DOWNS'])).toEqual([
      [1, 0],
      [1, 0],
      [0, 0],
    ]);
    expect(rows(run, flag, none)['FIRST DOWNS']).toEqual([2, 0]);
    // points end the series; the count goes back to one, but nobody has won new downs
    const near = down();
    Object.assign(near, { los: 97, yardsToGo: 3 });
    const scored = near.snap({ force: { yards: 9, fumble: false } });
    expect([scored.touchdown, scored.firstDown]).toEqual([true, false]);
    expect(rows(scored)['FIRST DOWNS']).toEqual([0, 0]);
  });

  it('keeps the yards of the play that ended the match', () => {
    const s = down();
    s.roster.home.seedCasualties(3);
    const r = s.snap({ force: { yards: 8, fumble: false, tackleDamage: 999 } });
    expect(r.kind).toBe('FORFEIT');
    expect(rows(r)).toMatchObject({ RUSHING: [8, 0], 'TOTAL YARDS': [8, 0] });
    expect(rows(r)['FIRST DOWNS'], 'the down counter was never moved on').toEqual([0, 0]);
  });
});
