/**
 * How long the pauses of a match are. A small play is over in a second, a big one gets a banner, and
 * no whistle is more than two seconds away from the next play call.
 */
import type { Banner } from '@monster-league/shared-core/ui16';

/** Seconds from the whistle to the cards after a play without a banner. */
export const SMALL = 0.95;
/** The same when the quarter ends with that play: the banner that says so comes right after it. */
export const LAST_PLAY = 0.5;
/** Nothing is skipped by a thumb that is still busy with the play. */
export const BUSY = 0.3;
/** A kick that somebody wants to hurry past is still seen for so long once it is down. */
export const SEEN = 0.35;
/** Our coach decides for us when so many seconds are left: the other team must not be fined for it. */
export const LAST_CALL = 3;

/** Seconds each kind of banner stands still. Its way in and out comes on top. */
const HOLD = { touchdown: 1.35, goal: 1.15, fumble: 1.1, casualty: 1.15, penalty: 1.05 } as const;

/** The same after a try for the extra point: everybody has just seen how it ended. */
export const TRY_HOLD = 0.7;

export const paced = (news: Banner): Banner => ({
  ...news,
  hold: news.hold ?? HOLD[news.kind as keyof typeof HOLD] ?? 0.9,
});
