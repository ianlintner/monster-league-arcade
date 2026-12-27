/**
 * A football match on the stage. Loaded only when the page asks for the new look, so the default
 * look carries none of it.
 */
import * as Phaser from 'phaser';
import type { StartOnStage } from '@monster-league/shared-core/stage';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import { normalizeSetup } from '../scenes/matchSetup';
import { loadFootballArt } from './loadArt';
import { StageScene } from './stageScene';

/** Fetch what the match needs. Only the start touches anything that another match may be using. */
export async function loadFootballStage(options: MatchOptions): Promise<StartOnStage> {
  const art = await loadFootballArt(normalizeSetup(options.setup));
  return (place) => {
    prepareMatch(options);
    StageScene.place = place;
    StageScene.art = art;
    // Phaser runs the match but draws nothing: its own canvas is one pixel and never joins the page.
    const game = new Phaser.Game({
      type: Phaser.CANVAS,
      parent: null,
      width: 1,
      height: 1,
      audio: { noAudio: true },
      banner: false,
      scale: { mode: Phaser.Scale.NONE },
      scene: StageScene,
    });
    return () => game.destroy(true);
  };
}
