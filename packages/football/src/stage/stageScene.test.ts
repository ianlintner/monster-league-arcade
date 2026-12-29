import { afterEach, describe, expect, it, vi } from 'vitest';
import { FollowCamera } from '@monster-league/shared-core/stage';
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

const RUN = 'INSIDE_GORE_RUN';
const DEFENCE = 'BONE_CRUSH_BASE';

/** Where the match can be when time runs out. */
const MOMENTS = {
  'in your huddle': () => match.asked(),
  'in their huddle': () => {
    match.scene.session.possession = 'away';
    match.asked();
  },
  'before the snap': () => {
    match.choose(RUN);
    expect(match.scene.mode).toBe('PRE_SNAP');
  },
  'during a play': () => {
    match.choose(RUN);
    match.snap();
  },
  'while you choose the extra point': () => {
    match.choose(RUN);
    match.snap();
    score();
    match.until(() => Boolean(match.scene.patChoice) && match.ui.choosing);
  },
  'after their touchdown': () => {
    match.scene.session.possession = 'away';
    match.choose(DEFENCE);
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
/** Both ways to play a match. */
const MODES: Record<string, () => Options> = {
  exhibition: () => ({}),
  'Monster Bowl': bowlMatch,
};

describe.each(Object.entries(MODES))('a match on the stage: %s', (mode, options) => {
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
          if (/half time|end of/i.test(match.heard())) breaks++;
          // half time waits for the player
          if (match.ui.covers && breaks === 90) match.tap('A');
        },
      );
      // The break is announced for about a second and a half.
      expect(breaks).toBeGreaterThan(75);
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
      expect(match.heard()).toMatch(/Final score/);
      onComplete.mockClear();
      match.tap('A');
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
    match.choose('QUICK_SLANTS');
    match.snap();
    tap('C');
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

describe('the words beside the keys', () => {
  it('are known to the camera, so that nobody who drops back to throw stands behind them', () => {
    const kept = vi.spyOn(FollowCamera.prototype, 'keepAbove');
    match = startMatch();
    match.choose('QUICK_SLANTS');
    match.snap();
    expect(kept.mock.lastCall![0]).toBeGreaterThanOrEqual(20);
  });
});

describe('the edges of the ground', () => {
  it('keeps whoever runs on in front of the fences', () => {
    match = startMatch({}, { paintEvery: 0 });
    match.asked();
    Object.assign(match.scene.session, { los: 90, yardsToGo: 10 });
    match.scene.live = null;
    match.choose(RUN);
    match.snap();
    const { actors, carrier } = match.scene.live!;
    const far = actors.find((actor) => actor.id !== carrier.id)!;
    // the rules let him run thirty yards past the end line, and far out to the side
    for (let i = 0; i < 40; i++) {
      Object.assign(far, { x: 40, y: 60 });
      match.frame();
    }
    const seen = match.stage.players.find((player) => player.id === far.id)!;
    expect(seen.w).toBeLessThanOrEqual(122.5);
    expect(seen.u).toBeLessThanOrEqual(28.5);
    expect(seen.u, 'but as far out as there is room').toBeGreaterThan(26);
  });
});

describe('a window that is folded away for a moment', () => {
  it('shows the match again when it comes back', () => {
    const room = { width: 480, height: 270, dpr: 1, touch: false };
    match = startMatch({}, { window: room });
    const { frame, stage } = match;
    const resize = (width: number, height: number): void => {
      Object.assign(room, { width, height });
      window.dispatchEvent(new Event('resize'));
      for (let i = 0; i < 30; i++) frame();
    };
    resize(480, 270);
    // until the cards are up and the camera has come to rest above them
    match.asked();
    for (let i = 0; i < 240; i++) frame();
    const before = { ...stage.camera };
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

describe('what can be heard', () => {
  /** A match whose sounds are written down. */
  function listen(): string[] {
    const heard: string[] = [];
    const audio = {
      playBgm: () => {},
      playSfx: (id: string) => void heard.push(id),
      playVoice: () => {},
    };
    match = startMatch({ audio }, { paintEvery: 0 });
    return heard;
  }
  const times = (heard: readonly string[], id: string): number =>
    heard.filter((one) => one === id).length;

  it('is a throw, once', () => {
    const heard = listen();
    match.choose('QUICK_SLANTS');
    match.snap();
    for (let i = 0; i < 40; i++) match.frame();
    match.tap('C');
    match.until(() => match.scene.windowsOpen);
    expect(times(heard, 'pass-whoosh')).toBe(0);
    match.tap('B');
    match.until(() => match.scene.mode === 'BANNER' || match.scene.ballFlight === null);
    expect(times(heard, 'pass-whoosh')).toBe(1);
  });

  it('is a kick, once', () => {
    const heard = listen();
    match.choose('FIELD_GOAL');
    match.snap();
    match.hold('C');
    for (let i = 0; i < 30; i++) match.frame();
    expect(times(heard, 'kick')).toBe(0);
    match.hold('C', false);
    match.until(() => match.scene.mode === 'BANNER');
    expect(times(heard, 'kick')).toBe(1);
  });

  it('is a crowd that waits for the end of a kick, however early the match knows it', () => {
    const heard = listen();
    match.asked();
    Object.assign(match.scene.session, { down: 4, los: 88, yardsToGo: 5 });
    match.scene.live = null;
    match.choose('FIELD_GOAL');
    match.snap();
    match.hold('C');
    match.hold('C', false);
    match.until(() => match.scene.mode === 'BANNER');
    match.frame();
    expect(heard).toContain('kick');
    const verdict = /crowd|whistle/;
    expect(heard.join(' ')).not.toMatch(verdict);
    match.until(() => match.stage.ball.how !== 'flying' || match.stage.ball.w > 121);
    match.frame();
    expect(heard.join(' ')).toMatch(verdict);
  });

  it('is a kick for the extra point when the foot meets the ball, and then the crowd', () => {
    const heard = listen();
    match.choose('INSIDE_GORE_RUN');
    match.snap();
    const { actors, carrier } = match.scene.live!;
    for (const actor of actors) if (actor.id !== carrier.id) Object.assign(actor, { x: -8, y: 20 });
    Object.assign(carrier, { x: 120, y: 0 });
    match.until(() => Boolean(match.scene.patChoice) && match.ui.choosing);
    heard.length = 0;
    match.tap('A');
    match.until(() => match.scene.mode === 'BANNER' && !match.scene.patChoice);
    match.frame();
    expect(heard.filter((id) => !id.startsWith('bleep'))).toEqual([]);
    match.until(() => match.stage.ball.how === 'flying');
    match.frame();
    expect(times(heard, 'kick')).toBe(1);
    expect(heard.join(' ')).not.toMatch(/crowd/);
    match.until(() => match.stage.ball.how !== 'flying' || match.stage.ball.w > 121);
    match.frame();
    expect(heard.join(' ')).toMatch(/crowd/);
  });

  it('is a press that calls a play, but not one that steers it', () => {
    const heard: string[] = [];
    match = startMatch({}, { paintEvery: 0, onAnswer: (by) => heard.push(by) });
    match.asked();
    match.push('right');
    for (let i = 0; i < 6; i++) match.frame();
    match.push();
    expect(heard).toEqual(['step']);
    match.asked();
    match.tap('A');
    match.until(() => match.scene.mode === 'PRE_SNAP');
    expect(heard).toEqual(['step', 'button']);
    match.snap();
    for (const button of ['A', 'B', 'C'] as const) match.tap(button);
    for (let i = 0; i < 30; i++) match.frame();
    expect(heard).toEqual(['step', 'button']);
  });
});
