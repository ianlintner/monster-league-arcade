/**
 * L6 handoff seam between the football scene and the page that owns the bowl.
 *
 * The scene never touches localStorage or bracket state: it accumulates the MVP
 * tally during play and reports the final score through these callbacks. The
 * static `MatchScene.bowl` slot is set once by `bootFootball`, mirroring the
 * existing static-config pattern (no new globals).
 */
import type { BowlMatchResult, MvpTally } from './bowlRun';

export interface BowlMatchCompletion extends BowlMatchResult {
  tally: MvpTally;
}

export interface BowlHandoff {
  slot: BowlMatchResult['slot'];
  /**
   * Starts EMPTY for each match: the scene accumulates only this match's delta.
   * The page owns the run's accumulated total and merges the reported delta once.
   */
  tally: MvpTally;
  /** Records the result and returns to the bracket. */
  onComplete: (result: BowlMatchCompletion) => void;
  /** Set by `claimBowlCompletion`; guards the button + key double-fire. */
  reported?: boolean;
}

/**
 * Returns true only for the first caller. The result card's button click and the
 * A/START/C keyboard edge can both fire before teardown, but a match reports once.
 */
export function claimBowlCompletion(bowl: BowlHandoff): boolean {
  if (bowl.reported) return false;
  bowl.reported = true;
  return true;
}
