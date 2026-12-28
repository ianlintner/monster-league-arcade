/**
 * Regression guard for "the computer team never scores on Normal".
 *
 * The batch is seeded: the same seeds always produce the same matches. Targets
 * are deliberately ranges, not exact scores — the balance batch is a smoke
 * test for a playable game, not a snapshot of one RNG stream.
 *
 * Agreed targets (seeded 30-match sample, 150 s quarters):
 *   - CPU scores in at least half of Normal matches, >= 1.5 points/game.
 *   - CPU sack rate <= 20% of CPU offensive snaps on every difficulty.
 *   - At least 80% of matches reach the final whistle on Easy/Normal; on
 *     nasty carnage is allowed but must still leave a majority of games ending
 *     at the whistle.
 *   - Every difficulty's CPU can score (> 0.5 points/game).
 */
import { describe, expect, it } from 'vitest';
import { balanceBatch } from './headlessBalance';

const SEEDS = Array.from({ length: 30 }, (_, i) => 100 + i);
const batch = balanceBatch({ seeds: SEEDS, quarterSeconds: 150 });

const TARGETS = {
  easy: { minPpg: 0.5, minScored: 0.3, maxSackRate: 0.2, minFinalWhistle: 0.8 },
  normal: { minPpg: 1.5, minScored: 0.5, maxSackRate: 0.2, minFinalWhistle: 0.8 },
  nasty: { minPpg: 0.5, minScored: 0.3, maxSackRate: 0.2, minFinalWhistle: 0.5 },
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
    });
  }

  it('is deterministic for the same seeds', () => {
    const again = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    const first = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    expect(again).toEqual(first);
  });
});
