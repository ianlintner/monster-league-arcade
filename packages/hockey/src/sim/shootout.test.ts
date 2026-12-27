import { describe, expect, it } from 'vitest';
import { createMatch, step } from './sim';
import { SHOOTOUT_ROUNDS, type InputFrame } from './types';

const noInput: InputFrame = { move: {} };

describe('short shootout tie-breaker', () => {
  it('always sends a tied match to a winner without an extra period', () => {
    for (const seed of [1, 2, 3, 7, 11, 42, 99, 1234]) {
      const m = createMatch({
        seed,
        periodSeconds: 1,
        periods: 3,
        homeCpu: 'easy',
        awayCpu: 'easy',
      });
      let guard = 0;
      while (m.stats.periodLengths.length < 2 && guard++ < 20000) step(m, noInput);
      // Arriving at the last period level, whatever happened in the first two.
      m.stats.goals.home = 1;
      m.stats.goals.away = 1;
      guard = 0;
      while (m.phase !== 'MATCH_END' && guard++ < 20000) {
        m.stats.goals.home = 1;
        m.stats.goals.away = 1;
        step(m, noInput);
      }
      expect(m.phase).toBe('MATCH_END');
      expect(m.endReason).toBe('SHOOTOUT');
      expect(m.winner).not.toBeNull();
      expect(m.shootout).not.toBeNull();
      expect(m.shootout!.rounds.length).toBeGreaterThanOrEqual(SHOOTOUT_ROUNDS * 2 - 2);
      expect(m.stats.goals.home - m.stats.goals.away).toBe(m.shootout!.home - m.shootout!.away);
      expect(m.events.some((e) => e.kind === 'shootout')).toBe(true);
      expect(m.period).toBe(3);
    }
  });

  it('keeps a decided match out of the shootout', () => {
    const m = createMatch({
      seed: 5,
      periodSeconds: 1,
      periods: 3,
      homeCpu: 'easy',
      awayCpu: 'easy',
    });
    m.stats.goals.home = 2;
    let guard = 0;
    while (m.phase !== 'MATCH_END' && guard++ < 20000) step(m, noInput);
    expect(m.shootout).toBeNull();
    expect(m.endReason).toBe('SCORE');
    expect(m.winner).toBe('home');
  });
});
