/** Headless match runner, aggregate survey and printable report. */
import { createMatch, step } from './sim';
import type { InputFrame, MatchConfig, MatchState, TeamId } from './types';
import { TICK } from './types';

export const DEFAULT_MAX_TICKS = 60 * 60 * 12;

export interface MatchReport {
  score: Record<TeamId, number>;
  shots: Record<TeamId, number>;
  saves: Record<TeamId, number>;
  possession: Record<TeamId, number>;
  /** Share of total PLAY ticks (loose time included) spent carrying the puck. */
  possessionPct: Record<TeamId, number>;
  periodLengths: number[];
  periodPlayTicks: number[];
  winner: TeamId | null;
  endReason: MatchState['endReason'];
  ticks: number;
  /** Simulated seconds from first face-off to the final horn. */
  durationSeconds: number;
  events: MatchState['events'];
}

export interface RunOptions {
  config?: Partial<MatchConfig>;
  inputs?: (state: MatchState, tick: number) => InputFrame;
  /** Hard stop to protect against a rules regression. */
  maxTicks?: number;
}

/** Run a match to MATCH_END (or maxTicks). Errors never swallowed. */
export function runMatch(options: RunOptions = {}): MatchState {
  const limit = options.maxTicks ?? DEFAULT_MAX_TICKS;
  if (!Number.isFinite(limit) || limit <= 0)
    throw new RangeError('maxTicks must be a positive finite number');
  const cap = Math.floor(limit);
  const state = createMatch(options.config);
  while (state.phase !== 'MATCH_END' && state.ticks < cap) {
    step(state, options.inputs?.(state, state.ticks) ?? { move: {} });
  }
  if (state.phase !== 'MATCH_END') throw new Error(`Match did not finish within ${cap} ticks`);
  return state;
}

export function summarize(state: MatchState): MatchReport {
  const s = state.stats;
  const totalPlay = s.playTicks.home + s.playTicks.away;
  return {
    score: { ...s.goals },
    shots: { ...s.shots },
    saves: { ...s.saves },
    possession: { ...s.possessionTicks },
    possessionPct: {
      home: totalPlay ? Math.round((s.possessionTicks.home / totalPlay) * 1000) / 10 : 0,
      away: totalPlay ? Math.round((s.possessionTicks.away / totalPlay) * 1000) / 10 : 0,
    },
    periodLengths: [...s.periodLengths],
    periodPlayTicks: [...s.periodPlayTicks],
    winner: state.winner,
    endReason: state.endReason,
    ticks: state.ticks,
    durationSeconds: Math.round(state.ticks * TICK * 10) / 10,
    events: state.events,
  };
}

/** Human-readable scoreboard, suitable for `console.info` from a CLI or test log. */
export function formatReport(report: MatchReport): string {
  const line = (label: string, home: number, away: number) =>
    `${label.padEnd(12)} home ${String(home).padStart(4)}   away ${String(away).padStart(4)}`;
  return [
    `RESULT      ${report.winner ?? 'TIE'} (${report.endReason ?? '?'})`,
    line('score', report.score.home, report.score.away),
    line('shots', report.shots.home, report.shots.away),
    line('saves', report.saves.home, report.saves.away),
    line('possession', report.possessionPct.home, report.possessionPct.away),
    `periods     ${report.periodLengths.map((p) => `${p}s`).join(' + ')}`,
    `play ticks  ${report.periodPlayTicks.join(' + ')}`,
    `match time  ${report.durationSeconds.toFixed(1)}s`,
  ].join('\n');
}

/** Aggregate 200+ seeded CPU matches for acceptance checks. */
export function surveyMatches(
  seeds: number | number[] = 200,
  config: Partial<MatchConfig> = {},
): { runs: MatchReport[]; averageGoals: number; withoutShot: number } {
  const list = typeof seeds === 'number' ? Array.from({ length: seeds }, (_, i) => i + 1) : seeds;
  const runs = list.map((seed) => summarize(runMatch({ config: { ...config, seed } })));
  const averageGoals =
    runs.reduce((sum, r) => sum + r.score.home + r.score.away, 0) / Math.max(1, runs.length);
  return {
    runs,
    averageGoals,
    withoutShot: runs.filter((r) => r.shots.home + r.shots.away === 0).length,
  };
}
