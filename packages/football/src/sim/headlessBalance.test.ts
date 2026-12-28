/**
 * Regression guard for "the computer team never scores on Normal".
 *
 * The batch is seeded: the same seeds always produce the same matches. Targets
 * are deliberately ranges, not exact scores — the balance batch is a smoke
 * test for a playable game, not a snapshot of one RNG stream.
 *
 * Observed on the fixed code (seeded 30-match sample, 150 s quarters):
 *   easy   PPG 8.17, scored 27/30, whistle 30/30
 *   normal PPG 7.93, scored 24/30, whistle 30/30
 *   nasty  PPG 8.07, scored 27/30, whistle 28/30
 * Targets sit below those numbers with headroom, but far enough above zero that
 * a return to "the computer never scores" or "carnage forfeit every game" fails.
 * Sack rate is informational (a healthy CPU usually throws before the rush
 * lands); the non-vacuity checks below guard the denominators instead.
 */
import { describe, expect, it } from 'vitest';
import { balanceBatch } from './headlessBalance';

const SEEDS = Array.from({ length: 30 }, (_, i) => 100 + i);
const batch = balanceBatch({ seeds: SEEDS, quarterSeconds: 150 });

const TARGETS = {
  easy: { minPpg: 4, minScored: 0.6, maxSackRate: 0.2, minFinalWhistle: 0.9 },
  normal: { minPpg: 4, minScored: 0.6, maxSackRate: 0.2, minFinalWhistle: 0.9 },
  nasty: { minPpg: 4, minScored: 0.6, maxSackRate: 0.2, minFinalWhistle: 0.8 },
} as const;

describe('seeded headless CPU balance batch', () => {
  for (const difficulty of ['easy', 'normal', 'nasty'] as const) {
    it(`${difficulty}: CPU scores, avoids constant sacks, reaches the whistle`, () => {
      const r = batch[difficulty];
      const target = TARGETS[difficulty];
      expect(r.games).toBe(SEEDS.length);
      expect(r.cpuPointsPerGame).toBeGreaterThanOrEqual(target.minPpg);
      expect(r.cpuScoredGames / r.games).toBeGreaterThanOrEqual(target.minScored);
      expect(r.sackRate).toBeLessThanOrEqual(target.maxSackRate);
      expect(r.finalWhistleRate).toBeGreaterThanOrEqual(target.minFinalWhistle);
      expect(r.forfeitRate).toBeLessThanOrEqual(1 - target.minFinalWhistle);
      // Guard against a vacuous pass: no down may be skipped by the inner live
      // loop, snaps must actually be committed, and the two observed endings
      // must account for every game.
      expect(r.abortedDowns).toBe(0);
      expect(r.cpuSnaps).toBeGreaterThan(100);
      expect(r.finalWhistleRate + r.forfeitRate).toBeCloseTo(1, 2);
    });
  }

  it('is deterministic for the same seeds', () => {
    const again = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    const first = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    expect(again).toEqual(first);
  });
});
