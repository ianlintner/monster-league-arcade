/** Pure hockey sim contract. No Phaser, no DOM; all state is plain data. */
import type { FactionId } from '@monster-league/shared-core';

export type TeamId = 'home' | 'away';
export type CpuLevel = 'easy' | 'normal' | 'nasty';
export type Phase = 'FACEOFF' | 'PLAY' | 'GOAL' | 'PENALTY' | 'PERIOD_END' | 'MATCH_END';
export const TEAMS: readonly TeamId[] = ['home', 'away'];
export const CPU_LEVELS: readonly CpuLevel[] = ['easy', 'normal', 'nasty'];

/** Rink is 200 x 90 feet: x is goal-to-goal, y is board-to-board. */
export const RINK = {
  length: 200,
  width: 90,
  goalLine: 10,
  creaseRadius: 12,
  netHalfWidth: 4,
  puckRadius: 1.5,
  playerRadius: 2.2,
} as const;

export const TICK = 1 / 60;
/** Whole ticks in a period of `seconds`; the clock is derived from these, never summed. */
export function periodTicks(seconds: number): number {
  return Math.round(seconds / TICK);
}
export const DEFAULT_PERIOD_SECONDS = 60;
export const PERIODS = 3;
/** Full match: 3 x 60s clock plus stoppages, face-offs and banners, 4-6 minutes (see `pace.ts`). */
export const FACEOFF_SECONDS = 5;
export const CELEBRATION_SECONDS = 4.5;
/** Banner between periods and at the final horn. SHOOT can end it once the guard is over. */
export const PERIOD_BREAK_SECONDS = 11;
export const BREAK_GUARD_SECONDS = 2;
export const PENALTY_STOP_SECONDS = 3;
export const PENALTY_SECONDS = 4;
export const STALL_LIMIT_SECONDS = 10;
export const CARNAGE_LIMIT = 6;
export const PENALTY_BOX_SECONDS = 20;
export const SHOOTOUT_ROUNDS = 3;
/** Simulated seconds (clock + every stoppage) a 3 x 60s match must land inside. */
export const MATCH_MIN_SECONDS = 240;
export const MATCH_MAX_SECONDS = 360;

export interface Vec {
  x: number;
  y: number;
}

export interface Skater extends Vec {
  id: string;
  team: TeamId;
  /** 0-2 forwards, 3 goalie. */
  role: number;
  vx: number;
  vy: number;
  /** Remaining check cooldown / stun seconds. */
  cooldown: number;
  penaltyBox: number;
  turbo: number;
  /** Current lateral aim error in feet (CPU skill and human jitter set this). */
  aimOffset: number;
}

export type PuckState = 'LOOSE' | 'CARRIED';

export interface Puck extends Vec {
  vx: number;
  vy: number;
  state: PuckState;
  carrier: string | null;
  /** True only while the loose puck is the continuation of a shot (save bookkeeping). */
  shotActive: boolean;
  /** Seconds before another post ricochet can fire (prevents 60 Hz post spam). */
  postCooldown: number;
  /** Who passed or shot it last, and for how many seconds they cannot take it back. */
  releasedBy: string | null;
  releaseCooldown: number;
  /** Team that last touched the puck; used for possession stats. */
  lastTouch: TeamId | null;
  /** Increments once per shot; prevents multiple saves from one shot. */
  shotId: number;
}

export type EventKind =
  | 'faceoff'
  | 'pass'
  | 'shot'
  | 'save'
  | 'post'
  | 'goal'
  | 'check'
  | 'penalty'
  | 'period_end'
  | 'match_end'
  | 'board_rebound'
  | 'shootout'
  | 'turbo';

export interface SimEvent {
  kind: EventKind;
  /** Simulation time in seconds (not wall time). */
  at: number;
  team?: TeamId;
  player?: string;
  detail?: string;
}

