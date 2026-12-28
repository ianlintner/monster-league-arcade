import { afterEach, describe, expect, it, vi } from 'vitest';
import { NO_COVER } from '@monster-league/shared-core/stage';
import type { Skater, TeamId } from '../sim/types';
import { startGame, type PlayedGame } from './testGame';

// Every button at every moment gets a match of its own: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedGame;
afterEach(() => match.end());

/** Let play begin, with everybody spread out on the ice and the puck where it is wanted. */
function playing(puck: { carrier: string | null; x?: number; y?: number }) {
  return ({ game, until, frame }: PlayedGame): void => {
    until(() => game.match.phase === 'PLAY');
    const { players } = game.match;
    players.forEach((skater, i) => {
      if (skater.role < 3) Object.assign(skater, { x: -40 + i * 11, y: i % 2 ? 24 : -24 });
    });
    const carrier = players.find(({ id }) => id === puck.carrier);
    const { x, y } = carrier ?? { x: 0, y: 0, ...puck };
    Object.assign(game.match.puck, { x, y, vx: 0, vy: 0, carrier: puck.carrier });
    game.match.puck.state = carrier ? 'CARRIED' : 'LOOSE';
    frame();
  };
}

const skater = ({ game }: PlayedGame, id: string): Skater =>
  game.match.players.find((one) => one.id === id)!;

function endOfPeriod(period: number, goals: Partial<Record<TeamId, number>> = {}) {
  return ({ game, until }: PlayedGame): void => {
    const { match: state } = game;
    until(() => state.phase === 'PLAY');
    state.period = period;
    state.playTicks = 60 * 60 - 1;
    Object.assign(state.stats.goals, { home: 0, away: 0, ...goals });
    until(() => state.phase === 'PERIOD_END');
  };
}

const wait = (seconds: number) => (match: PlayedGame) => {
  for (let i = 0; i < seconds * 60; i++) match.frame();
};

const result = (match: PlayedGame): void => {
  endOfPeriod(3, { home: 2, away: 1 })(match);
  match.until(() => match.game.match.phase === 'MATCH_END');
};

type Way = (match: PlayedGame) => void;
const then =
  (...ways: Way[]): Way =>
  (match) =>
    ways.forEach((way) => way(match));

/** The way to each moment in which the buttons mean something of their own. */
const MOMENTS: Record<string, Way> = {
  'a face-off': wait(0.2),
  'you have the puck': playing({ carrier: 'home-1' }),
  'you have the puck and nobody to pass to': (match) => {
    playing({ carrier: 'home-1' })(match);
    for (const id of ['home-0', 'home-2']) skater(match, id).penaltyBox = 9;
  },
  'they have the puck': playing({ carrier: 'away-1' }),
  'nobody has the puck': playing({ carrier: null, x: 60 }),
  'the break after the first period': then(endOfPeriod(1), wait(2.2)),
  'the final horn': then(endOfPeriod(3), wait(2.2)),
  'a pause': then(playing({ carrier: 'home-1' }), (match) => match.tap('START')),
  'a pause in a break': then(endOfPeriod(1), wait(2.2), (match) => match.tap('START')),
  'the result': then(result, wait(0.8)),
};

/** Moments in which no button counts. */
const QUIET: Record<string, Way> = {
  'the first moment of a break': endOfPeriod(1),
  'the first moment of the result': result,
  'a goal': (match) => {
    playing({ carrier: null })(match);
    Object.assign(match.game.match.puck, { x: 94, y: 0, vx: 60, vy: 0 });
    skater(match, 'away-3').y = 30;
    match.until(() => match.game.match.phase === 'GOAL');
  },
};

/** Everything a button could change. */
function traces({ game }: PlayedGame, left: number): string {
  const { phase, phaseDelay, period, puck, players, events, clock } = game.match;
  const { headline } = game.words;
  const bodies = players.map(({ x, y, turbo }) => [x.toFixed(3), y.toFixed(3), turbo.toFixed(3)]);
  return JSON.stringify([
    phase,
    phaseDelay,
    period,
    clock,
    puck,
    bodies,
    events.length,
    left,
    headline,
    game.match.cfg.seed,
  ]);
}

type Humans = readonly TeamId[];

