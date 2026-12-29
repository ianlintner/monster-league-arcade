/** Football in the new look. Its code and its pictures are fetched only when somebody asks for it. */
import type { AudioManager } from '@monster-league/shared-core';
import type { BowlHandoff, MatchSetup } from '@monster-league/football';
import { showOnStage } from './newLook';

export interface FootballVisit {
  readonly setup: MatchSetup;
  /** Begin at the title. Otherwise the match starts at once. */
  readonly title: boolean;
  /** The cup that the match belongs to. */
  readonly bowl: BowlHandoff | null;
  readonly audio: AudioManager;
}

/**
 * Give the new look the whole window. Returns how to leave it. `instead` is the ordinary one; it
 * gets the match that could not be shown when that is another than the visit began with.
 */
export function startVisit(
  visit: FootballVisit,
  instead: (chosen?: MatchSetup) => void,
): () => void {
  const { audio } = visit;
  let chosen: MatchSetup | undefined;
  return showOnStage({
    load: async (fail) => {
      const { loadFootballStage } = await import('@monster-league/football/stage');
      return loadFootballStage({
        ...visit,
        fail: (error, match) => {
          chosen = match;
          fail(error);
        },
        production: import.meta.env.PROD,
        sound: { on: () => !audio.getSettings().muted, turn: () => void audio.toggleMute() },
      });
    },
    instead: () => instead(chosen),
  });
}
