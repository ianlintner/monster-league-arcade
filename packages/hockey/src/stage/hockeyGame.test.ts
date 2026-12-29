import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArcadeButton } from '@monster-league/shared-core';
import { WINDOWS } from '../../../shared-core/src/stage/testWindows';
import { badgeFor } from '@monster-league/shared-core/ui16';
import type { TeamId } from '../sim/types';
import { startGame, type PlayedGame } from './testGame';
import {
  endOfPeriod,
  numbers,
  playing,
  result,
  skater,
  start,
  inTurn,
  wait,
  type Way,
} from './testWays';

// Every button at every moment gets a match of its own: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedGame;
afterEach(() => match.end());

/** The way to each moment in which the picture names buttons on the ice. */
const MOMENTS: Record<string, Way> = {
  'you have the puck': playing({ carrier: 'home-1' }),
  'you have the puck and nobody to pass to': (match) => {
    playing({ carrier: 'home-1' })(match);
    for (const id of ['home-0', 'home-2']) skater(match, id).penaltyBox = 9;
  },
  'they have the puck': playing({ carrier: 'away-1' }),
  'nobody has the puck': playing({ carrier: null, x: 60 }),
  'the break after the first period': inTurn(endOfPeriod(1), wait(2.2)),
  'the final horn': inTurn(endOfPeriod(3), wait(2.2)),
};

/** Moments in which a menu has the buttons, and those that it names. */
const MENUS: Record<string, { way: Way; buttons: readonly ArcadeButton[] }> = {
  'a pause at a face-off': { way: inTurn(wait(0.4), start), buttons: ['A', 'START'] },
  'a pause': { way: inTurn(playing({ carrier: 'home-1' }), start), buttons: ['A', 'START'] },
  'a pause in a break': { way: inTurn(endOfPeriod(1), wait(2.2), start), buttons: ['A', 'START'] },
  'the result': { way: numbers, buttons: ['A', 'B'] },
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
  const { paused, covers } = game.ui;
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
    paused,
    covers,
    game.match.cfg.seed,
  ]);
}

type Humans = readonly TeamId[];

