/** Public entry point for the playable frozen-crypt hockey rink. */
export * from './scene/camera';
export * from './scene/hockeyAudio';
export * from './scene/hockeyEffects';
export { createHockeyInput } from './scene/inputModel';
export * from './scene/rinkArt';
export * from './scene/RinkScene';
export * from './ui/hockeySetup';
export * from './ui/hockeyScreens';

export const GAME_TITLE = 'Monster League Hockey';
/** Kept for older callers; the scene now renders at VIEW (960x540) and fits. */
export const CANVAS_WIDTH = 960;
export const CANVAS_HEIGHT = 540;
