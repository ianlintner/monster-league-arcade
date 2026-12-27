/** Fixed-timestep, seeded, pure hockey rules engine. */
import { SeededRandom } from '@monster-league/shared-core';
import { advancePuck, checkBody, endMatch, passPuck, shoot } from './actions';
import { DEFAULT_CONFIG } from './config';
import { cpuInput, defendSign } from './cpu';
import { SPEED, TURBO_MULT, emit, findSkater, roll } from './internal';
import { BOX_X, BOX_Y, confineSkater, length, separate, unit } from './rink';
import type { CpuLevel, InputFrame, MatchConfig, MatchState, Skater, TeamId, Vec } from './types';
import { otherTeam } from './types';
import {
  CPU_LEVELS as LEVELS,
  EMPTY_INPUT,
  FACEOFF_SECONDS,
  PERIOD_BREAK_SECONDS,
  MATCH_MIN_SECONDS,
  PERIODS,
  RINK,
  SHOOTOUT_ROUNDS,
  STALL_LIMIT_SECONDS,
  TEAMS,
  TICK,
  makeStats,
  periodTicks,
} from './types';

const EMPTY_VEC: Vec = { x: 0, y: 0 };

function playersFor(team: TeamId): Skater[] {
  const dir = defendSign(team);
  return Array.from({ length: 4 }, (_, role): Skater => ({
    id: `${team}-${role}`,
    team,
    role,
    x: role === 3 ? dir * (RINK.length / 2 - RINK.goalLine) : dir * 25,
    y: (role - 1) * 13,
    vx: 0,
    vy: 0,
    cooldown: 0,
    penaltyBox: 0,
    turbo: 1,
    aimOffset: 0,
  }));
}

/** Anything the caller passes is validated before it can touch the engine. */
export function validateConfig(cfg: MatchConfig): MatchConfig {
  const fail = (msg: string): never => {
    throw new RangeError(`hockey config: ${msg}`);
  };
  if (!Number.isFinite(cfg.seed)) fail('seed must be a finite number');
  if (!Number.isFinite(cfg.periodSeconds) || cfg.periodSeconds <= 0) fail('periodSeconds > 0');
  if (Number.isNaN(cfg.periods) || !Number.isInteger(cfg.periods) || cfg.periods < 1)
    fail('periods must be a positive integer');
  for (const level of [cfg.homeCpu, cfg.awayCpu]) {
    if (!LEVELS.includes(level)) fail(`unknown cpu level ${String(level)}`);
  }
  if (!Array.isArray(cfg.humans)) fail('humans must be a list of team ids');
  for (const team of cfg.humans)
    if (!TEAMS.includes(team)) fail(`unknown human team ${String(team)}`);
  return { ...cfg, humans: [...new Set(cfg.humans)], seed: Number(cfg.seed) >>> 0 };
}

export function createMatch(config: Partial<MatchConfig> = {}): MatchState {
  const cfg: MatchConfig = validateConfig({ ...DEFAULT_CONFIG, ...config });
  const rng = new SeededRandom(cfg.seed);
  const players = [...playersFor('home'), ...playersFor('away')];
  const state: MatchState = {
    cfg,
    rngState: Math.floor(rng.next() * 0x100000000) >>> 0,
    time: 0,
    phase: 'FACEOFF',
    period: 1,
    clock: cfg.periodSeconds,
    playTicks: 0,
    players,
    puck: {
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      state: 'LOOSE',
      carrier: null,
      shotActive: false,
      postCooldown: 0,
      shotId: 0,
      lastTouch: null,
    },
    stats: makeStats(),
    events: [],
    winner: null,
    endReason: null,
    sinceAction: 0,
    phaseDelay: FACEOFF_SECONDS,
    afterStoppage: 'FACEOFF',
    faceoffTeam: 'home',
    ticks: 0,
    shotSerial: 0,
    lastSavedShot: -1,
    fatigueTeam: null,
    shootout: null,
  };
  placeFaceoff(state);
  return state;
}

function setPhase(state: MatchState, phase: MatchState['phase'], delay: number): void {
  state.phase = phase;
  state.phaseDelay = delay;
}

/** Where a boxed skater waits: the bench outside the boards, at the end of the rink
 *  they attack (home +x, away -x), and off the long side of the rink. */
export function boxedX(team: TeamId): number {
  return team === 'home' ? BOX_X : -BOX_X;
}

/** Park a boxed skater on the bench outside the boards until the penalty runs out. */
function parkBoxed(skater: Skater): void {
  skater.x = boxedX(skater.team);
  skater.y = BOX_Y(skater.team);
  skater.vx = 0;
  skater.vy = 0;
}

