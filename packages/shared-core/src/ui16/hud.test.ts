/** The play call over a match: what answers when, with every list a game can hand over. */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { emptySnapshot, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import { BAR_H, drawScoreBar, type BarState } from './scorebar';
import { KEYS, TOUCH, WINDOWS, sizeName, testArt, uiFor, unseen } from './testKit';
import { pick, type Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(HUD_ART);
});

type Button = keyof InputSnapshot['pressed'];
const press = (...names: Button[]): InputSnapshot => {
  const s = emptySnapshot();
  for (const n of names) s.pressed[n] = true;
  return s;
};
const push = (x: number, y: number): InputSnapshot => ({ ...emptySnapshot(), x, y });
const still = emptySnapshot();

const BAR: BarState = {
  home: { team: 'reapers', score: 14 },
  away: { team: 'deadskins', score: 10 },
  ball: 'home',
  period: '2ND',
  clock: '1:47',
  tab: '3RD & 6',
};
const plays = (n: number): Choice[] =>
  Array.from({ length: n }, (_, i) => ({
    id: `play${i}`,
    card: { title: `PLAY ${i}`, tag: 'RUN' },
  }));

let hud: MatchHud;
let ui: Ui;
let call: PlayCall & { onPlay: Mock<PlayCall['onPlay']>; onTrick: Mock<PlayCall['onTrick']> };

/** Let the picture run; returns what can be touched at the end. */
function run(seconds: number): string[] {
  let ids: string[] = [];
  for (let f = 0; f < seconds * 60; f++) ids = hud.draw(ui, 0, 1 / 60).map((h) => h.id);
  return ids.sort();
}

beforeEach(() => {
  hud = new MatchHud({ bar: () => BAR });
  ui = uiFor([1366, 768, 1], art);
  call = {
    plays: plays(9),
    tricks: () => [],
    tricksLeft: () => 0,
    onPlay: vi.fn<PlayCall['onPlay']>(),
    onTrick: vi.fn<PlayCall['onTrick']>(() => true),
  };
});

describe('cards and banners', () => {
  it('are never up together: nothing behind a banner can be chosen', () => {
    hud.callPlay(call);
    expect(run(1)).toContain('A');
    hud.announce({ kind: 'penalty', team: 'reapers', line: 'DELAY OF GAME' });
    expect(run(0.1)).toEqual(['START']);
    expect(hud.choosing).toBe(false);
    hud.input(press('A'));
    expect(call.onPlay).not.toHaveBeenCalled();
    expect(hud.words(ui)).toMatch(/^Penalty/);
    expect(run(4), 'the cards come again').toContain('A');
    expect(hud.choosing).toBe(true);
    hud.input(press('A'));
    expect(call.onPlay).toHaveBeenCalledExactlyOnceWith('play0');
  });

  it('waits with the cards until the banners before them have left', () => {
    hud.announce({ kind: 'firstDown', team: 'reapers' });
    hud.callPlay(call);
    expect(run(0.5)).toEqual(['START']);
    expect(run(4)).toContain('A');
  });
});

it('pauses on a touch of the score bar, and nowhere under the notch above it', () => {
  // an upright phone whose clock and camera take 47 CSS pixels
  ui = uiFor([390, 844, 3], art, TOUCH);
  ui.safe.top = Math.ceil(47 / ui.css);
  const { top } = ui.safe;
  const hots = hud.draw(ui, 0, 1 / 60);
  expect(hots).toMatchObject([{ id: 'START', seen: { y: top + 2, h: 26 } }]);
  const rows = Array.from({ length: ui.h }, (_, y) => pick(hots, ui.w / 2, y + 0.5));
  expect(rows.indexOf('START'), 'the first row that pauses').toBe(top);
  expect(rows.lastIndexOf('START') + 1 - top).toBeGreaterThanOrEqual(ui.touch);
});

it('opens the pause menu under the score bar, so that no banner lies over the score', () => {
  const items = ['RESTART', 'NEW TEAMS', 'SOUND: ON', 'LEAVE'];
  const over: string[] = [];
  for (const size of WINDOWS)
    for (const hands of [KEYS, TOUCH]) {
      ui = uiFor(size, art, hands);
      hud = new MatchHud({
        bar: () => BAR,
        pauseItems: items.map((label) => ({ label, run: vi.fn() })),
      });
      const notes = (draw: () => unknown): string[] => {
        ui.s.notes = [];
        unseen(ui, draw);
        return ui.s.notes.map((n) => JSON.stringify(n));
      };
      const bar = new Set(notes(() => drawScoreBar(ui, BAR)));
      hud.pause(true);
      const menu = notes(() => hud.draw(ui, 0, 1 / 60)).filter((n) => !bar.has(n));
      expect(menu.length).toBeGreaterThan(5);
      const under = ui.safe.top + 2 + BAR_H;
      const high = menu.map((n) => JSON.parse(n) as { y: number }).filter((n) => n.y < under);
      if (high.length) over.push(`${sizeName(size)} ${hands.device} at ${high[0]!.y}<${under}`);
    }
  expect(over).toEqual([]);
});

