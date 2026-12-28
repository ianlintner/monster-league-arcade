/**
 * A button acts on what was on show when it came: never on a page, a team or a menu line that comes
 * up in the same moment, and never on cards that open under a thumb still busy with the last play.
 * `anybody.test.ts` looks for more of the kind at random.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ARENAS, type ArenaId, type FactionId } from '../factions/index';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import { ArenaSelectScreen, ResultScreen, TeamSelectScreen } from './menus';
import { TEAM_IDS } from './teams';
import { TOUCH, WINDOWS, testArt, uiFor, unseen } from './testKit';
import { BAR, RESULTS } from './testScreens';
import type { Hot, Ui } from './ui';

const SLOTS = ['A', 'B', 'C'] as const;

let art: Art;
let now = 0;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});
beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now * 1000);
});
afterEach(() => vi.restoreAllMocks());

const snap = (x: number, y: number, ...buttons: ArcadeButton[]): InputSnapshot => {
  const s = { ...emptySnapshot(), x, y };
  for (const b of buttons) s.pressed[b] = true;
  return s;
};
const plays = (n: number): Choice[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `Play ${i}`,
    card: { title: `PLAY ${i}`, tag: 'RUN' },
  }));
const tricks = (states: readonly ('free' | 'set' | 'used')[]): Choice[] =>
  states.map((state, i) => ({
    id: `Trick ${i}`,
    card: { title: `TRICK ${i}`, tag: '', trick: { icon: i, blurb: 'Boom.', state } },
  }));

const onPlay = vi.fn<(id: string) => void>();
const onTrick = vi.fn<(id: string) => true | string>(() => true);
const restart = vi.fn<() => void>();
const call = (o: Partial<PlayCall> = {}): PlayCall => ({
  plays: plays(9),
  tricks: () => tricks(['free', 'free', 'free', 'free']),
  tricksLeft: () => 4,
  onPlay,
  onTrick,
  ...o,
});

let hud: MatchHud;
let ui: Ui;
/** Let the picture run, frame by frame; returns the targets at the end. */
const run = (seconds: number): readonly Hot[] => {
  let hots: readonly Hot[] = [];
  for (let f = 0; f < Math.round(seconds * 60); f++) {
    now += 1 / 60;
    hots = unseen(ui, () => hud.draw(ui, 0, 1 / 60));
  }
  return hots;
};
beforeEach(() => {
  [onPlay, onTrick, restart].forEach((f) => f.mockClear());
  hud = new MatchHud({ bar: () => BAR, pauseItems: [{ label: 'RESTART', run: restart }] });
  ui = uiFor([1366, 768, 1], art);
});

describe('a button and a push in the same moment', () => {
  it('calls the play on show, not one of the page that would come', () => {
    hud.callPlay(call());
    run(1);
    hud.input(snap(1, 0, 'B'));
    expect(onPlay.mock.calls).toEqual([['Play 1']]);
  });

  it('calls a play instead of a trick nobody has seen, and the other way round', () => {
    hud.callPlay(call());
    run(1);
    hud.input(snap(0, 1, 'C'));
    expect([onPlay.mock.calls, onTrick.mock.calls]).toEqual([[['Play 2']], []]);
    hud.callPlay(call());
    hud.input(snap(0, 0));
    run(1);
    hud.input(snap(0, 1));
    run(1);
    hud.input(snap(0, -1, 'A'));
    expect([onPlay.mock.calls.length, onTrick.mock.calls]).toEqual([1, [['Trick 0']]]);
  });

  it('counts for nothing when the page has turned and no picture shows it yet', () => {
    hud.callPlay(call());
    run(1);
    // two steps of the game in one picture
    hud.input(snap(1, 0));
    expect(hud.choosing).toBe(false);
    hud.input(snap(1, 0, 'A'));
    expect(onPlay).not.toHaveBeenCalled();
    run(1 / 60);
    expect(hud.choosing).toBe(true);
    hud.input(snap(0, 0, 'A'));
    expect(onPlay.mock.calls).toEqual([['Play 3']]);
  });

  it('does the line of the pause menu that is lit', () => {
    hud.pause(true);
    run(0.1);
    hud.input(snap(0, 1, 'A'));
    expect([hud.paused, restart.mock.calls.length]).toEqual([false, 0]);
  });

  it('takes the team and the arena that are lit', () => {
    const teams = vi.fn<(home: FactionId, away: FactionId) => void>();
    const arena = vi.fn<(id: ArenaId) => void>();
    const first = new TeamSelectScreen({ onDone: teams });
    first.input(snap(1, 0, 'A'), 1);
    unseen(ui, () => first.draw(ui, 1));
    first.input(snap(-1, 0, 'START'), 2);
    expect(teams.mock.calls).toEqual([[TEAM_IDS[0], TEAM_IDS[1]]]);
    new ArenaSelectScreen({ onDone: arena }).input(snap(1, 0, 'A'), 1);
    expect(arena.mock.calls).toEqual([[ARENAS[0]!.id]]);
  });
});