function placeFaceoff(state: MatchState): void {
  state.sinceAction = 0;
  const centre = state.faceoffTeam === 'home' ? -2 : 2;
  for (const p of state.players) {
    if (p.penaltyBox > 0) {
      parkBoxed(p);
      continue;
    }
    const dir = defendSign(p.team);
    p.x = p.role === 3 ? dir * (RINK.length / 2 - RINK.goalLine) : dir * (p.role === 0 ? 10 : 26);
    p.y = p.role === 3 ? 0 : p.role === 0 ? 0 : p.role === 1 ? -12 : 12;
    p.vx = 0;
    p.vy = 0;
    p.turbo = 1;
  }
  state.puck.x = centre;
  state.puck.y = 0;
  state.puck.vx = 0;
  state.puck.vy = 0;
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.shotActive = false;
  state.puck.postCooldown = 0;
  state.puck.lastTouch = state.faceoffTeam;
  emit(state, { kind: 'faceoff', team: state.faceoffTeam, detail: `period ${state.period}` });
}

function faceoffWinner(state: MatchState): void {
  // Only skaters actually on the ice can take the draw.
  const eligible = state.players.filter((p) => p.role < 3 && p.penaltyBox <= 0);
  const me = eligible.filter((p) => p.team === state.faceoffTeam);
  const them = eligible.filter((p) => p.team !== state.faceoffTeam);
  const win = roll(state) < 0.5;
  const pool = win ? me : them;
  const fallback = win ? them : me;
  const winner =
    pool.sort((a, b) => a.role - b.role)[0] ?? fallback.sort((a, b) => a.role - b.role)[0];
  if (winner) {
    state.stats.faceoffsWon[winner.team] += 1;
    state.puck.state = 'CARRIED';
    state.puck.carrier = winner.id;
    state.puck.lastTouch = winner.team;
    state.puck.x = winner.x;
    state.puck.y = winner.y;
  }
  setPhase(state, 'PLAY', 0);
  state.sinceAction = 0;
}

/** One skater's stick: non-finite or oversized inputs are rejected, never trusted.
 *  Magnitude is a throttle in 0..1 (the CPU uses it for its speed tier), so a
 *  vector longer than one is clamped down, not rescaled into a full-speed order. */
export function sanitizeMove(v: Vec | undefined): Vec {
  if (!v || !Number.isFinite(v.x) || !Number.isFinite(v.y)) return EMPTY_VEC;
  const mag = length(v.x, v.y);
  if (!Number.isFinite(mag)) return EMPTY_VEC;
  const scale = mag > 1 ? 1 / mag : 1;
  return { x: v.x * scale, y: v.y * scale };
}

/** One tick's input frame built from one source of truth per skater.
 *  A human team's commanded skaters follow the human frame; the rest of that team is
 *  CPU-driven ("inputs for one or two humans, CPU for the rest"). A human can never
 *  command the other team's skaters, a CPU intent never overwrites a human order, and
 *  two humans can both check or turbo on the same tick because every order is a list
 *  of skater ids rather than one shared slot. */
export function mergedInput(state: MatchState, input: InputFrame): InputFrame {
  const frame: InputFrame = { move: {}, pass: [], shoot: [], check: [], turbo: [] };
  for (const team of TEAMS) {
    const level = team === 'home' ? state.cfg.homeCpu : state.cfg.awayCpu;
    const human = state.cfg.humans.includes(team);
    // Skaters the human drives this tick: anyone they sent a move or an order for.
    const reserved = new Set<string>();
    if (human) {
      for (const p of state.players) if (input.move?.[p.id]) reserved.add(p.id);
      for (const key of ['pass', 'shoot', 'check', 'turbo'] as const) {
        for (const id of input[key] ?? []) reserved.add(id);
      }
    }
    const cpu = cpuInput(state, team, level, reserved);
    for (const p of state.players) {
      if (p.team !== team) continue;
      const v = human ? input.move?.[p.id] : undefined;
      if (v) frame.move[p.id] = v;
      else if (cpu.move[p.id]) frame.move[p.id] = cpu.move[p.id]!;
    }
    for (const key of ['pass', 'shoot', 'check', 'turbo'] as const) {
      for (const id of human ? (input[key] ?? []) : []) {
        if (findSkater(state, id)?.team === team) frame[key]!.push(id);
      }
      for (const id of cpu[key] ?? []) {
        if (findSkater(state, id)?.team === team && !frame[key]!.includes(id)) frame[key]!.push(id);
      }
    }
  }
  return frame;
}

