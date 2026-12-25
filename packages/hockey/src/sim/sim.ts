/** Fixed-timestep, seeded, pure hockey rules engine. */
import { SeededRandom } from '@monster-league/shared-core';
import { advancePuck, checkBody, passPuck, shoot } from './actions';
import { DEFAULT_CONFIG } from './config';
import { cpuInput, defendSign } from './cpu';
import { SPEED, TURBO_MULT, emit, roll } from './internal';
import { confineSkater, length, separate, unit } from './rink';
import type { InputFrame, MatchConfig, MatchState, Skater, TeamId } from './types';
import {
  CELEBRATION_SECONDS,
  EMPTY_INPUT,
  FACEOFF_SECONDS,
  PERIODS,
  RINK,
  TICK,
  makeStats,
  otherTeam,
} from './types';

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
  }));
}

export function createMatch(config: Partial<MatchConfig> = {}): MatchState {
  const cfg: MatchConfig = { ...DEFAULT_CONFIG, ...config };
  const rng = new SeededRandom(cfg.seed);
  const players = [...playersFor('home'), ...playersFor('away')];
  const state: MatchState = {
    cfg,
    rngState: Math.floor(rng.next() * 0x100000000) >>> 0,
    time: 0,
    phase: 'FACEOFF',
    period: 1,
    clock: cfg.periodSeconds,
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
    faceoffTeam: 'home',
    ticks: 0,
    shotSerial: 0,
    lastSavedShot: -1,
  };
  placeFaceoff(state);
  return state;
}

function placeFaceoff(state: MatchState): void {
  const centre = state.faceoffTeam === 'home' ? -2 : 2;
  for (const p of state.players) {
    const dir = defendSign(p.team);
    p.x = p.role === 3 ? dir * (RINK.length / 2 - RINK.goalLine) : dir * (p.role === 0 ? 10 : 26);
    p.y = p.role === 3 ? 0 : p.role === 0 ? 0 : p.role === 1 ? -12 : 12;
    p.vx = 0;
    p.vy = 0;
    p.turbo = 1;
  }
  const taker = state.players.find((p) => p.team === state.faceoffTeam && p.role === 0)!;
  taker.x = centre;
  state.puck.x = centre;
  state.puck.y = 0;
  state.puck.vx = 0;
  state.puck.vy = 0;
  state.puck.state = 'LOOSE';
  state.puck.carrier = null;
  state.puck.shotActive = false;
  state.puck.postCooldown = 0;
  state.sinceAction = 0;
  emit(state, { kind: 'faceoff', team: state.faceoffTeam, detail: `period ${state.period}` });
}

function faceoffWinner(state: MatchState): void {
  const taker = state.players.find((p) => p.team === state.faceoffTeam && p.role === 0)!;
  const rival = state.players.find((p) => p.team === otherTeam(state.faceoffTeam) && p.role === 0)!;
  const win = roll(state) < 0.5;
  const winner = win ? taker : rival;
  state.stats.faceoffsWon[winner.team] += 1;
  state.puck.state = 'CARRIED';
  state.puck.carrier = winner.id;
  state.puck.lastTouch = winner.team;
  state.puck.x = winner.x;
  state.puck.y = winner.y;
  state.sinceAction = 0;
  state.phase = 'PLAY';
}

/** Humans keep their supplied input; every unclaimed team gets a CPU intent. */
export function mergedInput(state: MatchState, input: InputFrame): InputFrame {
  const frame: InputFrame = {
    move: { ...input.move },
    pass: input.pass,
    shoot: input.shoot,
    check: input.check,
    turbo: input.turbo,
  };
  for (const team of ['home', 'away'] as const) {
    if (state.cfg.humans.includes(team)) continue;
    const cpu = cpuInput(state, team, team === 'home' ? state.cfg.homeCpu : state.cfg.awayCpu);
    for (const [id, v] of Object.entries(cpu.move)) frame.move[id] = v;
    if (cpu.pass) frame.pass = team;
    if (cpu.shoot) frame.shoot = team;
    if (cpu.check) frame.check = team;
    if (cpu.turbo) frame.turbo = team;
  }
  return frame;
}

