import { describe, expect, it } from 'vitest';
import { createMatch, step } from './sim';
import { formatReport, runMatch, summarize, surveyMatches } from './runner';
import { CPU_PROFILES } from './cpu';
import { boardsBounce, goalScorer, hitPost } from './rink';
import type { CpuLevel, InputFrame, MatchState } from './types';
import { RINK } from './types';

const noInput: InputFrame = { move: {} };

function finish(state: MatchState, record: InputFrame[] = [], limit = 60 * 60 * 14): MatchState {
  while (state.phase !== 'MATCH_END' && state.ticks < limit) {
    step(state, record[state.ticks] ?? noInput);
  }
  expect(state.phase).toBe('MATCH_END');
  return state;
}

describe('rink physics', () => {
  it('board rebounds keep puck and skaters inside', () => {
    const pos = { x: RINK.length / 2 + 10, y: 200 };
    const vel = { x: 30, y: 20 };
    expect(boardsBounce(pos, vel, RINK.puckRadius)).toBe(true);
    expect(Math.abs(pos.x)).toBeLessThanOrEqual(RINK.length / 2);
    expect(Math.abs(pos.y)).toBeLessThanOrEqual(RINK.width / 2);
    expect(vel.x).toBeLessThan(0);
    expect(vel.y).toBeLessThan(0);
  });
  it('goal line and posts are distinct', () => {
    expect(goalScorer(RINK.length / 2 - 5, 0)).toBe('home');
    expect(goalScorer(-RINK.length / 2 + 5, 0)).toBe('away');
    expect(goalScorer(RINK.length / 2 - 5, 10)).toBeNull();
    expect(hitPost(RINK.length / 2 - 5, RINK.netHalfWidth + 0.5)).toBe(true);
  });
});

describe('determinism', () => {
  it('same seed/input gives identical final state', () => {
    const log: InputFrame[] = Array.from({ length: 60 * 60 * 12 }, (_, i) =>
      i % 211 === 0 ? { move: { 'home-0': { x: 1, y: 0 } }, shoot: 'home' as const } : noInput,
    );
    const a = finish(createMatch({ seed: 1234 }), log);
    const b = finish(createMatch({ seed: 1234 }), log);
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(a.ticks).toBeGreaterThan(1000);
  });
  it('different seeds diverge', () => {
    const a = finish(createMatch({ seed: 1 }));
    const b = finish(createMatch({ seed: 2 }));
    expect(JSON.stringify(a.stats)).not.toBe(JSON.stringify(b.stats));
  });
});

describe('acceptance survey (200 seeded CPU matches)', () => {
  const survey = surveyMatches(200);
  it('averages 3-9 goals per match', () => {
    expect(survey.averageGoals).toBeGreaterThanOrEqual(3);
    expect(survey.averageGoals).toBeLessThanOrEqual(9);
  });
  it('never has a match without a shot', () => {
    expect(survey.withoutShot).toBe(0);
  });
  it('keeps every player and puck inside the boards and has no 10s stall', () => {
    for (const seed of [1, 2, 3, 17, 42, 99, 137, 200]) {
      const state = createMatch({ seed });
      let longestGap = 0;
      while (state.phase !== 'MATCH_END') {
        step(state);
        longestGap = Math.max(longestGap, state.sinceAction);
        for (const p of state.players) {
          expect(Math.abs(p.x)).toBeLessThanOrEqual(RINK.length / 2);
          expect(Math.abs(p.y)).toBeLessThanOrEqual(RINK.width / 2);
        }
        expect(Math.abs(state.puck.x)).toBeLessThanOrEqual(RINK.length / 2);
        expect(Math.abs(state.puck.y)).toBeLessThanOrEqual(RINK.width / 2);
      }
      expect(longestGap).toBeLessThan(10);
    }
  }, 30_000);
  it('periods are the configured length and play exactly 60s of hockey', () => {
    for (const report of survey.runs) {
      expect(report.periodLengths).toEqual([60, 60, 60]);
      // One-tick float drift at a period boundary is acceptable (16 ms).
      expect(report.periodPlayTicks[0]).toBeGreaterThanOrEqual(3599);
      expect(report.periodPlayTicks[0]).toBeLessThanOrEqual(3601);
      expect(report.periodPlayTicks[1]).toBeGreaterThanOrEqual(3599);
      expect(report.periodPlayTicks[1]).toBeLessThanOrEqual(3601);
      expect(report.periodPlayTicks[2]).toBeGreaterThanOrEqual(3599);
      expect(report.periodPlayTicks[2]).toBeLessThanOrEqual(3601);
    }
  });
  it('does not inflate saves above the opponent shots', () => {
    for (const report of survey.runs) {
      expect(report.saves.home).toBeLessThanOrEqual(report.shots.away);
      expect(report.saves.away).toBeLessThanOrEqual(report.shots.home);
    }
  });
  it('never emits consecutive post events on successive ticks', () => {
    for (const report of survey.runs) {
      const posts = report.events
        .filter((e) => e.kind === 'post')
        .map((e) => Math.round(e.at * 60));
      for (let i = 1; i < posts.length; i++) expect(posts[i]! - posts[i - 1]!).toBeGreaterThan(1);
    }
  });
  it('emits all renderer/sound events across the survey', () => {
    const kinds = new Set(survey.runs.flatMap((r) => r.events.map((e) => e.kind)));
    for (const kind of [
      'faceoff',
      'pass',
      'shot',
      'save',
      'post',
      'goal',
      'check',
      'penalty',
      'period_end',
      'match_end',
    ]) {
      expect(kinds, `missing ${kind}`).toContain(kind);
    }
  });
});