/** One tick of skater movement: box countdown, turbo drain, board confinement, separation. */
function moveSkaters(state: MatchState, frame: InputFrame): void {
  for (const p of state.players) {
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - TICK);
    if (p.penaltyBox > 0) {
      p.penaltyBox = Math.max(0, p.penaltyBox - TICK);
      if (p.penaltyBox > 0) {
        parkBoxed(p);
        continue;
      }
      // Penalty served: step back on from the bench side, inside the boards, in the
      // team's own half.
      p.x = defendSign(p.team) * (RINK.length / 2 - 30);
      p.y = 0;
      confineSkater(p);
    }
    const move = sanitizeMove(frame.move[p.id]);
    // Stick magnitude is a throttle: a CPU running at 0.55 top speed moves slower
    // than one at 0.94, a human at full stick moves at SPEED.
    const mag = length(move.x, move.y);
    const dir = unit(move.x, move.y);
    const turbo = frame.turbo!.includes(p.id) && p.turbo > 0 && mag > 0;
    const speed = SPEED * (0.45 + 0.55 * mag) * (turbo ? TURBO_MULT : 1);
    const blend = mag > 0 ? 0.28 : 0.2;
    p.vx += (dir.x * speed - p.vx) * blend;
    p.vy += (dir.y * speed - p.vy) * blend;
    p.x += p.vx * TICK;
    p.y += p.vy * TICK;
    confineSkater(p);
    if (turbo) {
      p.turbo = Math.max(0, p.turbo - TICK / 4);
      if (state.ticks % 30 === 0) emit(state, { kind: 'turbo', team: p.team, player: p.id });
    } else {
      p.turbo = Math.min(1, p.turbo + TICK / 8);
    }
  }
  for (let i = 0; i < state.players.length; i++) {
    for (let j = i + 1; j < state.players.length; j++) {
      const a = state.players[i]!;
      const b = state.players[j]!;
      if (a.penaltyBox > 0 || b.penaltyBox > 0) continue;
      separate(a, b);
    }
  }
}

/** Orders only a skater on the ice and entitled to give them may act on. */
function applyOrders(state: MatchState, frame: InputFrame): void {
  const carrier = findSkater(state, state.puck.carrier);
  if (
    carrier &&
    carrier.penaltyBox <= 0 &&
    carrier.role !== 3 &&
    state.phase === 'PLAY' &&
    frame.shoot!.includes(carrier.id)
  ) {
    shoot(state, carrier, frame.turbo!.includes(carrier.id));
  }
  if (state.phase === 'PLAY') {
    for (const id of frame.check!) {
      const checker = findSkater(state, id);
      if (checker && checker.role < 3 && checker.penaltyBox <= 0 && checker.cooldown <= 0) {
        checkBody(state, checker);
      }
    }
    for (const id of frame.pass!) {
      const passer = findSkater(state, id);
      if (passer && passer.id === state.puck.carrier && passer.penaltyBox <= 0) {
        passPuck(state, passer);
      }
    }
  }
}

/** After a goal, penalty or stall: carry on to the face-off or to the period break.
 *  A period only ends when its whole tick budget has been played (clock exactly 0);
 *  a stoppage with one tick left still gets that last tick of hockey. */
function resumeOrBreak(state: MatchState): void {
  if (state.clock <= 0) {
    setPhase(state, 'PERIOD_END', breakSeconds(state));
    return;
  }
  setPhase(state, 'FACEOFF', FACEOFF_SECONDS);
  placeFaceoff(state);
}

/** Banner time between periods. The final banner stretches only as far as needed so a
 *  quiet 3 x 60s match still reaches the 4-minute floor; it never adds time to a match
 *  that already has enough stoppages, which keeps the 6-minute ceiling intact. */
function breakSeconds(state: MatchState): number {
  if (state.period < state.cfg.periods) return PERIOD_BREAK_SECONDS;
  return Math.max(PERIOD_BREAK_SECONDS, MATCH_MIN_SECONDS - state.time);
}

/** Sudden-death rounds before the last one is forced to produce a winner. */
const SUDDEN_DEATH_LIMIT = 12;

/**
 * Short tie-breaker: three penalty shots each, alternating, over as soon as one
 * team cannot catch up; then sudden death, where both teams always shoot before
 * a round counts. No extra period and no extra wall-clock time — it resolves
 * inside the final horn's stoppage so a full match stays in the 4-6 minute
 * envelope. A shootout always has a winner.
 */
