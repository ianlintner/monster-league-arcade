/** Every kick is seen to its end: nobody presses it away, and the computer's tries are kicked too. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

/** The ball is beyond the far goal line, or has been caught or has landed. */
const arrived = (): boolean => match.stage.ball.how !== 'flying' || match.stage.ball.w > 121;

describe('a kick on the stage', () => {
  it('flies to its end, however early somebody wants to go on', () => {
    match = startMatch();
    match.asked();
    Object.assign(match.scene.session, { down: 4, los: 88, yardsToGo: 5 });
    match.scene.live = null;
    match.choose('FIELD_GOAL');
    match.snap();
    match.hold('C');
    match.hold('C', false);
    match.until(() => match.scene.mode === 'BANNER');
    for (let i = 0; i < 24; i++) match.frame();
    expect(arrived(), 'still on its way').toBe(false);
    match.tap('A');
    expect(match.scene.mode).toBe('BANNER');
    let there = false;
    match.until(
      () => match.scene.mode !== 'BANNER',
      () => (there ||= match.scene.mode === 'BANNER' && arrived()),
      3,
    );
    expect(there, 'seen before the match went on').toBe(true);
  });

  it('is shown for the try of the computer as well, which asks nobody', () => {
    match = startMatch();
    match.scene.session.possession = 'away';
    match.choose('BONE_CRUSH_BASE');
    match.until(() => match.scene.mode === 'LIVE');
    Object.assign(match.scene.live!.carrier, { x: 200, y: 0 });
    match.until(() => match.scene.mode === 'BANNER');
    let flew = false;
    let offered = false;
    match.until(
      () => match.scene.mode === 'PICK' && match.ui.choosing,
      () => {
        flew ||= match.stage.ball.how === 'flying';
        offered ||= match.ui.hud.shown.includes('KICK');
      },
    );
    expect(flew, 'a ball in the air').toBe(true);
    expect(offered, 'cards for a choice that is not ours').toBe(false);
    // these dice miss, and the board says what the rules say
    const good = /GOOD/.test(match.scene.bannerText);
    expect(match.scene.session.score.away).toBe(good ? 7 : 6);
  });
});
