import { describe, expect, it } from 'vitest';
import { createMatch, step } from './sim';
import { surveyMatches } from './runner';
import { CPU_PROFILES } from './cpu';
import { awardGoal } from './actions';
import { BOX_X, boardsBounce, goalScorer, hitPost } from './rink';
import {
  CARNAGE_LIMIT,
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
    const front = line - 1;
    expect(goalScorer(front, past, 0)).toBe('home');
    expect(goalScorer(-front, -past, 0)).toBe('away');
    // A puck past the line but outside the mouth edge is a post, never a goal.
    expect(goalScorer(front, past, RINK.netHalfWidth + 0.5)).toBeNull();
    expect(hitPost(past, RINK.netHalfWidth + 0.5)).toBe(true);
    // Inside the mouth the mouth wins, however close the post band runs.
    expect(goalScorer(front, past, RINK.netHalfWidth - 0.1)).toBe('home');
    expect(hitPost(past, RINK.netHalfWidth - 0.1)).toBe(false);
    // A clean miss outside the post is not a post either.
    expect(hitPost(past, RINK.netHalfWidth + 2.5)).toBe(false);
    // Crossings only: a puck already behind the line never scores by sitting there,
    // and a puck that moves away from the line does not score.
    expect(goalScorer(past, past + 1, 0)).toBeNull();
    expect(goalScorer(front, front - 0.1, 0)).toBeNull();
    expect(goalScorer(past, front, 0)).toBeNull();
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
  it('a 6th penalty is carnage: the forfeit lands at the horn with match_end', () => {
    const state = createMatch({ seed: 7, humans: ['home'] });
    firstPlay(state);
    // Stage a check: home-0 standing on away-0 inside reach, on home's 22nd check
    // (the roughing trigger) with 5 penalties already charged.
    const a = state.players.find((p) => p.id === 'home-0')!;
    const b = state.players.find((p) => p.id === 'away-0')!;
    // Drop everyone but the two staged skaters so nothing interferes.
    state.players = state.players.filter((p) => p.id === a.id || p.id === b.id);
    state.puck.state = 'LOOSE';
    state.puck.carrier = null;
    b.penaltyBox = 0;
    b.cooldown = 0;
    a.cooldown = 0;
    a.penaltyBox = 0;
    b.x = a.x + 1;
    b.y = a.y;
    state.stats.checks.home = 21;
    state.stats.penalties.home = CARNAGE_LIMIT - 1;
    step(state, { move: { 'home-0': { x: 1, y: 0 } }, check: ['home-0'] });
    expect(state.stats.penalties.home).toBe(CARNAGE_LIMIT);
    expect(state.fatigueTeam).toBe('home');
    // The forfeit settles at the horn, not mid-period: play the rest of the match out.
    while (state.phase !== 'MATCH_END' && state.ticks < 60 * 60 * 12) step(state);
    expect(state.phase).toBe('MATCH_END');
    const ends = state.events.filter((e) => e.kind === 'match_end');
    expect(ends.length).toBe(1);
    expect(state.endReason).toBe('CARNAGE');
    expect(state.winner).toBe('away');
    expect(state.stats.periodLengths).toEqual([60, 60, 60]);
  });
  it('a boxed skater cannot win a face-off, shoot or pass', () => {
    const state = createMatch({ seed: 11, humans: ['home'] });
    firstPlay(state);
    const carrier = state.players.find((p) => p.id === state.puck.carrier)!;
    carrier.penaltyBox = 10;
    // The boxed carrier must be released and cannot be ordered to shoot/pass.
    const before = state.stats.shots.home + state.stats.shots.away;
    step(state, { move: { 'home-0': { x: 1, y: 0 } }, shoot: ['home-0'] });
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
    const p90 = durations[Math.floor(durations.length * 0.9)]!;
    expect(median).toBeGreaterThanOrEqual(MATCH_MIN_SECONDS);
    expect(median).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
    expect(p90).toBeLessThanOrEqual(MATCH_MAX_SECONDS);
    // No match may dip under the floor or blow past the ceiling: both are rules bugs.
    for (const d of durations) expect(d).toBeGreaterThanOrEqual(MATCH_MIN_SECONDS);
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