/** Get to a moment, press something there or nothing, and look a tenth of a second later. */
function outcome(way: Way, press?: Way, humans: Humans = ['home']): string {
  const onChangeTeams = vi.fn();
  match = startGame({ humans: [...humans] }, { onChangeTeams });
  way(match);
  match.hold('up');
  match.hold('up', true, 1);
  if (press) press(match);
  else for (let i = 0; i < 4; i++) match.frame();
  for (let i = 0; i < 6; i++) match.frame();
  const seen = traces(match, onChangeTeams.mock.calls.length);
  match.end();
  return seen;
}

/** Press everything the prompts of a moment name, on the pad or on the keyboard: all of it works. */
function pressAll(way: Way, touch: boolean, humans: Humans = ['home']): string[] {
  match = startGame({ humans: [...humans] }, { onChangeTeams: () => {}, touch: () => touch });
  way(match);
  const buttons = match.game.words.prompts.map(({ button }) => button);
  match.end();
  const without = outcome(way, undefined, humans);
  // The same way leads to the same place, so a difference comes from the button.
  expect(outcome(way, undefined, humans)).toBe(without);
  for (const button of buttons) {
    const press: Way = touch ? ({ tap }) => tap(button as 'A') : ({ type }) => type(button);
    expect(outcome(way, press, humans), button).not.toBe(without);
  }
  return buttons;
}

describe('the prompts of a hockey match', () => {
  it.each(Object.entries(MOMENTS))('name only buttons that work: %s', (_, way) => {
    const pad = pressAll(way, true);
    expect(pad.length).toBeGreaterThan(0);
    expect(pressAll(way, false)).toHaveLength(pad.length);
  });

  it.each(Object.entries(QUIET))('name nothing when no button counts: %s', (_, way) => {
    match = startGame({}, { onChangeTeams: () => {} });
    way(match);
    expect(match.game.words.prompts).toEqual([]);
    match.end();
    const without = outcome(way);
    for (const button of ['A', 'B', 'C'] as const) {
      expect(
        outcome(way, ({ tap }) => tap(button)),
        button,
      ).toBe(without);
    }
  });

  it('offer to change teams only where there is a setup screen to go back to', () => {
    match = startGame();
    MOMENTS['the result']!(match);
    expect(match.game.words.prompts).toEqual([{ button: 'J', text: 'PLAY AGAIN' }]);
    match.tap('B');
    expect(match.game.match.phase).toBe('MATCH_END');
  });

  it('name the keys of both players when two play, and pads only for the first', () => {
    const both = ['home', 'away'] as const;
    const youHaveIt = playing({ carrier: 'home-1' });
    expect(pressAll(youHaveIt, false, both)).toEqual(['J', 'K', 'L', 'X', 'C']);
    expect(pressAll(playing({ carrier: 'away-1' }), false, both)).toEqual([
      'K',
      'L',
      'Z',
      'X',
      'C',
    ]);
    match = startGame({ humans: [...both] }, { touch: () => true });
    youHaveIt(match);
    const lines = match.game.words.prompts.map(({ button, text }) => `${button} ${text}`);
    expect(lines).toEqual(['A SHOOT', 'B PASS', 'C TURBO', 'X SWITCH', 'C CHECK']);
  });
});

describe('the opening rush after a skipped break', () => {
  it('is named as long as the clock waits, before and after the face-off', () => {
    match = startGame();
    const { game, until, tap } = match;
    MOMENTS['the break after the first period']!(match);
    tap('A');
    expect(game.match.phase).toBe('FACEOFF');
    expect(game.words).toMatchObject({ headline: 'FACE-OFF' });
    expect(game.words.detail).toMatch(/OPENING RUSH/);
    until(() => game.match.phase === 'PLAY');
    expect(game.words.score).toContain('P2 OPENING RUSH');
    until(() => game.match.playTicks > 0, 120);
    expect(game.words.score).toContain('PERIOD 2 1:00');
  });
});

