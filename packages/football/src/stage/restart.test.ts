/** RESTART from the pause menu begins a new match: nothing of the old one comes along. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

/** Our runner is in their end zone. */
function touchdown(): void {
  match = startMatch();
  match.choose('INSIDE_GORE_RUN');
  match.snap();
  Object.assign(match.scene.live!.carrier, { x: 200, y: 0 });
  match.until(() => match.scene.mode === 'BANNER');
}

function restart(): void {
  match.tap('START');
  const { items } = match.ui.hud.menuState!;
  for (let i = 0; i < items.indexOf('RESTART'); i++) {
    match.push('down');
    match.frame();
    match.push();
    match.frame();
  }
  match.tap('A');
}

describe('a restarted match', () => {
  it('asks for an opening play, whatever try was waiting to be chosen', () => {
    touchdown();
    match.until(() => Boolean(match.scene.patChoice) && match.ui.choosing);
    restart();
    match.until(() => match.ui.choosing);
    expect(match.scene.patChoice).toBeFalsy();
    expect(match.ui.hud.shown).not.toContain('KICK');
    expect(match.scene.session.score).toEqual({ home: 0, away: 0 });
  });

  it('says nothing more about the old one', () => {
    touchdown();
    const banner = (): string => (match.ui.hud.urgent ? match.heard() : '');
    match.until(() => /touchdown/i.test(banner()));
    restart();
    let said = '';
    match.until(
      () => match.ui.choosing,
      () => (said += `${banner()} `),
    );
    expect(said).not.toMatch(/touchdown/i);
  });
});
