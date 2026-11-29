import { describe, expect, it } from 'vitest';
import { getFaction } from '@monster-league/shared-core';
import {
  BOWL_RUN_STORAGE_KEY,
  DEFAULT_BOWL_SEED,
  loadBowlRun,
  nextHumanMatch,
  recordHumanResult,
  serializeBowlRun,
  simulateCpuMatch,
  simulateRemaining,
  startBowlRun,
  tallySnap,
  type BowlRun,
  type MvpTally,
} from './bowlRun';

const HOME_AWAY = { home: 'reapers' as const, away: 'deadskins' as const };

function touchdownTally(): MvpTally {
  return tallySnap(
    {},
    { touchdown: true, scoringTeam: 'home', kind: 'PASS_COMPLETE', casualties: [{ team: 'away' }] },
    HOME_AWAY,
  );
}

describe('bowlRun seeding and match handoff', () => {
  it('seeds deterministically for a fixed seed and puts the human at seed 1 / home in semi-1', () => {
    const a = startBowlRun('reapers', { seed: 1993 });
    const b = startBowlRun('reapers', { seed: 1993 });
    expect(a.bowl.teams.map((t) => t.factionId)).toEqual(b.bowl.teams.map((t) => t.factionId));
    expect(a.bowl.teams.map((t) => t.seed)).toEqual([1, 2, 3, 4]);
    expect(a.bowl.teams[0]!.factionId).toBe('reapers');
    expect(new Set(a.bowl.teams.map((t) => t.factionId)).size).toBe(4);
    const variants = new Set(
      [1, 2, 3, 7, 1993, 4242].map((seed) =>
        startBowlRun('ghouls', { seed })
          .bowl.teams.map((t) => t.factionId)
          .join(','),
      ),
    );
    expect(variants.size).toBeGreaterThan(1);
  });

  it('uses the home team arena by default and a fixed arena when chosen', () => {
    const run = startBowlRun('reapers', { seed: DEFAULT_BOWL_SEED });
    expect(nextHumanMatch(run)).toEqual({
      slot: 'semi-1',
      home: 'reapers',
      away: run.bowl.teams[3]!.factionId,
      arena: getFaction('reapers').homeArena,
    });
    const fixed = startBowlRun('reapers', { seed: 7, arena: 'ectoplasm-swamp' });
    expect(nextHumanMatch(fixed)?.arena).toBe('ectoplasm-swamp');
  });

  it('produces deterministic, football-shaped CPU scores', () => {
    const run = startBowlRun('nightstalkers', { seed: 21 });
    const [home, away] = run.bowl.semifinals[1]!;
    expect(simulateCpuMatch(home, away, run.seed)).toEqual(simulateCpuMatch(home, away, run.seed));
    for (let seed = 0; seed < 20; seed++) {
      const score = simulateCpuMatch(home, away, seed);
      expect(Number.isInteger(score.homeScore) && Number.isInteger(score.awayScore)).toBe(true);
      expect(score.homeScore).toBeGreaterThanOrEqual(0);
      expect(score.homeScore).toBeLessThanOrEqual(45);
      expect(score.awayScore).toBeGreaterThanOrEqual(0);
      expect(score.awayScore).toBeLessThanOrEqual(45);
    }
  });
});

describe('bowlRun progression', () => {
  it('human win reaches the final then a complete bracket with champion and MVP', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    recordHumanResult(run, 21, 14, touchdownTally());
    expect(run.stage).toBe('final');
    expect(run.results.map((r) => r.slot)).toEqual(['semi-1', 'semi-2']);
    expect(run.bowl.champion).toBeNull();

    const final = nextHumanMatch(run);
    expect(final?.slot).toBe('championship');
    expect(final?.home).toBe('reapers');
    recordHumanResult(run, 27, 20);
    expect(run.stage).toBe('complete');
    expect(nextHumanMatch(run)).toBeNull();
    expect(run.bowl.champion?.factionId).toBe('reapers');
    expect(run.bowl.ceremonyTriggered).toBe(true);
    expect(run.bowl.mvp?.playerName).toBe('Skully McBones');
    expect(run.mvpTally['reapers:Skully McBones']?.td).toBe(1);
    expect(run.results).toHaveLength(3);
    // A completed run ignores stray results instead of restarting the ceremony.
    recordHumanResult(run, 40, 0);
    expect(run.results).toHaveLength(3);
  });

  it('human loss eliminates, then simulateRemaining completes the bracket', () => {
    const run = startBowlRun('ghouls', { seed: 11 });
    const tally = tallySnap(
      {},
      { touchdown: false, scoringTeam: null, kind: 'TACKLE', casualties: [{ team: 'home' }] },
      { home: 'ghouls', away: 'deadskins' },
    );
    recordHumanResult(run, 3, 24, tally);
    expect(run.stage).toBe('eliminated');
    expect(nextHumanMatch(run)).toBeNull();
    expect(run.bowl.champion).toBeNull();
    expect(run.results).toHaveLength(2);

    simulateRemaining(run);
    expect(run.stage).toBe('complete');
    expect(run.bowl.champion).not.toBeNull();
    expect(run.bowl.mvp).not.toBeNull();
    expect(run.bowl.ceremonyTriggered).toBe(true);
    expect(run.results.map((r) => r.slot)).toEqual(['semi-1', 'semi-2', 'championship']);
    expect(run.bowl.champion?.factionId).not.toBe('ghouls');
    // Idempotent: a second call cannot add another final or MVP ceremony.
    simulateRemaining(run);
    expect(run.results).toHaveLength(3);
  });

  it('a tied human semi advances the human (seed 1 home)', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    recordHumanResult(run, 10, 10);
    expect(run.stage).toBe('final');
    expect(run.bowl.winners['semi-1']?.factionId).toBe('reapers');
    expect(nextHumanMatch(run)?.home).toBe('reapers');
  });

  it('falls back to the champion first star when nobody was tallied', () => {
    const run = startBowlRun('deadskins', { seed: 1993 });
    recordHumanResult(run, 14, 7);
    recordHumanResult(run, 14, 7);
    const champion = run.bowl.champion!;
    expect(run.bowl.mvp).toEqual({
      playerName: getFaction(champion.factionId as 'reapers').stars[0]!.name,
      factionId: champion.factionId,
      stat: 0,
    });
  });
});