describe('what no picture has shown yet', () => {
  const lit = (draw: (u: Ui, t: number) => unknown): unknown => unseen(ui, () => draw(ui, 9));

  it('is no team to choose, to take back or to touch', () => {
    const [onDone, onBack] = [vi.fn<(h: FactionId, a: FactionId) => void>(), vi.fn<() => void>()];
    const screen = new TeamSelectScreen({ onDone, onBack });
    const draw = (): unknown => lit((u, t) => screen.draw(u, t));
    draw();
    // the game may look at the input more than once between two pictures
    screen.input(snap(1, 0), 1);
    screen.input(snap(1, 0, 'A'), 1);
    screen.input(snap(1, 0, 'START'), 1);
    expect(screen.words(), 'still the first team').toMatch(/^Pick your team: Fester Valley/);
    draw();
    screen.input(snap(0, 0, 'A'), 2);
    expect(screen.words()).toMatch(/^Pick a rival: Transylvania/);
    screen.input(snap(0, 0, 'A'), 2);
    screen.input(snap(0, 0, 'B'), 2);
    expect(onDone).not.toHaveBeenCalled();
    expect(screen.words(), 'nobody has seen the second step').toMatch(/^Pick a rival/);
    draw();
    screen.tap('team:ghouls');
    screen.tap('team:ghouls');
    expect(onDone, 'the first touch shows it').not.toHaveBeenCalled();
    draw();
    screen.input(snap(0, 0, 'B'), 3);
    screen.input(snap(0, 0, 'B'), 3);
    expect(onBack, 'back to the first step, and not out of it').not.toHaveBeenCalled();
    draw();
    screen.tap('team:deadskins');
    draw();
    screen.tap('team:ghouls');
    expect(onDone.mock.calls).toEqual([['deadskins', 'ghouls']]);
  });

  it('is not my own team when I meant it as my rival: a press belongs to its step, too', () => {
    for (const by of ['A', 'START', 'finger'] as const) {
      const onDone = vi.fn<(h: FactionId, a: FactionId) => void>();
      const screen = new TeamSelectScreen({ home: 'reapers', away: 'ghouls', onDone });
      const draw = (): unknown => lit((u, t) => screen.draw(u, t));
      draw();
      screen.input(snap(0, 0, 'A'), 1);
      draw();
      expect(screen.state).toMatchObject({ step: 'away', team: 'ghouls' });
      // three looks at the input before the next picture: back, one to the side, and that team again
      screen.input(snap(0, 0, 'B'), 2);
      screen.input(snap(-1, 0), 2);
      if (by === 'finger') screen.tap('team:ghouls');
      else screen.input(snap(0, 0, by), 2);
      expect(screen.state, by).toMatchObject({ step: 'home', team: 'ghouls' });
      draw();
      screen.input(snap(0, 0, 'A'), 3);
      expect(screen.state.step, 'by now a picture has shown it').toBe('away');
    }
  });

  it('is no arena to choose or to touch', () => {
    const onDone = vi.fn<(id: ArenaId) => void>();
    const screen = new ArenaSelectScreen({ onDone });
    const draw = (): unknown => lit((u) => screen.draw(u));
    draw();
    screen.input(snap(1, 0), 1);
    screen.input(snap(1, 0, 'A'), 1);
    screen.tap(`arena:${ARENAS[1]!.id}`);
    expect(onDone).not.toHaveBeenCalled();
    draw();
    screen.tap(`arena:${ARENAS[1]!.id}`);
    expect(onDone.mock.calls).toEqual([[ARENAS[1]!.id]]);
  });

  it('is no line of the pause menu, and no menu to close', () => {
    // the game pauses by itself, when the window is left, and somebody is just pressing something
    hud.pause(true);
    for (const b of ['START', 'A', 'B'] as const) hud.input(snap(0, 0, b));
    expect(hud.paused).toBe(true);
    run(1 / 60);
    hud.input(snap(0, 1));
    hud.input(snap(0, 1, 'A'));
    expect([hud.paused, restart.mock.calls.length]).toEqual([true, 0]);
    run(1 / 60);
    hud.input(snap(0, 0, 'A'));
    expect([hud.paused, restart.mock.calls.length]).toEqual([false, 1]);
  });

  it('is no match to pause: START twice in one picture does not open the menu again', () => {
    hud.pause(true);
    run(1 / 60);
    hud.input(snap(0, 0, 'START'));
    hud.input(snap(0, 0, 'START'));
    expect(hud.paused).toBe(false);
    run(1 / 60);
    hud.input(snap(0, 0, 'START'));
    expect(hud.paused).toBe(true);
  });
});