function moveSkaters(state: MatchState, input: InputFrame): void {
  for (const p of state.players) {
    if (p.cooldown > 0) p.cooldown = Math.max(0, p.cooldown - TICK);
    if (p.penaltyBox > 0) {
      p.penaltyBox = Math.max(0, p.penaltyBox - TICK);
      continue;
    }
    const move = input.move[p.id] ?? { x: 0, y: 0 };
    const mag = Math.min(1, length(move.x, move.y));
    const dir = unit(move.x, move.y);
    const speed = SPEED * (input.turbo === p.team && p.turbo > 0 ? TURBO_MULT : 1);
    const blend = mag > 0 ? 0.28 : 0.2;
    p.vx += (dir.x * speed - p.vx) * blend;
    p.vy += (dir.y * speed - p.vy) * blend;
    p.x += p.vx * TICK;
    p.y += p.vy * TICK;
    confineSkater(p);
    if (input.turbo === p.team && mag > 0) {
      p.turbo = Math.max(0, p.turbo - TICK / 4);
      if (state.ticks % 30 === 0) emit(state, { kind: 'turbo', team: p.team, player: p.id });
    } else {
      p.turbo = Math.min(1, p.turbo + TICK / 8);
    }
  }
  for (let i = 0; i < state.players.length; i++) {
    for (let j = i + 1; j < state.players.length; j++)
      separate(state.players[i]!, state.players[j]!);
  }
}

function phaseTimer(state: MatchState, next: () => void): void {
  state.phaseDelay -= TICK;
  if (state.phaseDelay > 0) return;
  state.phaseDelay = 0;
  next();
}

function resumeFaceoff(state: MatchState): void {
  if (state.clock <= TICK) {
    state.clock = 0;
    state.phase = 'PERIOD_END';
    state.phaseDelay = CELEBRATION_SECONDS;
    return;
  }
  state.phase = 'FACEOFF';
  state.phaseDelay = FACEOFF_SECONDS;
  placeFaceoff(state);
}

function endPeriod(state: MatchState): void {
  state.stats.periodLengths.push(state.cfg.periodSeconds);
  emit(state, { kind: 'period_end', detail: `period ${state.period}` });
  if (state.period >= state.cfg.periods || state.period >= PERIODS) {
    state.phase = 'MATCH_END';
    const h = state.stats.goals.home;
    const a = state.stats.goals.away;
    state.winner = h === a ? null : h > a ? 'home' : 'away';
    state.endReason = h === a ? 'TIE' : 'SCORE';
    emit(state, { kind: 'match_end', detail: `${h}-${a}` });
    return;
  }
  state.period += 1;
  state.clock = state.cfg.periodSeconds;
  state.stats.periodPlayTicks.push(0);
  state.phaseDelay = FACEOFF_SECONDS;
  state.phase = 'FACEOFF';
  state.faceoffTeam = state.period % 2 === 0 ? 'away' : 'home';
  placeFaceoff(state);
}

/** Advance exactly one fixed tick. Same state + input -> same next state. */
export function step(state: MatchState, input: InputFrame = EMPTY_INPUT): MatchState {
  if (state.phase === 'MATCH_END') return state;
  const frame = mergedInput(state, input);
  state.ticks += 1;
  state.time += TICK;
  state.sinceAction += TICK;

  if (state.phase === 'FACEOFF') {
    phaseTimer(state, () => faceoffWinner(state));
    return state;
  }
  if (state.phase === 'GOAL' || state.phase === 'PENALTY') {
    phaseTimer(state, () => resumeFaceoff(state));
    return state;
  }
  if (state.phase === 'PERIOD_END') {
    phaseTimer(state, () => endPeriod(state));
    return state;
  }

  moveSkaters(state, frame);
  state.stats.periodPlayTicks[state.period - 1] =
    (state.stats.periodPlayTicks[state.period - 1] ?? 0) + 1;
  const carrier = state.puck.carrier
    ? state.players.find((p) => p.id === state.puck.carrier)
    : undefined;
  if (carrier && frame.shoot === carrier.team) shoot(state, carrier, frame.turbo === carrier.team);
  else if (carrier && frame.pass === carrier.team) passPuck(state, carrier);
  if (frame.check) {
    const checker = state.players.find(
      (p) => p.team === frame.check && p.role < 3 && p.penaltyBox <= 0 && p.cooldown <= 0,
    );
    if (checker) checkBody(state, checker);
  }
  advancePuck(state);
  state.puck.postCooldown = Math.max(0, state.puck.postCooldown - TICK);
  if (state.endReason === 'CARNAGE') return state;

  // Stall guard: if nobody touches the puck for 10 s, drop a fresh face-off.
  // placeFaceoff resets sinceAction, so the next stall window starts clean.
  if (state.sinceAction >= 10) {
    state.phaseDelay = FACEOFF_SECONDS;
    state.phase = 'FACEOFF';
    placeFaceoff(state);
    return state;
  }
  state.clock -= TICK;
  if (state.clock <= 0) {
    state.clock = 0;
    state.phase = 'PERIOD_END';
    state.phaseDelay = CELEBRATION_SECONDS;
  }
  return state;
}
