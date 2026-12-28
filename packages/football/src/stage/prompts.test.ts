import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArcadeButton } from '@monster-league/shared-core';
import type { MatchOptions } from '../scenes/matchBoot';
import { DEFAULT_SETUP } from '../scenes/matchSetup';
import { setupAddress } from '../scenes/matchOutcome';
import { prompts } from './prompts';
import { startRules, type Play } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));

// Every button in every state gets a match of its own: that takes a while on a busy machine.
vi.setConfig({ testTimeout: 60_000 });

type Options = Omit<MatchOptions, 'input'>;

const onComplete = vi.fn();
/** A match of the Monster Bowl reports its result once, so each one gets its own handover. */
const bowlMatch = (): Options => ({ bowl: { slot: 'semi-1', tally: {}, onComplete } });
/** Every way to play a match. */
const MODES: Record<string, () => Options> = {
  exhibition: () => ({}),
  'Monster Bowl': bowlMatch,
};

/** The way to each state in which the buttons mean something of their own. */
const STATES: Record<string, (match: Play) => void> = {
  'your play call': () => {},
  'your fourth down': ({ scene }) => {
    scene.session.down = 4;
  },
  'before your run': ({ tap }) => tap('A'),
  'before your run, choosing an audible': ({ tap }) => {
    tap('A');
    tap('A');
  },
  'before your run, choosing a dirty trick': ({ tap }) => {
    tap('A');
    tap('A');
    tap('C');
  },
  'before your run, with one trick used up': ({ scene, tap }) => {
    scene.session.charges.consume('home', 'DYNAMITE_PITCH', scene.session.half);
    tap('A');
    tap('A');
    tap('C');
  },
  'before your run, busy with the referee': ({ tap }) => {
    tap('A');
    tap('B');
  },
  'before your run, with the demon referee': ({ scene, tap }) => {
    Object.assign(scene.session.ref, { kind: 'DEMON_REF' });
    tap('A');
  },
  'before your punt, choosing an audible': ({ scene, tap }) => {
    scene.session.down = 4;
    tap('A');
    tap('A');
  },
  'your run': ({ tap }) => {
    tap('A');
    tap('C');
  },
  'your run with grenades': (match) => {
    trick(match, 'A');
    match.tap('C');
  },
  'your run with a gas cloud': (match) => {
    trick(match, 'C');
    match.tap('C');
  },
  'your pass': ({ tap }) => {
    tap('C');
    tap('C');
  },
  'your pass with the receivers in sight': ({ tap }) => {
    tap('C');
    tap('C');
    tap('C');
  },
  'your pass when you have crossed the line': ({ scene, tap, frame }) => {
    tap('C');
    tap('C');
    scene.live!.carrier.x = 3;
    frame();
  },
  'before your punt': ({ scene, tap }) => {
    scene.session.down = 4;
    tap('A');
  },
  'your punt, holding the button that snapped it': ({ scene, tap, hold }) => {
    scene.session.down = 4;
    tap('A');
    hold('C');
  },
  'before their snap': (match) => theySnap(match, 'PRE_SNAP'),
  'before their snap, choosing a dirty trick': (match) => {
    theySnap(match, 'PRE_SNAP');
    match.tap('A');
    match.tap('C');
  },
  'their play': (match) => theySnap(match, 'LIVE'),
  'after your touchdown': (match) => {
    match.tap('A');
    match.tap('C');
    Object.assign(match.scene.live!.carrier, { x: 200, y: 0 });
    match.until(() => Boolean(match.scene.patChoice));
  },
  'the final result': ({ scene, until }) => {
    Object.assign(scene.session, { quarter: 4, clock: 0.1, clockRunning: true });
    until(() => scene.gameOver && scene.bannerTimer <= 0);
  },
};

/** States in which nothing can be done, and the prompts say so. */
const QUIET: Record<string, (match: Play) => void> = {
  'their play call': (match) => {
    match.scene.session.possession = 'away';
    match.frame();
  },
  'your pass in the air': (match) => {
    match.tap('C');
    match.tap('C');
    match.tap('C');
    match.tap('A');
    expect(match.scene.ballFlight).not.toBeNull();
  },
  'your kick on its way': (match) => {
    match.scene.session.down = 4;
    match.tap('A');
    match.tap('C');
    expect(match.scene.kickLocked).not.toBeNull();
  },
  'the first moment of the result': ({ scene, until }) => {
    Object.assign(scene.session, { quarter: 4, clock: 0.1, clockRunning: true });
    until(() => scene.gameOver);
  },
};

function trick(match: Play, choice: ArcadeButton): void {
  match.tap('A');
  match.tap('A');
  match.tap('C');
  match.tap(choice);
}