describe('tallySnap', () => {
  it('credits a scoring star by play type and a defending star per casualty, purely', () => {
    const initial: MvpTally = {};
    const passing = tallySnap(
      initial,
      {
        touchdown: true,
        scoringTeam: 'home',
        kind: 'PASS_COMPLETE',
        casualties: [{ team: 'away' }],
      },
      HOME_AWAY,
    );
    expect(initial).toEqual({});
    expect(passing['reapers:Skully McBones']).toEqual({
      name: 'Skully McBones',
      faction: 'reapers',
      td: 1,
      cas: 0,
    });
    expect(passing['reapers:Femur Fitzgerald']?.cas).toBe(1);
    const rushing = tallySnap(
      {},
      { touchdown: true, scoringTeam: 'away', kind: 'RUN', casualties: [] },
      HOME_AWAY,
    );
    expect(rushing['deadskins:Brain Bobbitt']?.td).toBe(1);
  });

  it('accumulates across snaps into the run tally', () => {
    let tally: MvpTally = {};
    const snap = { touchdown: true, scoringTeam: 'home' as const, kind: 'RUN', casualties: [] };
    tally = tallySnap(tally, snap, HOME_AWAY);
    tally = tallySnap(tally, snap, HOME_AWAY);
    expect(tally['reapers:Rib Rodriguez']?.td).toBe(2);
  });
});

describe('save round-trip and validation', () => {
  it('round-trips a mid-run save and rejects v:2, garbage and truncated records', () => {
    const run: BowlRun = startBowlRun('reapers', { seed: 1993 });
    recordHumanResult(run, 21, 14, touchdownTally());
    expect(BOWL_RUN_STORAGE_KEY).toBe('monster-league:bowl:v1');
    expect(loadBowlRun(serializeBowlRun(run))).toEqual(run);

    expect(loadBowlRun(JSON.stringify({ ...run, v: 2 }))).toBeNull();
    expect(loadBowlRun('not json {')).toBeNull();
    expect(loadBowlRun(null)).toBeNull();
    const truncated = JSON.parse(serializeBowlRun(run)) as Record<string, unknown>;
    const results = truncated.results as Record<string, unknown>[];
    delete results[0]!.awayScore;
    expect(loadBowlRun(JSON.stringify(truncated))).toBeNull();
    const badBowl = JSON.parse(serializeBowlRun(run)) as Record<string, unknown>;
    badBowl.stage = 'complete';
    expect(loadBowlRun(JSON.stringify(badBowl))).toBeNull();
  });
});

describe('bowl match handoff tally', () => {
  it('merges per-match deltas exactly once (a seeded total would double-count)', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    // football.ts hands each match a fresh, empty tally; the scene accumulates
    // only that match's snaps and the page merges the reported delta once.
    recordHumanResult(run, 21, 14, touchdownTally());
    expect(run.mvpTally['reapers:Skully McBones']?.td).toBe(1);

    const finalDelta = tallySnap(
      {},
      { touchdown: true, scoringTeam: 'home', kind: 'RUN', casualties: [] },
      HOME_AWAY,
    );
    recordHumanResult(run, 27, 20, finalDelta);
    expect(run.mvpTally['reapers:Rib Rodriguez']?.td).toBe(1);
    // Seeding the handoff with run.mvpTally and then merging again made the
    // semi TD count twice: total td = 3 instead of 2 (the reviewer's probe).
    const totalTd = Object.values(run.mvpTally).reduce((sum, e) => sum + e.td, 0);
    expect(totalTd).toBe(2);
    const best = Math.max(...Object.values(run.mvpTally).map((e) => e.td * 6 + e.cas * 2));
    expect(run.bowl.mvp?.stat).toBe(best);
  });
});
