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

  /** A field goal is on its way. */
  function kicking(options: Parameters<typeof startMatch>[0] = {}): void {
    match = startMatch(options);
    match.asked();
    Object.assign(match.scene.session, { down: 4, los: 88, yardsToGo: 5 });
    match.scene.live = null;
    match.choose('FIELD_GOAL');
    match.snap();
    match.hold('C');
    match.hold('C', false);
    match.until(() => match.scene.mode === 'BANNER');
    for (let i = 0; i < 24; i++) match.frame();
  }

  it('does not cheer for a kick of the old one', () => {
    const heard: string[] = [];
    const write = (id: string): void => void heard.push(id);
    kicking({ audio: { playBgm: () => {}, playSfx: write, playVoice: write } });
    restart();
    match.until(() => match.ui.choosing);
    expect(heard.join(' ')).not.toMatch(/crowd|whistle|its-good/);
  });

  it('gives its own kick-off the whole banner, whatever was pressed to get on before', () => {
    const framesToTheCards = (hurried: boolean): number => {
      kicking();
      if (hurried) match.tap('A');
      restart();
      let frames = 0;
      match.until(
        () => match.ui.choosing,
        () => frames++,
      );
      return frames;
    };
    const patient = framesToTheCards(false);
    match.end();
    expect(framesToTheCards(true)).toBe(patient);
  });

  it('writes nothing over the field that belongs to the old one', () => {
    match = startMatch();
    match.choose('INSIDE_GORE_RUN');
    match.snap();
    match.until(() => match.scene.mode === 'BANNER');
    match.frame();
    const { show } = match.scene as unknown as { show: { labels: readonly { text: string }[] } };
    const written = (): string => show.labels.map(({ text }) => text).join(' ');
    const old = written();
    expect(old).not.toBe('');
    restart();
    match.frame();
    match.frame();
    expect(written()).not.toContain(old);
  });
});