describe('the end of a hockey match', () => {
  it('says who won and by how much', () => {
    match = startGame();
    result(match);
    expect(match.game.words).toMatchObject({ headline: 'REAPERS WIN!', detail: '2 - 1' });
    expect(match.game.words.score).toContain('FINAL');
  });

  it('gives the result of a shootout, which is not in the score', () => {
    match = startGame();
    endOfPeriod(3, { home: 2, away: 2 })(match);
    match.until(() => match.game.match.phase === 'MATCH_END');
    const { winner, shootout } = match.game.match;
    const [won, lost] = [shootout![winner!], shootout![winner === 'home' ? 'away' : 'home']];
    expect(won).toBeGreaterThan(lost);
    expect(match.game.words.detail).toBe(`2 - 2   SHOOTOUT ${won} - ${lost}`);
  });

  it('explains a win of the side with fewer goals', () => {
    match = startGame();
    match.game.match.fatigueTeam = 'home';
    result(match);
    const { headline, detail } = match.game.words;
    expect(headline).toBe('STIFFS WIN!');
    expect(detail).toBe('REAPERS HAD TOO MANY PENALTIES');
  });

  it('starts the same match again with the dice of the page, or leaves for the setup once', () => {
    const onChangeTeams = vi.fn();
    const newSeed = () => 42;
    match = startGame({ homeFaction: 'ghouls', humans: ['away'] }, { onChangeTeams, newSeed });
    MOMENTS['the result']!(match);
    match.tap('A');
    const { phase, period, cfg, stats } = match.game.match;
    expect({ phase, period }).toEqual({ phase: 'FACEOFF', period: 1 });
    expect(cfg).toMatchObject({ homeFaction: 'ghouls', humans: ['away'], seed: 42 });
    expect(stats.goals).toEqual({ home: 0, away: 0 });
    MOMENTS['the result']!(match);
    match.tap('B');
    match.tap('B');
    expect(onChangeTeams).toHaveBeenCalledTimes(1);
  });
});

describe('the other controls that How to Play names', () => {
  it('skates to a finger that is held on the ice, and stays when it lifts', () => {
    const cover = { bottom: 60 };
    match = startGame({}, { window: { width: 320, height: 400, cover } });
    playing({ carrier: 'home-1' })(match);
    const { show, screen } = match.game;
    const at = () => show.cast.find(({ id }) => id === 'home-1')!;
    const point = (kind: string, x: number, y: number): void => {
      const event = new MouseEvent(kind, { clientX: x, clientY: y });
      screen.canvas.dispatchEvent(Object.assign(event, { pointerId: 7 }));
    };
    const moved = (frames: number): { u: number; w: number } => {
      const { u, w } = at();
      for (let i = 0; i < frames; i++) match.frame();
      return { u: at().u - u, w: at().w - w };
    };
    moved(90);
    const before = moved(10);
    expect(Math.hypot(before.u, before.w)).toBeLessThan(0.2);

    const foot = show.stage.floor.stand(at().u, at().w, show.stage.camera);
    point('pointerdown', foot.x + 60, foot.y - 60);
    const there = moved(20);
    expect(there.u).toBeGreaterThan(1);
    expect(there.w).toBeGreaterThan(1);
    point('pointerup', foot.x + 60, foot.y - 60);
    moved(30);
    const after = moved(10);
    expect(Math.hypot(after.u, after.w)).toBeLessThan(0.2);

    // A thumb that misses its button does not send anybody down the ice.
    point('pointerdown', 160, 370);
    const missed = moved(20);
    expect(Math.hypot(missed.u, missed.w)).toBeLessThan(0.2);
  });

  it('switches with its own key too, and holds turbo without a check', () => {
    match = startGame();
    playing({ carrier: 'away-1' })(match);
    const steered = () =>
      (window as unknown as { __stage: { steered: string[] } }).__stage.steered[0]!;
    const before = steered();
    match.tap('SWITCH');
    expect(steered()).not.toBe(before);
    const { turbo } = skater(match, steered());
    match.hold('up');
    match.hold('TURBO');
    expect(skater(match, steered()).turbo).toBeLessThan(turbo);
    expect(match.game.match.stats.checks.home).toBe(0);
  });
});

describe('a window that is folded away for a moment', () => {
  it('shows the match again when it comes back', () => {
    const room = { width: 480, height: 270, cover: NO_COVER };
    match = startGame({}, { window: room });
    match.until(() => match.game.match.phase === 'PLAY');
    const { show } = match.game;
    for (const [width, height] of [
      [480, 0],
      [0, 270],
      [0, 0],
    ] as const) {
      for (const size of [
        { width, height },
        { width: 480, height: 270 },
      ]) {
        Object.assign(room, size);
        window.dispatchEvent(new Event('resize'));
        for (let i = 0; i < 30; i++) match.frame();
      }
      const { u, w } = show.puckSpot;
      const { x, y } = show.stage.view.project(u, w, show.stage.camera);
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(480);
      expect(y).toBeGreaterThan(13);
      expect(y).toBeLessThan(270);
    }
  });
});
