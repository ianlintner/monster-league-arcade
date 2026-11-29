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
  /** Accumulated by the scene from every snap; owned by the bowl page. */
  tally: MvpTally;
  /** Records the result and returns to the bracket. */
  onComplete: (result: BowlMatchCompletion) => void;
  /** Leaves the match without recording (abandon). */
  onAbandon: () => void;
}
