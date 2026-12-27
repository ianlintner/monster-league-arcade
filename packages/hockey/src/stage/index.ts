/**
 * A hockey match on the stage. Loaded only when the page asks for the new look, so the default look
 * carries none of it. No Phaser in here: the engine and the stage are all it takes.
 */
import type { StartOnStage } from '@monster-league/shared-core/stage';
import { DEFAULT_CONFIG } from '../sim/config';
import { HockeyGame, type HockeyGameOptions } from './hockeyGame';
import { loadHockeyArt } from './loadArt';

/** Fetch what the match needs. Only the start touches anything that another match may be using. */
export async function loadHockeyStage(options: HockeyGameOptions): Promise<StartOnStage> {
  const { homeFaction, awayFaction } = { ...DEFAULT_CONFIG, ...options.config };
  const art = await loadHockeyArt(homeFaction, awayFaction);
  return (place) => {
    const game = new HockeyGame(place, art, options);
    return () => game.stop();
  };
}
