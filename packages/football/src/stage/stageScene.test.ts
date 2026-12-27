import { afterEach, describe, expect, it, vi } from 'vitest';
import { receiverBadges } from './receivers';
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

describe('a pass on the stage', () => {
  it.each([
    ['A', 'home-WR/TE'],
    ['B', 'home-RB2/WR'],
    ['C', 'home-RB1'],
  ] as const)('flies to the receiver under the letter %s', (letter, id) => {
    match = startMatch();
    const { scene, stage, tap } = match;
    for (const button of ['C', 'C', 'C'] as const) tap(button);
    expect(scene.windowsOpen).toBe(true);
    expect(receiverBadges(scene).get(id)).toBe(letter);

    tap(letter);
    const receiver = scene.live!.actors.find((actor) => actor.id === id)!;
    const { toX, toY } = scene.ballFlight!;
    // He took one more step in the tick of the throw.
    expect(Math.hypot(toX - receiver.x, toY - receiver.y)).toBeLessThan(0.3);
    expect([...receiverBadges(scene)]).toEqual([[id, letter]]);
    let last = { ...stage.ball };
    match.until(
      () => !scene.ballFlight,
      () => {
        if (stage.ball.how === 'flying') last = { ...stage.ball };
      },
    );
    const waiting = stage.players.find((player) => player.id === id)!;
    expect(Math.hypot(last.u - waiting.u, last.w - waiting.w)).toBeLessThan(1.5);
    expect(scene.session.lastResult!.kind).toMatch(/^(PASS_|INTERCEPTION)/);
  });
});
