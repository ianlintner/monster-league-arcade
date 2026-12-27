/**
 * How long a match takes: four to six minutes whatever the players do or skip, while every
 * period keeps its sixty seconds on the clock.
 *
 * - Too short? Breaks can be skipped and a quiet match has no stoppages. The next period then
 *   opens with a rush: the puck is live and goals count, but the clock waits until it is due.
 *   Skipped waiting is played, not lost.
 * - Too long? Goals, penalties and whistles only get the time the rest of the match does not
 *   need, and part of that is set aside for the ones still to come. While there is plenty they
 *   take their full length; in a goal feast they get short, and never more than what is left.
 */
import {
  BREAK_GUARD_SECONDS,
  DEFAULT_PERIOD_SECONDS,
  FACEOFF_SECONDS,
  MATCH_MAX_SECONDS,
  MATCH_MIN_SECONDS,
  PERIOD_BREAK_SECONDS,
  PERIODS,
} from './types';
import type { MatchState } from './types';

/** Kept free at both ends, so rounding to whole ticks can never break the promise. */
const CUSHION_SECONDS = 1;
/** Set aside per second of hockey still to play: about a second for every goal that could fit. */
const RESERVE_PER_PLAY_SECOND = 0.37;
/** With less than this left beside the reserve, stoppages start to shrink... */
const RELAXED_SECONDS = 25;
/** ...down to this share of their length: half a second of GOAL! and half a second to line up. */
const SHORTEST_SHARE = 0.11;

/** A period at its shortest: opening face-off, the clock, and a break skipped at once. */
const SHORTEST_PERIOD_SECONDS = FACEOFF_SECONDS + DEFAULT_PERIOD_SECONDS + BREAK_GUARD_SECONDS;
/** What three of those lack to the shortest match, shared by the later periods' openings. */
export const LONGEST_RUSH_SECONDS =
  (MATCH_MIN_SECONDS + CUSHION_SECONDS - PERIODS * SHORTEST_PERIOD_SECONDS) / (PERIODS - 1);

/** The second of the match in which the clock of `period` is due to start. */
const clockDue = (period: number): number =>
  (period - 1) * (SHORTEST_PERIOD_SECONDS + LONGEST_RUSH_SECONDS) + FACEOFF_SECONDS;

/** The promise is about full matches; a short one (tests, probes) has no rush and no budget. */
const isFullMatch = ({ cfg }: MatchState): boolean =>
  cfg.periods === PERIODS && cfg.periodSeconds === DEFAULT_PERIOD_SECONDS;

/** Seconds until this period's clock may start; 0 once it runs. */
export function clockWait(state: MatchState): number {
  if (!isFullMatch(state) || state.playTicks > 0) return 0;
  return Math.max(0, clockDue(state.period) - state.time);
}

/** True while play is live, or about to be, and the clock still waits. */
export function isOpeningRush(state: MatchState): boolean {
  const lineUp = state.phase === 'FACEOFF' ? state.phaseDelay : 0;
  return clockWait(state) - lineUp > 0.5;
}

/** When the match ends if nothing interrupts it any more and nobody skips a break. */
function undisturbedEnd(state: MatchState): number {
  let at = state.time + clockWait(state) + state.clock;
  for (let period = state.period + 1; period <= PERIODS; period++) {
    const faceoffOver = at + PERIOD_BREAK_SECONDS + FACEOFF_SECONDS;
    at = Math.max(faceoffOver, clockDue(period)) + DEFAULT_PERIOD_SECONDS;
  }
  return at + PERIOD_BREAK_SECONDS;
}

/** How long a goal, penalty or whistle may stop play: `seconds`, or less in a late match. */
export function stoppageSeconds(state: MatchState, seconds: number): number {
  if (!isFullMatch(state)) return seconds;
  const spare = Math.max(0, MATCH_MAX_SECONDS - CUSHION_SECONDS - undisturbedEnd(state));
  const playLeft = state.clock + (PERIODS - state.period) * DEFAULT_PERIOD_SECONDS;
  const free = spare - playLeft * RESERVE_PER_PLAY_SECOND;
  const share = Math.min(1, Math.max(SHORTEST_SHARE, free / RELAXED_SECONDS));
  return Math.min(spare, seconds * share);
}

/**
 * A break can be skipped once it has been up long enough to read, which also keeps a shot
 * that is already on its way at the horn from skipping it by accident.
 */
export function canSkipBreak(state: MatchState): boolean {
  return (
    state.phase === 'PERIOD_END' && PERIOD_BREAK_SECONDS - state.phaseDelay >= BREAK_GUARD_SECONDS
  );
}

/** End the current break now, if it may be skipped yet. */
export function skipBreak(state: MatchState): void {
  if (canSkipBreak(state)) state.phaseDelay = 0;
}
