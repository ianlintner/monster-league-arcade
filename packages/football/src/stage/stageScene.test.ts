import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_COVER } from '@monster-league/shared-core/stage';
import { receiverBadges } from './receivers';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

// Every way through a match: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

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
  'while you choose the extra point': () => {
    match.tap('A');
    match.tap('C');
    score();
    match.until(() => Boolean(match.scene.patChoice));
  },
  'after their touchdown': () => {
    match.scene.session.possession = 'away';
    match.until(() => match.scene.mode === 'LIVE');
    score();
    match.until(() => match.scene.mode === 'BANNER');
  },
} as const;

/** Whoever has the ball is in the end zone. */
function score(): void {
  Object.assign(match.scene.live!.carrier, { x: 200, y: 0 });
}

type Options = NonNullable<Parameters<typeof startMatch>[0]>;
const onComplete = vi.fn();
/** A match of the Monster Bowl reports its result once, so each one gets its own handover. */
const bowlMatch = (): Options => ({ bowl: { slot: 'semi-1', tally: {}, onComplete } });
/** Both ways to play a match, and the button that answers its result. */
const MODES: Record<string, { options: () => Options; answer: 'A' | 'C' }> = {
  exhibition: { options: () => ({}), answer: 'C' },
  'Monster Bowl': { options: bowlMatch, answer: 'A' },
};

describe.each(Object.entries(MODES))('a match on the stage: %s', (mode, { options, answer }) => {
  describe.each(Object.entries(MOMENTS))('when time runs out %s', (_, getThere) => {
    it.each([1, 2, 3])('goes on after quarter %i', (quarter) => {
      match = startMatch(options());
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

    it('shows the result, and does what the player answers', () => {
      match = startMatch(options());
      getThere();
      runOut(4);
      match.until(() => match.scene.gameOver);
      const watch = (frames: number): void => {
        for (let i = 0; i < frames; i++) {
          match.frame();
          expect(match.stage.players).toHaveLength(14);
        }
      };
      watch(120);
      expect(match.words().headline).toBe('FINAL');
      onComplete.mockClear();
      match.tap(answer);
      if (mode === 'exhibition') {
        expect(match.scene.mode).toBe('PICK');
        expect(match.scene.session.score).toEqual({ home: 0, away: 0 });
      } else expect(onComplete).toHaveBeenCalledTimes(1);
      // The next match has begun, or the bracket is about to take the window.
      watch(30);
    });
  });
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

describe('a window that is folded away for a moment', () => {
  it('shows the match again when it comes back', () => {
    const room = { width: 480, height: 270, cover: NO_COVER };
    match = startMatch({}, { window: room });
    const { frame, stage } = match;
    const resize = (width: number, height: number): void => {
      Object.assign(room, { width, height });
      window.dispatchEvent(new Event('resize'));
      for (let i = 0; i < 30; i++) frame();
    };
    resize(480, 270);
    const before = { ...stage.camera };
    expect(before.w).toBeGreaterThan(5);
    for (const [width, height] of [
      [480, 0],
      [0, 270],
      [0, 0],
    ] as const) {
      resize(width, height);
      resize(480, 270);
      expect(stage.camera).toEqual(before);
    }
  });
});