export interface MatchConfig {
  seed: number;
  periodSeconds: number;
  periods: number;
  homeFaction: FactionId;
  awayFaction: FactionId;
  /** Human-controlled teams; everyone else is CPU. */
  humans: TeamId[];
  homeCpu: CpuLevel;
  awayCpu: CpuLevel;
}

/** Edge-triggered commands for one tick. Every field is keyed or listed by skater id
 *  so two humans — on the same team or opposing teams — never overwrite each other,
 *  and a CPU order can only ever name a skater of its own team. */
export interface InputFrame {
  /** Movement vector per skater id, magnitude 0..1. */
  move: Record<string, Vec>;
  /** Skater ids ordered to pass this tick. */
  pass?: string[];
  /** Skater ids ordered to shoot this tick. */
  shoot?: string[];
  /** Skater ids ordered to body check this tick. */
  check?: string[];
  /** Skater ids holding turbo this tick. */
  turbo?: string[];
}

export interface Stats {
  /** Goals in the three periods. A shootout has its own tally: `MatchState.shootout`. */
  goals: Record<TeamId, number>;
  /** Shots in the three periods. Every goal is one, also when the puck was carried in. */
  shots: Record<TeamId, number>;
  saves: Record<TeamId, number>;
  /** Ticks of puck possession by team (loose time excluded). */
  possessionTicks: Record<TeamId, number>;
  /** PLAY ticks per team (both teams play every tick); loose time included, so shares sum to 100. */
  playTicks: Record<TeamId, number>;
  faceoffsWon: Record<TeamId, number>;
  checks: Record<TeamId, number>;
  penalties: Record<TeamId, number>;
  /** Configured seconds of play per completed period. */
  periodLengths: number[];
  /** PLAY ticks on the clock per period (an opening rush is off it); catches clock regressions. */
  periodPlayTicks: number[];
}

export interface MatchState {
  cfg: MatchConfig;
  rngState: number;
  time: number;
  phase: Phase;
  period: number;
  /** Seconds left in the current period (counts down while PLAY). */
  clock: number;
  /** PLAY ticks on the clock in the current period; the clock is derived from this. */
  playTicks: number;
  players: Skater[];
  puck: Puck;
  stats: Stats;
  events: SimEvent[];
  winner: TeamId | null;
  endReason: 'SCORE' | 'TIE' | 'CARNAGE' | 'SHOOTOUT' | null;
  /** Seconds of live play since the puck last moved, was carried, shot, checked or stripped. */
  sinceAction: number;
  /** Countdown for FACEOFF / GOAL / PENALTY / PERIOD_END stoppages. */
  phaseDelay: number;
  /** What happens when the GOAL / PENALTY stoppage expires. */
  afterStoppage: 'FACEOFF' | 'PERIOD_END';
  /** Which team starts the next face-off (the team that was scored on). */
  faceoffTeam: TeamId;
  /** Number of ticks processed; deterministic replay fingerprint. */
  ticks: number;
  /** Monotonic shot counter for one-save-per-shot bookkeeping. */
  shotSerial: number;
  lastSavedShot: number;
  /** Team that ran out of penalty rope last (carnage), set when the match ends. */
  fatigueTeam: TeamId | null;
  /** Short tie-breaker, decided on the tick the final horn ends. Never part of `stats`. */
  shootout: {
    home: number;
    away: number;
    rounds: Array<{ team: TeamId; scored: boolean }>;
  } | null;
}

export function otherTeam(team: TeamId): TeamId {
  return team === 'home' ? 'away' : 'home';
}

export function makeStats(): Stats {
  return {
    goals: { home: 0, away: 0 },
    shots: { home: 0, away: 0 },
    saves: { home: 0, away: 0 },
    possessionTicks: { home: 0, away: 0 },
    playTicks: { home: 0, away: 0 },
    faceoffsWon: { home: 0, away: 0 },
    checks: { home: 0, away: 0 },
    penalties: { home: 0, away: 0 },
    periodLengths: [],
    periodPlayTicks: [0],
  };
}

export const EMPTY_INPUT: InputFrame = { move: {} };
