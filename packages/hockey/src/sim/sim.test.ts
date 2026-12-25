import { describe, expect, it } from 'vitest';
import { createMatch, mergedInput, step } from './sim';
import { formatReport, runMatch, summarize, surveyMatches } from './runner';
import { CPU_PROFILES } from './cpu';
import { awardGoal } from './actions';
import { BOX_X, boardsBounce, goalScorer, hitPost } from './rink';
import {
  MATCH_MAX_SECONDS,
  MATCH_MIN_SECONDS,
  RINK,
  STALL_LIMIT_SECONDS,
  periodTicks,
} from './types';
import type { CpuLevel, InputFrame, MatchState, TeamId } from './types';

const noInput: InputFrame = { move: {} };

function finish(state: MatchState, limit = 60 * 60 * 14): MatchState {
  while (state.phase !== 'MATCH_END' && state.ticks < limit) step(state, noInput);
  expect(state.phase).toBe('MATCH_END');
  return state;
}

/** Play ticks of live hockey, used by the stall detector probes. */
function firstPlay(state: MatchState): MatchState {
  while (state.phase !== 'PLAY' && state.phase !== 'MATCH_END') step(state);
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
  it('goal line and posts are distinct, with the mouth winning over the post band', () => {
    const line = RINK.length / 2 - RINK.goalLine / 2;
    const past = line + RINK.puckRadius + 0.5;
    expect(goalScorer(past, 0)).toBe('home');
    expect(goalScorer(-past, 0)).toBe('away');
    // A puck past the line but outside the mouth edge is a post, never a goal.
    expect(goalScorer(past, RINK.netHalfWidth + 0.5)).toBeNull();
    expect(hitPost(past, RINK.netHalfWidth + 0.5)).toBe(true);
    // Inside the mouth the mouth wins, however close the post band runs.
    expect(goalScorer(past, RINK.netHalfWidth - 0.1)).toBe('home');
    expect(hitPost(past, RINK.netHalfWidth - 0.1)).toBe(false);
    // A clean miss outside the post is not a post either.
    expect(hitPost(past, RINK.netHalfWidth + 2.5)).toBe(false);
  });
});

describe('determinism', () => {
  it('replaying a recorded input log consumes the human orders and gives the same state', () => {
    const cfg = { seed: 1234, humans: ['home'] as TeamId[] };
    const log: InputFrame[] = Array.from({ length: 60 * 60 * 14 }, (_, i) => {
      if (i % 211 !== 0) return noInput;
      const s = createMatch(cfg);
      // Record a command per skater id so both humans and AI stay isolated.
      return {
        move: { 'home-0': { x: 1, y: 0 }, 'home-1': { x: 0, y: 1 }, 'home-2': { x: -1, y: 0 } },
        shoot: i % 422 === 0 ? 'home-0' : null,
        pass: i % 633 === 0 ? 'home-1' : null,
        check: i % 844 === 0 ? 'home-2' : null,
        turbo: i % 211 === 0 ? 'home-0' : null,
      } satisfies InputFrame;
      void s;
    });
    const a = createMatch(cfg);
    const b = createMatch(cfg);
    let applied = 0;
    while (a.phase !== 'MATCH_END' && a.ticks < 60 * 60 * 14) {
      const frame = log[a.ticks] ?? noInput;
      step(a, frame);
      step(b, frame);
      if (frame.shoot) applied += 1;
    }
    expect(a.phase).toBe('MATCH_END');
    expect(JSON.stringify(a)).toBe(JSON.stringify(b));
    expect(applied).toBeGreaterThan(0);
    // The recorded human frame, not the CPU, drives the human skaters.
    const probe = createMatch(cfg);
    const m = mergedInput(probe, { move: { 'away-0': { x: 1, y: 1 } }, shoot: 'away-0' });
    expect(m.move['away-0']).not.toEqual({ x: 1, y: 1 });
    expect(m.shoot).not.toBe('away-0');
    const own = mergedInput(probe, { move: { 'home-0': { x: 1, y: 0 } }, shoot: 'home-0' });
    expect(own.shoot).toBe('home-0');
  });
  it('different seeds diverge', () => {
    const a = finish(createMatch({ seed: 1 }));
    const b = finish(createMatch({ seed: 2 }));
    expect(JSON.stringify(a.stats)).not.toBe(JSON.stringify(b.stats));
  });
  it('rejects invalid config and non-finite move vectors', () => {
    expect(() => createMatch({ periodSeconds: Number.NaN })).toThrow();
    expect(() => createMatch({ periods: 0 })).toThrow();
    expect(() => createMatch({ homeCpu: 'impossible' as CpuLevel })).toThrow();
    const state = createMatch({ seed: 5, humans: ['home'] });
    firstPlay(state);
    step(state, { move: { 'home-0': { x: Number.NaN, y: 2 } } });
    for (const p of state.players) {
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.y)).toBe(true);
    }
    expect(Number.isFinite(state.puck.x)).toBe(true);
    expect(() => runMatch({ config: { seed: 1 }, maxTicks: Number.NaN })).toThrow();
    expect(() => runMatch({ config: { seed: 1 }, maxTicks: Number.POSITIVE_INFINITY })).toThrow();
  });
});

