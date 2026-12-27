/**
 * Boot a football match on the stage. Loaded only when the page asks for the new look, so the
 * default look carries none of it.
 */
import * as Phaser from 'phaser';
import { MatchScene } from '../scenes/MatchScene';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import { loadFootballArt } from './loadArt';
import { StageScene, type StagePlace } from './stageScene';
import './stage.css';

export type { StageHandle, StagePlace } from './stageScene';

export async function bootFootballStage(
  place: StagePlace,
  options: MatchOptions,
): Promise<Phaser.Game> {
  prepareMatch(options);
  StageScene.place = place;
  StageScene.art = await loadFootballArt(MatchScene.setup);
  // Phaser runs the match but draws nothing: its own canvas is one pixel and never joins the page.
  return new Phaser.Game({
    type: Phaser.CANVAS,
    parent: null,
    width: 1,
    height: 1,
    audio: { noAudio: true },
    banner: false,
    scale: { mode: Phaser.Scale.NONE },
    scene: StageScene,
  });
}