describe('a stick that is still pushed', () => {
  let now = 0;
  beforeEach(() => {
    now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });
  /** Hold the stick like this, long enough to repeat its steps; returns what was chosen meanwhile. */
  const hold = (x: number, y: number, seconds = 1): string[] => {
    const seen = new Set<string>();
    for (let f = 0; f < seconds * 60; f++) {
      now += 1000 / 60;
      hud.input(push(x, y));
      hud.draw(ui, 0, 1 / 60);
      const words = hud.words(ui);
      seen.add(/Play \d|\d of \d/.exec(words)?.[0] ?? words);
    }
    return [...seen];
  };

  it('goes on turning pages, so the tests below mean something', () => {
    hud.callPlay(call);
    expect(hold(1, 0)).toEqual(['Play 3', 'Play 6', 'Play 0']);
  });

  it('does not turn pages when the cards come up under it', () => {
    hold(1, 0);
    hud.callPlay(call);
    expect(hold(1, 0)).toEqual(['Play 0']);
    hold(0, 0, 0.1);
    expect(hold(1, 0, 0.1), 'let go and pushed again').toEqual(['Play 3']);
  });

  it('does not turn pages when the cards come back after a banner', () => {
    hud.callPlay(call);
    hold(0, 0);
    hud.announce({ kind: 'penalty', team: 'reapers', line: 'DELAY OF GAME' });
    expect(hold(1, 0, 6)).toEqual(['Penalty! Delay Of Game.', 'Play 0']);
  });

  it('does not run down the pause menu, nor turn pages after it', () => {
    hud = new MatchHud({ bar: () => BAR, pauseItems: [{ label: 'QUIT', run: vi.fn() }] });
    hold(0, 1);
    hud.input({ ...push(0, 1), pressed: press('START').pressed });
    expect(hold(0, 1)).toEqual(['1 of 2']);
    hold(0, 0, 0.1);
    expect(hold(0, 1, 0.1), 'let go and pushed again').toEqual(['2 of 2']);
    hud.callPlay(call);
    hold(1, 0);
    hud.pause(false);
    expect(hold(1, 0)).toEqual(['Play 0']);
  });
});

describe('every list a game can hand over', () => {
  const tricks = (n: number): Choice[] =>
    Array.from({ length: n }, (_, i) => ({
      id: `trick${i}`,
      card: { title: `TRICK ${i}`, tag: '', trick: { icon: i, blurb: 'Boom.', state: 'free' } },
    }));

  it.each([0, 1, 2, 3, 4, 5, 6, 7])('offers exactly what is there: %i plays', (n) => {
    hud.callPlay({ ...call, plays: plays(n), coach: null });
    const seen: string[] = [];
    for (let page = 0; page < Math.max(1, Math.ceil(n / 3)); page++) {
      const here = Math.min(3, n - page * 3);
      const ids = run(1);
      expect(ids.filter((id) => id.length === 1)).toEqual(['A', 'B', 'C'].slice(0, here));
      expect(ids.includes('right'), 'more plays').toBe(n > 3);
      expect(ids.includes('down'), 'no tricks to show').toBe(false);
      const words = hud.words(ui);
      for (let i = 0; i < here; i++) seen.push(words.match(/Play \d/g)![i]!);
      expect(words).not.toMatch(/undefined|null|trick/i);
      expect(/more plays/i.test(words)).toBe(n > 3);
      hud.input(push(1, 0));
      hud.input(still);
    }
    expect(seen).toEqual(plays(n).map((_, i) => `Play ${i}`));
  });

  it.each(['A', 'B', 'C'] as const)('does nothing on %s when there is no card for it', (b) => {
    hud.callPlay({ ...call, plays: [], coach: 'gone' });
    run(1);
    for (const [x, y] of [
      [0, 1],
      [1, 0],
      [-1, 0],
      [0, -1],
    ] as const) {
      hud.input(push(x, y));
      hud.input(still);
      hud.input(press(b));
      run(0.1);
      expect(hud.words(ui), 'there is no other page to go to').toBe('No play to call.');
    }
    expect(call.onPlay).not.toHaveBeenCalled();
    expect(call.onTrick).not.toHaveBeenCalled();
    expect(hud.choosing).toBe(true);
  });

  it.each([1, 2, 3, 4, 7])('pages through %i dirty tricks', (n) => {
    hud.callPlay({ ...call, tricks: () => tricks(n), tricksLeft: () => n });
    expect(run(1)).toContain('down');
    hud.input(push(0, 1));
    hud.input(still);
    const ids = run(1);
    expect(ids.filter((id) => id.length === 1)).toEqual(['A', 'B', 'C'].slice(0, Math.min(3, n)));
    expect(ids).toContain('up');
    expect(ids.includes('right')).toBe(n > 3);
    hud.input(press('C'));
    expect(call.onTrick).toHaveBeenCalledTimes(n >= 3 ? 1 : 0);
  });

  it('copes with a list of tricks that runs out while it is open', () => {
    let n = 7;
    hud.callPlay({ ...call, tricks: () => tricks(n), tricksLeft: () => n });
    hud.input(push(0, 1));
    hud.input(still);
    hud.input(push(-1, 0));
    expect(run(1).filter((id) => id.length === 1)).toEqual(['A']);
    n = 2;
    expect(run(1).filter((id) => id.length === 1)).toEqual(['A', 'B']);
    n = 0;
    expect(run(1)).toEqual(['START', 'up']);
    expect(hud.words(ui)).toMatch(/^No dirty tricks\./);
    hud.input(press('A'));
    expect(call.onTrick).not.toHaveBeenCalled();
  });
});
