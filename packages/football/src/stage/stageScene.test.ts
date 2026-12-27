import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

let match: PlayedMatch;
afterEach(() => match.end());

/** Let the clock of a quarter run out in a moment. */
function runOut(quarter: number, seconds = 0.2): void {
  Object.assign(match.scene.session, { quarter, clock: seconds, clockRunning: true });
}

/** Where the match can be when time runs out. */
const MOMENTS = {
  'in your huddle': () => {},
  'in their huddle': () => {
    match.scene.session.possession = 'away';
    match.frame();
  },
  'before the snap': () => match.tap('A'),
  'during a play': () => {
    match.tap('A');
    match.tap('C');
    expect(match.scene.mode).toBe('LIVE');
  },
} as const;

describe('a match on the stage', () => {
  for (const [moment, getThere] of Object.entries(MOMENTS)) {
    it.each([1, 2, 3])(`goes on when quarter %i ends ${moment}`, (quarter) => {
      match = startMatch();
      getThere();
      runOut(quarter);
      let breaks = 0;
      match.until(
        () => match.scene.mode === 'PICK' && match.scene.session.quarter === quarter + 1,
        () => {
          expect(match.stage.players).toHaveLength(14);
          if (/HALF TIME|END OF/.test(match.words().headline)) breaks++;
        },
      );
      // The break is announced for about three seconds.
      expect(breaks).toBeGreaterThan(150);
    });

    it(`shows the result when the match ends ${moment}`, () => {
      match = startMatch();
      getThere();
      runOut(4);
      match.until(() => match.scene.gameOver);
      for (let i = 0; i < 120; i++) {
        match.frame();
        expect(match.stage.players).toHaveLength(14);
      }
      match.tap('C');
      expect(match.scene.mode).toBe('PICK');
      expect(match.scene.session.score).toEqual({ home: 0, away: 0 });
      expect(match.stage.players).toHaveLength(14);
    });
  }
});