/** Get to a moment, press something there or nothing, and look a tenth of a second later. */
function outcome(way: Way, press?: Way, humans: Humans = ['home'], touch = false): string {
  const onChangeTeams = vi.fn();
  match = startGame({ humans: [...humans] }, { onChangeTeams, ...on(touch) });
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

const on = (touch: boolean) => (touch ? { window: WINDOWS['on a sideways phone']! } : {});

/** What the picture says a button is called on the device in the hands of its player. */
const badges = ({ game }: PlayedGame): string[] =>
  game.ui.prompts.map(({ button, label, hands }) => {
    const { label: name } = badgeFor(button!, hands ?? game.game.host.devices.hands);
    return `${name} ${label}`;
  });

/** Press everything the prompts of a moment name, on the pad or on the keyboard: all of it works. */
function pressAll(way: Way, touch: boolean, humans: Humans = ['home']): string[] {
  match = startGame({ humans: [...humans] }, { onChangeTeams: () => {}, ...on(touch) });
  way(match);
  const names = badges(match).map((line) => line.split(' ')[0]!);
  match.end();
  const without = outcome(way, undefined, humans, touch);
  // The same way leads to the same place, so a difference comes from the button.
  expect(outcome(way, undefined, humans, touch)).toBe(without);
  for (const name of names) {
    const press: Way = touch ? ({ tap }) => tap(name as 'A') : ({ type }) => type(name);
    expect(outcome(way, press, humans, touch), name).not.toBe(without);
  }
  return names;
}

describe('the prompts of a hockey match', () => {
  it.each(Object.entries(MOMENTS))('name only buttons that work: %s', (_, way) => {
    const pad = pressAll(way, true);
    expect(pad.length).toBeGreaterThan(0);
    expect(pressAll(way, false)).toHaveLength(pad.length);
  });

  it.each(Object.entries(MENUS))('are those of the menu, and work: %s', (_, { way, buttons }) => {
    const without = outcome(way);
    expect(outcome(way)).toBe(without);
    for (const button of buttons) {
      expect(
        outcome(way, ({ tap }) => tap(button)),
        button,
      ).not.toBe(without);
    }
  });

  it.each(Object.entries(QUIET))('name nothing when no button counts: %s', (_, way) => {
    match = startGame({}, { onChangeTeams: () => {} });
    way(match);
    expect(match.game.ui.prompts).toEqual([]);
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
    numbers(match);
    expect(match.heard()).toMatch(/J key: rematch\./);
    expect(match.heard()).not.toMatch(/new teams/i);
    match.tap('B');
    expect(match.game.ui.covers).toBe(true);
    match.end();
    match = startGame({}, { onChangeTeams: () => {} });
    numbers(match);
    expect(match.heard()).toMatch(/K key: new teams\./);
  });

  it('are said in the hidden text for as long as they work, written on the picture or not', () => {
    match = startGame();
    playing({ carrier: 'home-1' })(match);
    expect(match.heard()).toContain('J key: shoot. K key: pass. L key: turbo.');
    playing({ carrier: 'away-1' })(match);
    expect(match.heard()).toContain('K key: switch. L key: check.');
    // long after the picture has stopped naming them
    for (let i = 0; i < 40; i++) match.until(() => match.game.match.phase === 'PLAY');
    playing({ carrier: 'home-1' })(match);
    expect(match.heard()).toContain('J key: shoot.');
    match.end();
    match = startGame({ humans: ['home', 'away'] });
    playing({ carrier: 'home-1' })(match);
    expect(match.heard()).toContain('X key: switch. C key: check.');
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
    match = startGame({ humans: [...both] }, on(true));
    youHaveIt(match);
    expect(badges(match)).toEqual(['A SHOOT', 'B PASS', 'C TURBO', 'X SWITCH', 'C CHECK']);
  });
});

describe('the opening rush after a skipped break', () => {
  it('is named as long as the clock waits, before and after the face-off', () => {
    match = startGame();
    const { game, until, tap, heard } = match;
    MOMENTS['the break after the first period']!(match);
    tap('A');
    expect(game.match.phase).toBe('FACEOFF');
    match.until(() => !game.ui.hud.busy, 1);
    match.frame();
    expect(heard()).toMatch(/OPENING RUSH - THE CLOCK WAITS/);
    until(() => game.match.phase === 'PLAY');
    match.frame();
    expect(heard()).toMatch(/Second period, 1:00 left\. Opening rush/);
    until(() => game.match.playTicks > 0, 120);
    match.frame();
    expect(heard()).toMatch(/Second period, 1:00 left/);
    expect(heard()).not.toMatch(/Opening rush/);
  });
});

describe('the end of a hockey match', () => {
  /** What is said when the match is over, and with the numbers. */
  const ending = (): { news: string; numbers: string } => {
    match.until(() => match.game.match.phase === 'MATCH_END');
    match.frame();
    match.frame();
    const news = match.heard();
    match.until(() => match.game.ui.covers);
    match.frame();
    return { news, numbers: match.heard() };
  };

  it('says who won and by how much', () => {
    match = startGame();
    endOfPeriod(3, { home: 2, away: 1 })(match);
    const { news, numbers: last } = ending();
    expect(news).toMatch(/REAPERS WIN!.*2 - 1/i);
    expect(last).toMatch(/Final score\. .*Reapers 2.*Stiffs 1.*Boneyard Reapers: winner/i);
  });

  it('gives the result of a shootout, which is not in the score', () => {
    match = startGame();
    endOfPeriod(3, { home: 2, away: 2 })(match);
    const { news, numbers: last } = ending();
    const { winner, shootout } = match.game.match;
    const [won, lost] = [shootout![winner!], shootout![winner === 'home' ? 'away' : 'home']];
    expect(won).toBeGreaterThan(lost);
    const score = new RegExp(`shootout ${won} - ${lost}`, 'i');
    expect(news).toMatch(/2 - 2 {3}/);
    expect(news).toMatch(score);
    expect(last).toMatch(score);
  });

  it('explains a win of the side with fewer goals', () => {
    match = startGame();
    match.game.match.fatigueTeam = 'home';
    endOfPeriod(3, { home: 2, away: 1 })(match);
    const { news, numbers: last } = ending();
    expect(news).toMatch(/STIFFS WIN!/i);
    expect(news).toMatch(/REAPERS HAD TOO MANY PENALTIES/i);
    expect(last).toMatch(/wins by forfeit/i);
  });

  it('starts the same match again with the dice of the page, or leaves for the setup once', () => {
    const onChangeTeams = vi.fn();
    const newSeed = () => 42;
    match = startGame({ homeFaction: 'ghouls', humans: ['away'] }, { onChangeTeams, newSeed });
    numbers(match);
    match.tap('A');
    const { phase, period, cfg, stats } = match.game.match;
    expect({ phase, period }).toEqual({ phase: 'FACEOFF', period: 1 });
    expect(cfg).toMatchObject({ homeFaction: 'ghouls', humans: ['away'], seed: 42 });
    expect(stats.goals).toEqual({ home: 0, away: 0 });
    numbers(match);
    match.tap('B');
    match.tap('B');
    expect(onChangeTeams).toHaveBeenCalledTimes(1);
  });
});
