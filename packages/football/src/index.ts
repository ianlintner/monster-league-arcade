import * as Phaser from 'phaser';
import { HALLOWEEN_MIDNIGHT_PALETTE as P, type InputManager } from '@monster-league/shared-core';
import { MatchScene, CANVAS_WIDTH, CANVAS_HEIGHT } from './scenes/MatchScene';
import { normalizeSetup, type MatchSetup } from './scenes/matchSetup';
import type { AudioSink } from './scenes/matchAudio';
import type { BowlHandoff } from './modes/bowlHandoff';

export const GAME_TITLE = 'Halloween Monster League Football';
export { CANVAS_WIDTH, CANVAS_HEIGHT, MatchScene };

export * from './sim/index';
export * from './field/index';
export * from './ai/AICoach';
export * from './modes/MonsterBowl';
export * from './modes/bowlRun';
export * from './modes/bowlStorage';
export * from './modes/bowlHandoff';
export * from './ui/hud';
export * from './ui/setupScreen';
export * from './ui/bracketScreen';

export type { AudioSink } from './scenes/matchAudio';
export { cuesForPlayResult, cuesForNasty, MatchAudio } from './scenes/matchAudio';
export {
  DEFAULT_SETUP,
  isArenaId,
  isFactionId,
  normalizeSetup,
  setupFromSearch,
  toSimFaction,
} from './scenes/matchSetup';
export type {
  ArenaId,
  FactionId,
  MatchDifficulty,
  MatchSetup,
  PlayerCount,
} from './scenes/matchSetup';

export function bootFootball(
  parent: HTMLElement,
  opts?: {
    production?: boolean;
    audio?: AudioSink;
    input?: InputManager;
    setup?: MatchSetup;
    /** L6: page-owned Monster Bowl callbacks; null keeps exhibition behavior. */
    bowl?: BowlHandoff | null;
  },
): Phaser.Game {
  MatchScene.isProduction = opts?.production ?? false;
  MatchScene.audioSink = opts?.audio ?? null;
  MatchScene.bowl = opts?.bowl ?? null;
  // Optional page-owned manager: on-screen touch buttons drive the very same
  // instance the scene polls. Null keeps the scene self-contained in tests.
  MatchScene.inputOverride = opts?.input ?? null;
  // Normalised at the single boot boundary: a bad setup object can never reach
  // the roster, sprite or hazard layers. No setup = today's defaults.
  MatchScene.setup = normalizeSetup(opts?.setup);
  return new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    width: CANVAS_WIDTH,
    height: CANVAS_HEIGHT,
    backgroundColor: P.VOID_BLACK,
    pixelArt: true,
    // All match audio goes through the page's single shared `AudioManager`; Phaser's
    // own sound manager would create a second AudioContext before any user gesture.
    audio: { noAudio: true },
    scale: { mode: Phaser.Scale.NONE },
    scene: MatchScene,
  });
}
