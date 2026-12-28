import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_SETUP } from '../scenes/matchSetup';
import type { TeamId } from '../sim/index';
import { hudLines } from './hudLines';
import { startRules, type Play } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: Play;
afterEach(() => match.end());

const lines = (touch = false) => hudLines(match.scene, DEFAULT_SETUP, touch);

describe('prompts while the receivers wait', () => {
  const words = (touch: boolean): string[] => {
    match = startRules();
    for (const button of ['C', 'C', 'C'] as const) match.tap(button);
    expect(match.scene.windowsOpen).toBe(true);
    return lines(touch).prompts.map(({ button, text }) => `${button} ${text}`.trim());
  };

  it('say which key throws to which letter', () => {
    expect(words(false)).toEqual(['THROW', 'J TO A', 'K TO B', 'L TO C']);
  });

  it('are the letters themselves on a touch screen', () => {
    expect(words(true)).toEqual(['A', 'B', 'C THROW']);
  });
});

describe('the headline', () => {
  /** Let the time of a quarter run out in the huddle. */
  const runOut = (quarter: number, change: Partial<Play['scene']['session']> = {}): void => {
    match = startRules();
    Object.assign(match.scene.session, { quarter, clock: 0.1, clockRunning: true, ...change });
    match.until(() => match.scene.mode === 'BANNER');
  };

  it('names each break and who gets the ball after half time', () => {
    runOut(1);
    expect(lines()).toMatchObject({ headline: 'END OF Q1' });
    match.end();
    runOut(2);
    expect(lines()).toMatchObject({ headline: 'HALF TIME', detail: 'STIFFS GET THE BALL' });
  });

  it('gives the final score from the winner’s side, or says that it is a tie', () => {
    runOut(4, { score: { home: 7, away: 21 } });
    expect(lines()).toMatchObject({ headline: 'FINAL', detail: 'STIFFS WIN  21 - 7' });
    match.end();
    runOut(4, { score: { home: 24, away: 10 } });
    expect(lines()).toMatchObject({ headline: 'FINAL', detail: 'REAPERS WIN  24 - 10' });
    match.end();
    // There is no overtime.
    runOut(4, { score: { home: 14, away: 14 } });
    expect(lines()).toMatchObject({ headline: 'FINAL', detail: 'A TIE  14 - 14' });
  });

  it.each([
    ['TOUCHDOWN!', 'TOUCHDOWN!', undefined],
    ['+12 YARDS', '+12 YARDS', undefined],
    ['EXTRA POINT GOOD! +1', 'EXTRA POINT GOOD!', '+1'],
    ['SACKED! · 5 Yards — Excessive Whining!', 'SACKED!', '5 Yards — Excessive Whining!'],
    [
      'REF LIQUIDATED! INTERCEPTED! · 5 Yards — Ref Bashing',
      'REF LIQUIDATED!',
      'INTERCEPTED! · 5 Yards — Ref Bashing',
    ],
    [
      '+4 YARDS · 5 Yards — Ref Bashing · 10 Yards — Unsportsmanlike Pulse!',
      '+4 YARDS',
      '5 Yards — Ref Bashing · 10 Yards — Unsportsmanlike Pulse!',
    ],
  ])('puts what a play adds, like a penalty, on the line below: %s', (text, big, small) => {
    match = startRules();
    Object.assign(match.scene, { mode: 'BANNER', bannerKind: 'NEUTRAL', bannerText: text });
    expect(lines().headline).toBe(big);
    expect(lines().detail).toBe(small);
  });

  it('explains a match that ended with too many casualties, whatever the score says', () => {
    match = startRules();
    const { scene } = match;
    Object.assign(scene.session, {
      phase: 'GAME_OVER',
      score: { home: 21, away: 0 },
      winner: 'away' as TeamId,
      forfeitLoser: 'home' as TeamId,
      endReason: 'FORFEIT_BY_CARNAGE',
    });
    match.until(() => scene.gameOver);
    expect(lines().detail).toBe('STIFFS WIN - REAPERS LOST TOO MANY MONSTERS');
  });

  it('shows the meter before a kick, because the press that snaps the ball swings it', () => {
    match = startRules();
    match.scene.session.down = 4;
    match.tap('A');
    expect(lines()).toMatchObject({ meter: { at: 0 }, prompts: [{ button: 'L' }, {}, {}] });
    match.hold('C');
    for (let i = 0; i < 20; i++) match.frame();
    expect(lines().meter!.at).toBeGreaterThan(0.1);
  });
});
