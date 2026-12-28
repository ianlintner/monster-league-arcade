/**
 * Regression guard for "the computer team never scores on Normal".
 *
 * The batch is seeded: the same seeds always produce the same matches. Targets
 * are deliberately ranges, not exact scores — the balance batch is a smoke
 * test for a playable game, not a snapshot of one RNG stream. The harness uses
 * the production pass drivers, down-force mapping and kick resolution, and the
 * non-vacuity checks below reject a batch in which a side never throws or the
 * CPU's nasties never actually take effect.
 */
import { describe, expect, it } from 'vitest';
import { balanceBatch } from './headlessBalance';

const SEEDS = Array.from({ length: 30 }, (_, i) => 100 + i);
const batch = balanceBatch({ seeds: SEEDS, quarterSeconds: 150 });

const TARGETS = {
  easy: { minPpg: 4, minScored: 0.6, maxSackRate: 0.25, minFinalWhistle: 0.9 },
  normal: { minPpg: 4, minScored: 0.6, maxSackRate: 0.25, minFinalWhistle: 0.9 },
  nasty: { minPpg: 4, minScored: 0.6, maxSackRate: 0.25, minFinalWhistle: 0.8 },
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
      // Both offenses must really throw through the production pass drivers;
      // a gate driven by a stubbed pass path would still be green here.
      expect(r.cpuThrows).toBeGreaterThan(30);
      expect(r.humanThrows).toBeGreaterThan(30);
    });
  }

  it('Hard (nasty) actually spends accepted nasties; Easy does not', () => {
    expect(batch.nasty.acceptedNasties).toBeGreaterThan(0);
    expect(batch.easy.acceptedNasties).toBe(0);
  });

  it('is deterministic for the same seeds', () => {
    const again = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    const first = balanceBatch({ seeds: SEEDS.slice(0, 4), quarterSeconds: 150 });
    expect(again).toEqual(first);
  });
});