describe('a thumb that is still busy with the last play', () => {
  /** Does this button call a play `frames` pictures after the cards have opened? */
  const counts = (button: 'A' | 'B' | 'C', frames: number, open: () => void): boolean => {
    onPlay.mockClear();
    open();
    if (frames) run(frames / 60);
    hud.input(snap(0, 0, button));
    return onPlay.mock.calls.length > 0;
  };
  /** Everything that brings up cards without a push for them. */
  const opens: [string, () => void][] = [
    ['on the whistle', () => hud.callPlay(call())],
    [
      'after a banner',
      () => {
        hud.callPlay(call());
        hud.announce({ kind: 'firstDown', team: 'reapers' });
        run(0.1);
        // it stands for a good second
        for (let f = 0; f < 180 && !hud.calling; f++) run(1 / 60);
      },
    ],
    [
      'after the pause menu',
      () => {
        hud.callPlay(call());
        run(1);
        hud.pause(true);
        run(0.2);
        hud.input(snap(0, 0, 'A'));
      },
    ],
    [
      'after a trick was set',
      () => {
        hud.callPlay(call());
        hud.input(snap(0, 0));
        run(1);
        hud.input(snap(0, 1));
        run(0.5);
        hud.input(snap(0, 0, 'A'));
        for (let f = 0; f < 60 && !hud.words(ui).startsWith('Call a play'); f++) run(1 / 60);
      },
    ],
  ];

  it.each(opens)('calls nothing while the cards come up %s, and soon after it does', (_, open) => {
    for (const b of SLOTS) {
      // somebody who presses in every single frame
      onPlay.mockClear();
      open();
      let from = 0;
      for (; from < 60; from++) {
        hud.input(snap(0, 0, b));
        if (onPlay.mock.calls.length) break;
        run(1 / 60);
      }
      expect(from / 60).toBeGreaterThan(0.2);
      expect(from / 60).toBeLessThan(0.4);
      // and somebody who presses once: from then on it always does, and never before
      expect(counts(b, from - 1, open), `${b} a moment too early`).toBe(false);
      for (const later of [0, 1, 7, 30])
        expect(counts(b, from + later, open), `${b} ${later} frames later`).toBe(true);
    }
  });

  it('finds no card to touch until a touch on it counts', () => {
    for (const size of WINDOWS) {
      ui = uiFor(size, art, TOUCH);
      hud.callPlay(call());
      const [seen, strip]: [boolean[], boolean[]] = [[], []];
      for (let f = 0; f < 60; f++) {
        const ids = run(1 / 60).map((h) => h.id);
        const cards = SLOTS.filter((b) => ids.includes(b));
        expect(cards.length === 0 || hud.choosing, `frame ${f}`).toBe(true);
        seen.push(cards.length === 3);
        strip.push(ids.includes('down') && ids.includes('right'));
      }
      expect(seen.indexOf(true)).toBeGreaterThan(0);
      expect(seen.slice(seen.indexOf(true))).not.toContain(false);
      // the strip answers from the moment it can be seen
      expect(strip.indexOf(true)).toBeGreaterThanOrEqual(0);
      expect(strip.indexOf(true)).toBeLessThan(6);
      expect(strip.slice(strip.indexOf(true))).not.toContain(false);
    }
  });

  it('finds none either while the trick it has just set is shown in gold', () => {
    hud.callPlay(call());
    run(1);
    hud.input(snap(0, 1));
    expect(run(1).map((h) => h.id)).toEqual(expect.arrayContaining(['A', 'B', 'C']));
    hud.input(snap(0, 0, 'A'));
    expect(run(0.2).map((h) => h.id)).toEqual(['START']);
    hud.input(snap(0, 0, 'B'));
    expect(onTrick).toHaveBeenCalledTimes(1);
    expect(hud.calling, 'the seconds run on').toBe(true);
  });

  it('finds none on a trick that is used up', () => {
    hud.callPlay(call({ tricks: () => tricks(['free', 'used', 'set']) }));
    hud.input(snap(0, 1));
    const ids = run(1).map((h) => h.id);
    expect(SLOTS.map((b) => ids.includes(b))).toEqual([true, false, true]);
  });

  it('finds no button on a result until it counts there, too', () => {
    const [onDone, onOther] = [vi.fn<() => void>(), vi.fn<() => void>()];
    const screen = new ResultScreen({ state: RESULTS[0]!, onDone, onOther });
    let done = 0;
    for (let f = 0; f < 60; f++) {
      const ids = unseen(ui, () => screen.draw(ui, f / 60)).map((h) => h.id);
      screen.input(snap(0, 0, 'A'), f / 60);
      expect(ids, `frame ${f}`).toEqual(onDone.mock.calls.length > done ? ['A', 'B'] : []);
      done = onDone.mock.calls.length;
    }
    expect(done).toBeGreaterThan(20);
    expect(done).toBeLessThan(30);
  });

  it('is not offered a button that leads nowhere', () => {
    const prompts = [
      { button: 'A', label: 'SECOND HALF' },
      { button: 'B', label: 'QUIT' },
    ] as const;
    const screen = new ResultScreen({ state: { ...RESULTS[0]!, prompts }, onDone: vi.fn() });
    expect(unseen(ui, () => screen.draw(ui, 9)).map((h) => h.id)).toEqual(['A']);
    expect(screen.actions(ui)).toBe('J key: second half.');
  });

  it('can turn the page and pause at once, for neither costs a down', () => {
    hud.callPlay(call());
    run(0.05);
    hud.input(snap(1, 0));
    expect(hud.words(ui)).toContain('Play 3');
    hud.input(snap(0, 0, 'START'));
    expect(hud.paused).toBe(true);
  });

  it('does not stop the seconds, which run from the first picture on', () => {
    hud.callPlay(call({ playClock: () => 12 }));
    run(1 / 60);
    expect([hud.calling, hud.choosing]).toEqual([true, false]);
    expect(hud.facts()).toContain('12 seconds to call a play.');
    run(1);
    expect([hud.calling, hud.choosing]).toEqual([true, true]);
    hud.pause(true);
    run(1);
    expect(hud.choosing, 'the buttons are for the menu').toBe(false);
    hud.pause(false);
    run(1);
    hud.input(snap(0, 0, 'A'));
    expect([hud.calling, hud.choosing]).toEqual([false, false]);
  });
});
