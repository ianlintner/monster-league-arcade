/** Pure hockey sim contract. No Phaser, no DOM; all state is plain data. */
import type { FactionId } from '@monster-league/shared-core';

export type TeamId = 'home' | 'away';
export type CpuLevel = 'easy' | 'normal' | 'nasty';
export type Phase = 'FACEOFF' | 'PLAY' | 'GOAL' | 'PENALTY' | 'PERIOD_END' | 'MATCH_END';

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
export const DEFAULT_PERIOD_SECONDS = 60;
export const PERIODS = 3;
/** Full match: 3 x 60s clock plus stoppages, face-offs and banners ≈ 4-6 minutes. */
export const FACEOFF_SECONDS = 2;
export const CELEBRATION_SECONDS = 3;
export const PENALTY_SECONDS = 4;
export const STALL_LIMIT_SECONDS = 10;
export const CARNAGE_LIMIT = 5;
export const PENALTY_BOX_SECONDS = 20;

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

export interface InputFrame {
  /** Movement vector per skater id, magnitude 0..1. */
  move: Record<string, Vec>;
  /** Edge-triggered actions for each human team this tick. */
  pass?: TeamId;
  shoot?: TeamId;
  check?: TeamId;
  turbo?: TeamId;
}

export interface Stats {
  goals: Record<TeamId, number>;
  shots: Record<TeamId, number>;
  saves: Record<TeamId, number>;
  /** Ticks of puck possession by team (loose time excluded). */
  possessionTicks: Record<TeamId, number>;
  faceoffsWon: Record<TeamId, number>;
  checks: Record<TeamId, number>;
  penalties: Record<TeamId, number>;
  /** Configured seconds of play per completed period. */
  periodLengths: number[];
  /** Actual PLAY-mode ticks per period; catches clock/stoppage regressions. */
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
  players: Skater[];
  puck: Puck;
  stats: Stats;
  events: SimEvent[];
  winner: TeamId | null;
  endReason: 'SCORE' | 'TIE' | 'CARNAGE' | null;
  /** Seconds since the puck last had a carrier, shot or check (stall detector). */
  sinceAction: number;
  /** Countdown for FACEOFF / GOAL / PERIOD_END stoppages. */
  phaseDelay: number;
  /** Which team starts the next face-off (the team that was scored on). */
  faceoffTeam: TeamId;
  /** Number of ticks processed; deterministic replay fingerprint. */
  ticks: number;
  /** Monotonic shot counter for one-save-per-shot bookkeeping. */
  shotSerial: number;
  lastSavedShot: number;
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
    faceoffsWon: { home: 0, away: 0 },
    checks: { home: 0, away: 0 },
    penalties: { home: 0, away: 0 },
    periodLengths: [],
    periodPlayTicks: [0],
  };
}

export const EMPTY_INPUT: InputFrame = { move: {} };
