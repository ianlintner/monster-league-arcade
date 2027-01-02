/** Two players with one phone: what thumbs press belongs to whoever's turn it is. */
import { afterEach, describe, it, vi } from 'vitest';
import { WINDOWS } from '../../../shared-core/src/stage/testWindows';
import { DEFAULT_SETUP } from '../scenes/matchSetup';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

/** The second player has the ball. */
function theirBall(): void {
  match = startMatch(
    { setup: { ...DEFAULT_SETUP, players: 2 } },
    { window: WINDOWS['on a sideways phone']! },
  );
  match.scene.session.possession = 'away';
  match.asked();
}

/** A thumb comes down on a spot of the picture, stays for a moment and leaves. */
function thumb(on: HTMLElement, x: number, y: number): void {
  const { css } = match.ui.game.host.grid;
  const at = { clientX: x * css, clientY: y * css, pointerId: 1, button: 0, pointerType: 'touch' };
  for (const type of ['pointerdown', 'pointerup']) {
    on.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), at));
    match.frame();
    match.frame();
  }
}

/** Tap what the interface drew for this button. */
function tapOn(id: string): void {
  const { host } = match.ui.game;
  match.until(() => host.hots.some((hot) => hot.id === id));
  const { x, y, w, h } = host.hots.find((hot) => hot.id === id)!.seen;
  thumb(host.glass, x + w / 2, y + h / 2);
}

describe('two players with one phone', () => {
  it('calls the play and hikes with the thumbs of whoever has the ball', () => {
    theirBall();
    tapOn('A');
    match.until(() => match.scene.mode === 'PRE_SNAP' && match.ui.game.pad.on);
    for (let i = 0; i < 60; i++) match.frame();
    const { pad } = match.ui.game;
    thumb(pad.pane, pad.plan.buttons.C.x, pad.plan.buttons.C.y);
    match.until(
      () => match.scene.mode === 'LIVE',
      () => {},
      3,
    );
  });

  it.each([
    [2, 3],
    [4, 1],
  ])('lets a thumb go on after quarter %i', (quarter, next) => {
    theirBall();
    Object.assign(match.scene.session, { quarter, clock: 0.1, clockRunning: true });
    match.until(() => match.ui.covers);
    tapOn('A');
    match.until(
      () => match.scene.mode === 'PICK' && match.scene.session.quarter === next,
      () => {},
      5,
    );
  });
});