function resolveShootout(state: MatchState): void {
  const rounds: Array<{ team: TeamId; scored: boolean }> = [];
  const scores = { home: 0, away: 0 };
  const taken = { home: 0, away: 0 };
  const first: TeamId = state.faceoffTeam === 'away' ? 'home' : 'away';
  const order = [first, otherTeam(first)] as const;
  const attempt = (team: TeamId, scored: boolean): void => {
    rounds.push({ team, scored });
    emit(state, { kind: 'shootout', team, detail: scored ? 'scored' : 'stopped' });
    taken[team] += 1;
    if (scored) scores[team] += 1;
  };
  const beats = (level: CpuLevel): boolean => roll(state) < (level === 'easy' ? 0.72 : 0.58);
  const shot = (team: TeamId): boolean =>
    beats(team === 'home' ? state.cfg.homeCpu : state.cfg.awayCpu);
  /** One team leads by more than the other can still score. */
  const decided = (): boolean =>
    TEAMS.some((team) => {
      const other = otherTeam(team);
      return scores[team] > scores[other] + (SHOOTOUT_ROUNDS - taken[other]);
    });
  for (let i = 0; i < SHOOTOUT_ROUNDS * 2 && !decided(); i++) {
    const team = order[i % 2]!;
    attempt(team, shot(team));
  }
  for (let round = 1; scores.home === scores.away; round++) {
    // Capped so a pathological RNG stream can never hang a match: the last round
    // has exactly one goal in it.
    const lead = shot(order[0]);
    const reply = round < SUDDEN_DEATH_LIMIT ? shot(order[1]) : !lead;
    attempt(order[0], lead);
    attempt(order[1], reply);
  }
  state.shootout = { ...scores, rounds };
  // The shootout goals are real goals on the scoreboard, including in the DOM
  // scorebug and the post-match report.
  state.stats.goals.home += scores.home;
  state.stats.goals.away += scores.away;
}

function endPeriod(state: MatchState): void {
  state.stats.periodLengths.push(state.cfg.periodSeconds);
  emit(state, { kind: 'period_end', detail: `period ${state.period}` });
  if (state.period >= state.cfg.periods || state.period >= PERIODS) {
    // A team that ran out of penalty rope forfeits at the horn: the opponent takes
    // the point (CARNAGE), otherwise a tie goes straight to the short shootout.
    const tied = state.stats.goals.home === state.stats.goals.away;
    const shootout = tied && !state.fatigueTeam;
    if (shootout) resolveShootout(state);
    endMatch(state, state.fatigueTeam ? 'CARNAGE' : shootout ? 'SHOOTOUT' : 'SCORE');
    return;
  }
  state.period += 1;
  state.playTicks = 0;
  state.clock = state.cfg.periodSeconds;
  state.stats.periodPlayTicks.push(0);
  state.faceoffTeam = state.period % 2 === 0 ? 'away' : 'home';
  setPhase(state, 'FACEOFF', FACEOFF_SECONDS);
  placeFaceoff(state);
}

function advanceStoppage(state: MatchState): void {
  state.phaseDelay -= TICK;
  if (state.phaseDelay > 0) return;
  state.phaseDelay = 0;
  if (state.phase === 'FACEOFF') {
    faceoffWinner(state);
  } else if (state.phase === 'GOAL' || state.phase === 'PENALTY') {
    if (state.afterStoppage === 'PERIOD_END') {
      state.clock = Math.max(0, state.clock);
      setPhase(state, 'PERIOD_END', breakSeconds(state));
    } else {
      resumeOrBreak(state);
    }
  } else if (state.phase === 'PERIOD_END') {
    endPeriod(state);
  }
}

/** Advance exactly one fixed tick. Same state + input -> same next state. */
export function step(state: MatchState, input: InputFrame = EMPTY_INPUT): MatchState {
  if (state.phase === 'MATCH_END') return state;
  state.ticks += 1;
  state.time += TICK;

  if (state.phase !== 'PLAY') {
    advanceStoppage(state);
    return state;
  }

  // One tick of live hockey. The period clock is debited first, so a tick that a
  // goal, penalty or stall turns into a stoppage still spends exactly one tick of
  // clock and exactly one PLAY tick of period stats.
  const frame = mergedInput(state, input);
  // Count whole ticks, not fractional seconds: 3600 debits of 1/60 s leave a tiny
  // positive residue in binary floating point, which would buy a 3601st play tick.
  state.playTicks += 1;
  state.clock = Math.max(0, (periodTicks(state.cfg.periodSeconds) - state.playTicks) * TICK);
  state.stats.playTicks.home += 1;
  state.stats.playTicks.away += 1;
  state.stats.periodPlayTicks[state.period - 1] =
    (state.stats.periodPlayTicks[state.period - 1] ?? 0) + 1;

  moveSkaters(state, frame);
  applyOrders(state, frame);
  if (state.phase === 'PLAY') advancePuck(state);

  // A goal, penalty or carnage ended this tick mid-play: the stoppage owns the tick.
  if (state.phase !== 'PLAY') return state;

  state.sinceAction += TICK;
  // Stall guard: 10 s of live play without puck movement, a carrier or a hit is dead
  // play. The clock above has already been debited for this tick.
  if (state.sinceAction >= STALL_LIMIT_SECONDS) {
    state.sinceAction = 0;
    if (state.clock <= 0) setPhase(state, 'PERIOD_END', breakSeconds(state));
    else {
      setPhase(state, 'FACEOFF', FACEOFF_SECONDS);
      placeFaceoff(state);
    }
    return state;
  }
  if (state.clock <= 0) setPhase(state, 'PERIOD_END', breakSeconds(state));
  return state;
}