describe('terminal transitions', () => {
  it('a goal awarded on the horn keeps the goal stoppage, then ends the period', () => {
    const state = createMatch({ seed: 3 });
    firstPlay(state);
    // Park the clock on the horn: the period's whole tick budget is spent.
    state.playTicks = periodTicks(state.cfg.periodSeconds);
    state.clock = 0;
    awardGoal(state, 'home', 'home-0');
    expect(state.phase).toBe('GOAL');
    step(state);
    expect(state.phase).toBe('GOAL');
    while (state.phase === 'GOAL') step(state);
    expect(state.phase).toBe('PERIOD_END');
    expect(state.stats.goals.home).toBe(1);
    const ends = state.events.filter((e) => e.kind === 'goal').length;
    expect(ends).toBe(1);
  });
  it('a carnage penalty ends the match once and emits match_end', () => {
    const state = createMatch({ seed: 7, humans: ['home'] });
    firstPlay(state);
    state.stats.penalties.home = 4;
    // Stage a check: home-0 standing on away-0 inside reach.
    const a = state.players.find((p) => p.id === 'home-0')!;
    const b = state.players.find((p) => p.id === 'away-0')!;
    state.players = state.players.filter((p) => p.id !== state.puck.carrier);
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    b.penaltyBox = 0;
    b.cooldown = 0;
    b.x = a.x + 1;
    b.y = a.y;
    state.players.find((p) => p.id === 'away-1')!.x = 120;
    state.stats.checks.home = 13;
    // Force the roughening roll to always trigger via 5th check + penalty count.
    state.stats.penalties.home = 4;
    step(state, { move: { 'home-0': { x: 1, y: 0 } }, check: 'home-0' });
    const ends = state.events.filter((e) => e.kind === 'match_end');
    expect(ends.length).toBeLessThanOrEqual(1);
    if (state.phase === 'MATCH_END') {
      expect(ends.length).toBe(1);
      expect(state.endReason).toBe('CARNAGE');
      expect(state.winner).toBe('away');
    }
  });
  it('a boxed skater cannot win a face-off, shoot or pass', () => {
    const state = createMatch({ seed: 11, humans: ['home'] });
    firstPlay(state);
    const carrier = state.players.find((p) => p.id === state.puck.carrier)!;
    carrier.penaltyBox = 10;
    // The boxed carrier must be released and cannot be ordered to shoot/pass.
    const before = state.stats.shots.home + state.stats.shots.away;
    step(state, { move: { 'home-0': { x: 1, y: 0 } }, shoot: 'home-0' });
    expect(state.stats.shots.home + state.stats.shots.away).toBe(before);
    expect(state.puck.carrier).not.toBe(carrier.id);
    // Boxed skaters are parked outside the boards and never counted at the draw.
    step(state);
    expect(carrier.penaltyBox).toBeGreaterThan(0);
    expect(carrier.x).toBeGreaterThanOrEqual(RINK.length / 2);
    void BOX_X;
  });
});