function theySnap(match: Play, mode: string): void {
  match.scene.session.possession = 'away';
  match.until(() => match.scene.mode === mode);
}

/** Everything a button could change. */
function traces({ scene }: Play): string {
  const { mode, windowsOpen, highlightDefender, nastyNotice, patChoice, gameOver, session } = scene;
  const actors = scene.live?.actors.map(({ x, y, diving }) => [x.toFixed(4), y.toFixed(4), diving]);
  return JSON.stringify([
    [mode, windowsOpen, highlightDefender, nastyNotice, Boolean(patChoice), gameOver],
    [scene.audible?.state, scene.ballFlight, scene.kickLocked, scene.gasCloud, scene.damagePopups],
    [session.phase, session.score, session.down, scene.live !== null, actors],
    [localStorage.getItem('mla.football.skipSetup'), onComplete.mock.calls.length],
  ]);
}

let match: Play;
afterEach(() => match.end());

/** Play to a state, press something there or nothing, and look a tenth of a second later. */
function outcome(
  options: () => Options,
  way: (match: Play) => void,
  press?: (match: Play) => void,
) {
  localStorage.setItem('mla.football.skipSetup', '1');
  onComplete.mockClear();
  match = startRules(options());
  way(match);
  if (press) press(match);
  else for (let i = 0; i < 4; i++) match.frame();
  for (let i = 0; i < 6; i++) match.frame();
  const seen = traces(match);
  match.end();
  return seen;
}

/** Press everything the prompts of a state name, on the pad and on the keyboard: all of it works. */
function pressAll(options: () => Options, way: (match: Play) => void): string[] {
  match = startRules(options());
  way(match);
  const [pad, keys] = [true, false].map((touch) =>
    prompts(match.scene, touch).flatMap(({ button }) => button || []),
  ) as [string[], string[]];
  match.end();
  expect(new Set(keys).size).toBe(keys.length);
  const without = outcome(options, way);
  // The same way leads to the same place, so a difference comes from the button.
  expect(outcome(options, way)).toBe(without);
  for (const button of pad) {
    // The pad belongs to the first player; the second one has keys only.
    if (!'ABC'.includes(button) || keys.includes(button)) continue;
    const tapped = outcome(options, way, ({ tap }) => tap(button as ArcadeButton));
    expect(tapped, `button ${button}`).not.toBe(without);
  }
  for (const key of keys) {
    expect(
      outcome(options, way, ({ type }) => type(key)),
      `key ${key}`,
    ).not.toBe(without);
  }
  return keys;
}

describe('the prompts of a football match', () => {
  for (const [mode, options] of Object.entries(MODES)) {
    it.each(Object.entries(STATES))(`name only buttons that work: ${mode}, %s`, (_, way) => {
      expect(pressAll(options, way).length).toBeGreaterThan(0);
    });
  }

  it.each(Object.entries(QUIET))('name no button when none works: %s', (_, way) => {
    match = startRules();
    way(match);
    expect(prompts(match.scene, false).filter(({ button }) => button)).toEqual([]);
    match.end();
    const without = outcome(MODES.exhibition!, way);
    for (const button of ['A', 'B', 'C'] as const) {
      expect(
        outcome(MODES.exhibition!, way, ({ tap }) => tap(button)),
        button,
      ).toBe(without);
    }
  });

  it('call the way out of a result by its name in each mode', () => {
    const words = (options: Options): string[] => {
      match = startRules(options);
      STATES['the final result']!(match);
      const lines = prompts(match.scene, false);
      match.end();
      return lines.map(({ button, text }) => `${button} ${text}`);
    };
    expect(words({})).toEqual(['L PLAY AGAIN', 'K CHANGE TEAMS']);
    expect(words(bowlMatch())).toEqual(['J BACK TO THE BRACKET']);
  });

  it('name the keys of the player whose turn it is', () => {
    const two = (): Options => ({ setup: { ...DEFAULT_SETUP, players: 2 } });
    expect(pressAll(two, () => {})).toEqual(['J', 'K', 'L']);
    const theirs = ({ scene, frame }: Play): void => {
      scene.session.possession = 'away';
      frame();
    };
    expect(pressAll(two, theirs)).toEqual(['Z', 'X', 'C']);
    const lineUp = (match: Play): void => {
      theirs(match);
      match.type('Z');
    };
    expect(pressAll(two, lineUp)).toEqual(['C', 'Z', 'X']);
  });
});

describe('CHANGE TEAMS', () => {
  it('leads to the setup screen of the same look, without the old match', () => {
    const at = 'https://arcade.example/sub/football/';
    expect(setupAddress(`${at}?home=ghouls&quarter=30`)).toBe('/sub/football/');
    expect(setupAddress(`${at}?look=new&home=ghouls`)).toBe('/sub/football/?look=new');
  });
});
