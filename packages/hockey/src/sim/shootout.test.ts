import { describe, expect, it } from 'vitest';
import { formatReport, summarize } from './runner';
import { createMatch, step } from './sim';
import { PERIODS, SHOOTOUT_ROUNDS, type InputFrame, type Stats } from './types';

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
      // The tie stays a tie on the scoreboard: the shootout only names the winner.
      expect(m.stats.goals).toEqual({ home: 1, away: 1 });
      expect(m.shootout!.home > m.shootout!.away ? 'home' : 'away').toBe(m.winner);
      expect(m.events.some((e) => e.kind === 'shootout')).toBe(true);
      expect(m.period).toBe(3);
    }
  });

  it('never touches the goals and shots of the three periods', () => {
    let played = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const m = createMatch({ seed, homeCpu: 'easy', awayCpu: 'easy' });
      let atTheHorn: Stats | undefined;
      while (m.phase !== 'MATCH_END') {
        // The last period is over and the shootout is still to come.
        if (m.phase === 'PERIOD_END' && m.period === PERIODS)
          atTheHorn ??= structuredClone(m.stats);
        step(m, noInput);
      }
      if (!m.shootout) continue;
      played += 1;
      const periods = atTheHorn!;
      expect(m.shootout.home + m.shootout.away).toBeGreaterThan(0);
      expect(m.stats.goals).toEqual(periods.goals);
      expect(m.stats.shots).toEqual(periods.shots);
      const report = summarize(m);
      expect(report.score).toEqual(periods.goals);
      expect(report.shootout).toEqual({ home: m.shootout.home, away: m.shootout.away });
      const text = formatReport(report).split('\n');
      const numbers = (label: string) =>
        text
          .find((line) => line.startsWith(label))
          ?.match(/\d+/g)
          ?.map(Number);
      expect(numbers('score')).toEqual([periods.goals.home, periods.goals.away]);
      expect(numbers('shootout')).toEqual([m.shootout.home, m.shootout.away]);
    }
    expect(played).toBeGreaterThan(0);
  }, 30_000);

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
    expect(formatReport(summarize(m))).not.toContain('shootout');
    expect(m.endReason).toBe('SCORE');
    expect(m.winner).toBe('home');
  });

  it('gives both teams the same chances and never stops while it is still open', () => {
    let sudden = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const m = createMatch({ seed, periodSeconds: 1, periods: 1 });
      let guard = 0;
      while (m.phase !== 'MATCH_END' && guard++ < 20000) {
        m.stats.goals.home = 0;
        m.stats.goals.away = 0;
        step(m, noInput);
      }
      const { rounds, home, away } = m.shootout!;
      const taken = { home: 0, away: 0 };
      const scored = { home: 0, away: 0 };
      const over = (): boolean => {
        const left = {
          home: Math.max(0, SHOOTOUT_ROUNDS - taken.home),
          away: Math.max(0, SHOOTOUT_ROUNDS - taken.away),
        };
        return scored.home > scored.away + left.away || scored.away > scored.home + left.home;
      };
      rounds.forEach((r, i) => {
        // Every shot was needed: the shootout had not been decided before it. In sudden
        // death a lead only counts once the other team has answered.
        const answered = taken.home === taken.away;
        if (i > 0 && (taken.home < SHOOTOUT_ROUNDS || answered))
          expect(over(), `seed ${seed} shot ${i + 1} was dead`).toBe(false);
        taken[r.team] += 1;
        if (r.scored) scored[r.team] += 1;
      });
      expect(scored).toEqual({ home, away });
      expect(home, `seed ${seed} ended level`).not.toBe(away);
      if (rounds.length > SHOOTOUT_ROUNDS * 2) {
        sudden += 1;
        expect(taken.home, `seed ${seed} sudden death was one-sided`).toBe(taken.away);
      } else {
        expect(over(), `seed ${seed} stopped early at ${home}-${away}`).toBe(true);
      }
    }
    expect(sudden).toBeGreaterThan(0);
  });
});