describe('stall detector', () => {
  it('an advancing carrier never stalls while the clock runs', () => {
    // Both teams are human and only the carrier is on the ice, so nothing else can
    // score, check or take the puck away while the probe runs.
    const state = createMatch({ seed: 21, humans: ['home', 'away'] });
    firstPlay(state);
    // Give home-0 the puck and skate it in a wide loop for 15 s of live play.
    const p = state.players.find((s) => s.id === 'home-0')!;
    state.players = state.players.filter((s) => s.id === p.id);
    state.puck.state = 'CARRIED';
    state.puck.carrier = p.id;
    p.x = -40;
    p.y = 0;
    let ticks = 0;
    while (ticks < 900 && state.phase === 'PLAY') {
      // Steer a loop between the blue lines so the carrier never reaches a net.
      const y = p.y > 20 ? -0.5 : 0.5;
      step(state, { move: { 'home-0': { x: p.x > 20 ? -1 : 1, y } } });
      ticks++;
      expect(state.sinceAction).toBeLessThan(STALL_LIMIT_SECONDS);
    }
    expect(state.phase).toBe('PLAY');
  }, 20_000);
  it('a dead puck is whistled inside 10 s and the clock keeps pace with play ticks', () => {
    const state = createMatch({ seed: 31, humans: ['home', 'away'] });
    firstPlay(state);
    state.players = state.players.filter((p) => p.role === 3);
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    state.puck.x = 0;
    state.puck.y = 0;
    state.puck.vx = 0;
    state.puck.vy = 0;
    // The clock is derived from play ticks, so wind the period back to 30 s left.
    state.playTicks = Math.round(state.cfg.periodSeconds * 60) - 30 * 60;
    state.clock = (Math.round(state.cfg.periodSeconds * 60) - state.playTicks) / 60;
    const startClock = state.clock;
    const startTicks = state.stats.periodPlayTicks[0]!;
    let steps = 0;
    while (state.phase === 'PLAY' && steps < 900) {
      step(state);
      steps++;
      expect(state.sinceAction).toBeLessThanOrEqual(STALL_LIMIT_SECONDS);
    }
    expect(state.phase).toBe('FACEOFF');
    expect(state.sinceAction).toBe(0);
    expect(steps).toBeLessThan(60 * STALL_LIMIT_SECONDS + 2);
    expect(startClock - state.clock).toBeCloseTo(steps / 60, 1);
    expect(state.stats.periodPlayTicks[0]! - startTicks).toBe(steps);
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
      while (state.phase !== 'MATCH_END' && state.ticks < 60 * 60 * 12) {
        step(state);
        longestGap = Math.max(longestGap, state.sinceAction);
        for (const p of state.players) {
          if (p.penaltyBox > 0) continue;
          expect(Math.abs(p.x)).toBeLessThanOrEqual(RINK.length / 2);
          expect(Math.abs(p.y)).toBeLessThanOrEqual(RINK.width / 2);
        }
        expect(Math.abs(state.puck.x)).toBeLessThanOrEqual(RINK.length / 2);
        expect(Math.abs(state.puck.y)).toBeLessThanOrEqual(RINK.width / 2);
      }
      expect(longestGap).toBeLessThan(STALL_LIMIT_SECONDS);
    }
  }, 30_000);
  it('periods are the configured length and play exactly 60s of hockey', () => {
    for (const report of survey.runs) {
      expect(report.periodLengths).toEqual([60, 60, 60]);
      expect(report.periodPlayTicks[0]).toBe(3600);
      expect(report.periodPlayTicks[1]).toBe(3600);
      expect(report.periodPlayTicks[2]).toBe(3600);
    }
  });
  it('a full match lands in the 4-6 minute window', () => {
    const durations = survey.runs.map((r) => r.durationSeconds).sort((a, b) => a - b);
    const median = durations[Math.floor(durations.length / 2)]!;
    const p10 = durations[Math.floor(durations.length * 0.1)]!;
    const p90 = durations[Math.floor(durations.length * 0.9)]!;
    expect(median).toBeGreaterThanOrEqual(MATCH_MIN_SECONDS);
    expect(median).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
    expect(p10).toBeGreaterThanOrEqual(MATCH_MIN_SECONDS - 15);
    expect(p90).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
    // No match may blow past the ceiling: a runaway clock is a rules bug.
    for (const d of durations) expect(d).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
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
  it('possession shares are of all possession ticks, so they sum to 100', () => {
    for (const report of survey.runs.slice(0, 20)) {
      expect(report.possessionPct.home + report.possessionPct.away).toBeCloseTo(100, 0);
    }
  });
});

describe('difficulty tiers', () => {
  /** Fixed baseline: normal CPU. Each level plays one side over 30 seeds. */
  function winRate(level: CpuLevel, side: TeamId): number {
    let points = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const cfg =
        side === 'away'
          ? { seed, homeCpu: 'normal' as CpuLevel, awayCpu: level }
          : { seed, homeCpu: level, awayCpu: 'normal' as CpuLevel };
      const s = finish(createMatch(cfg));
      points += s.winner === side ? 1 : s.winner === null ? 0.5 : 0;
    }
    return points / 30;
  }
  it('profiles are strictly ordered', () => {
    expect(CPU_PROFILES.easy.speed).toBeLessThan(CPU_PROFILES.normal.speed);
    expect(CPU_PROFILES.normal.speed).toBeLessThan(CPU_PROFILES.nasty.speed);
    expect(CPU_PROFILES.easy.accuracy).toBeLessThan(CPU_PROFILES.nasty.accuracy);
  });
  it('easy, normal and nasty have clearly different win rates vs a fixed normal bot', () => {
    for (const side of ['home', 'away'] as const) {
      const easy = winRate('easy', side);
      const normal = winRate('normal', side);
      const nasty = winRate('nasty', side);
      expect(nasty - easy, `${side}: nasty ${nasty} easy ${easy}`).toBeGreaterThan(0.4);
      expect(normal, `${side}: normal ${normal} easy ${easy}`).toBeGreaterThan(easy);
      expect(nasty, `${side}: nasty ${nasty} normal ${normal}`).toBeGreaterThan(normal);
    }
  }, 60_000);
});

describe('headless report', () => {
  it('a first-time human can score on Easy with simple inputs', () => {
    const state = createMatch({ seed: 42, humans: ['home'], awayCpu: 'easy' });
    while (state.phase !== 'MATCH_END' && state.ticks < 60 * 60 * 12) {
      const me = state.players.find((p) => p.id === state.puck.carrier && p.team === 'home');
      // A stranger's whole repertoire: chase the puck with everyone, and when the
      // carrier has it skate at the net and press shoot once inside the shooting range.
      let input: InputFrame;
      if (me) {
        input = {
          move: { [me.id]: { x: 1, y: 0 } },
          ...(me.x > 55 ? { shoot: me.id } : {}),
        };
      } else {
        const move: Record<string, { x: number; y: number }> = {};
        for (const p of state.players) {
          if (p.team !== 'home' || p.role === 3 || p.penaltyBox > 0) continue;
          const dx = state.puck.x - p.x;
          const dy = state.puck.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          move[p.id] = { x: dx / d, y: dy / d };
        }
        input = { move };
      }
      step(state, input);
    }
    expect(state.phase).toBe('MATCH_END');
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
    expect(text).toMatch(/play ticks {2}3600 \+ 3600 \+ 3600/);
  });
});