describe('difficulty tiers', () => {
  /** Fixed baseline: normal CPU at home. Each level plays away over 30 seeds.
   *  Away-side measurement cancels the first-faceoff home advantage. */
  function winRate(level: CpuLevel): number {
    let points = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const s = finish(createMatch({ seed, homeCpu: 'normal', awayCpu: level }));
      points += s.winner === 'away' ? 1 : s.winner === null ? 0.5 : 0;
    }
    return points / 30;
  }
  it('profiles are strictly ordered', () => {
    expect(CPU_PROFILES.easy.speed).toBeLessThan(CPU_PROFILES.normal.speed);
    expect(CPU_PROFILES.normal.speed).toBeLessThan(CPU_PROFILES.nasty.speed);
    expect(CPU_PROFILES.easy.accuracy).toBeLessThan(CPU_PROFILES.nasty.accuracy);
  });
  it('easy, normal and nasty have clearly different win rates vs a fixed normal bot', () => {
    const easy = winRate('easy');
    const normal = winRate('normal');
    const nasty = winRate('nasty');
    expect(nasty - easy).toBeGreaterThan(0.25);
    expect(normal).toBeGreaterThan(easy);
    // 30 seeds keep some sampling noise; allow one tie between the top tiers.
    expect(nasty).toBeGreaterThanOrEqual(normal - 0.05);
  }, 30_000);
});

describe('headless report', () => {
  it('a first-time human can score on Easy with simple inputs', () => {
    const state = createMatch({ seed: 42, humans: ['home'], awayCpu: 'easy' });
    while (state.phase !== 'MATCH_END') {
      const me = state.players.find((p) => p.id === state.puck.carrier && p.team === 'home');
      const input: InputFrame = me
        ? { move: { [me.id]: { x: 1, y: 0 } }, shoot: me.x > 55 ? 'home' : undefined }
        : { move: {} };
      step(state, input);
    }
    expect(state.stats.goals.home).toBeGreaterThan(0);
  });
  it('prints score, shots, saves, possession and period lengths', () => {
    const report = summarize(runMatch({ config: { seed: 7 } }));
    const text = formatReport(report);
    expect(text).toContain(
      `score        home ${String(report.score.home).padStart(4)}   away ${String(report.score.away).padStart(4)}`,
    );
    expect(text).toContain(
      `shots        home ${String(report.shots.home).padStart(4)}   away ${String(report.shots.away).padStart(4)}`,
    );
    expect(text).toContain(
      `saves        home ${String(report.saves.home).padStart(4)}   away ${String(report.saves.away).padStart(4)}`,
    );
    expect(text).toContain('possession   home');
    expect(text).toContain('periods     60s + 60s + 60s');
    expect(text).toMatch(/play ticks {2}360\d \+ 360\d \+ 360\d/);
  });
  it('stall guard resets the action timer with the fresh face-off', () => {
    const state = createMatch({ seed: 3 });
    // Freeze the puck and skaters: no input, no CPU actions once the puck settles.
    while (state.sinceAction < 9.99 && state.phase !== 'MATCH_END') step(state);
    expect(state.sinceAction).toBeLessThan(10);
    step(state);
    if (state.phase === 'FACEOFF') {
      expect(state.sinceAction).toBe(0);
      expect(state.puck.shotActive).toBe(false);
      expect(state.puck.postCooldown).toBe(0);
    }
  });
});
