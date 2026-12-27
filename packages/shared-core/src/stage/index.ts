/**
 * The stage: how a match is seen. One pixel grid, a ground in mild perspective drawn line by line,
 * a camera behind the action, and actors, light and weather on the same grid.
 *
 * Everything in here is plain maths on pixel arrays, without Phaser and without a sport. Football
 * and hockey bring their own ground, props and players.
 */
export * from './colour9';
export * from './pixelGrid';
export * from './groundView';
export * from './groundPicture';
export * from './groundBrush';
export * from './groundLight';
export * from './groundPaint';
export * from './floor';
export * from './followCamera';
export * from './lightMap';
export * from './sprites';
export * from './pose';
export * from './standIns';
export * from './characterSheet';
export * from './mover';
export * from './picture';
export * from './darkness';
export * from './smallText';
export * from './badges';
export * from './particles';
export * from './impact';
export * from './burst';
export * from './standInHud';
export * from './stage';
export * from './stageScreen';
export * from './stageHandle';
export * from './props';
export * from './walls';
export * from './crowd';
/** The old look keeps some spots in its own screen pixels; this takes them back to the field. */
export { unprojectFromScreen as unprojectOldScreen } from '../math/projection25d';
export * from './oldCast';
export * from './loadPixels';
