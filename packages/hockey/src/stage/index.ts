/**
 * Boot a hockey match on the stage. Loaded only when the page asks for the new look, so the default
 * look carries none of it. No Phaser in here: the engine and the stage are all it takes.
 */
import type { StagePlace } from '@monster-league/shared-core/stage';
import { DEFAULT_CONFIG } from '../sim/config';
import { HockeyGame, type HockeyGameOptions } from './hockeyGame';
import { loadHockeyArt } from './loadArt';

export type { HockeyGame, HockeyGameOptions };

export async function bootHockeyStage(
  place: StagePlace,
  options: HockeyGameOptions,
): Promise<HockeyGame> {
  const { homeFaction, awayFaction } = { ...DEFAULT_CONFIG, ...options.config };
  return new HockeyGame(place, await loadHockeyArt(homeFaction, awayFaction), options);
}
