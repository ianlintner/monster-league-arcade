/**
 * Somebody who presses, pushes and touches without looking: on every screen, in any window, with
 * any lists, and more than once between two pictures. What happens then must be what was on show at
 * that moment, and nothing else. It all goes through the real host and the real input.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getArena } from '../factions/index';
import { InputManager, KEY_MAPS, type ArcadeButton } from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { buttonName } from './device';
import { UiHost, type Screen } from './host';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import {
  ArenaSelectScreen,
  MENU_ART,
  MatchUpScreen,
  ResultScreen,
  TeamSelectScreen,
} from './menus';
import { teamName } from './speak';
import { TEAM_IDS } from './teams';
import { KEYS, PAD, TOUCH, WINDOWS, testArt, unseen, within } from './testKit';
import { BAR, RESULTS, SCORE_ONLY } from './testScreens';
import { TITLE_ART, TitleScreen } from './titleScreen';
import { pick } from './ui';

let art: Art;
let now = 0;
const { innerWidth, innerHeight, devicePixelRatio } = window;
beforeAll(async () => {
  art = testArt();
  await art.load([...HUD_ART, ...MENU_ART, ...TITLE_ART]);
});
beforeEach(() => {
  now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
});
afterEach(() => {
  vi.restoreAllMocks();
  Object.assign(window, { innerWidth, innerHeight, devicePixelRatio });
});

/** The same row of numbers for the same seed. */
function dice(seed: number): (sides: number) => number {
  let s = seed;
  return (sides) => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) % sides;
  };
}

const BUTTONS = ['A', 'B', 'C', 'START'] as const satisfies readonly ArcadeButton[];
const WAYS = ['left', 'right', 'up', 'down'] as const;
const LINES = ['Resume', 'Restart', 'Quit'];

/** Plays with one screen after the other for a while; returns how often something was done. */
function anybody(seed: number, faults: string[]): number {
  const roll = dice(seed);
  const of = <T>(list: readonly T[]): T => list[roll(list.length)]!;
  const [w, h, dpr] = of(WINDOWS);
  Object.assign(window, { innerWidth: w, innerHeight: h, devicePixelRatio: dpr });
  const input = new InputManager();
  const own = !roll(2);
  const host = new UiHost({ parent: document.createElement('div'), input, art, poll: own });
  let names = of([KEYS, TOUCH, PAD]);
  host.devices.hands = names;

  /** All hidden text of the last picture; empty until a new screen has one. */
  let shown = '';
  let button: ArcadeButton | null = null;
  let done = 0;
  const fault = (what: string): void => {
    faults.push(
      `seed ${seed}, ${own ? 'polls' : 'is fed'}: ${what}, on show: ${shown || 'nothing'}`,
    );
  };
  const did = (words: string): void => {
    done++;
    if (!shown.includes(words)) fault(`did "${words}" with ${button}`);
  };

  /** The match, while it is the screen on show. */
  const on: { hud?: MatchHud } = {};
  let states: ('free' | 'set' | 'used')[] = [];
  const tricks = (): Choice[] =>
    states.map((state, i) => ({
      id: `Trick ${i}`,
      card: { title: `TRICK ${i}`, tag: '', trick: { icon: i, blurb: 'Boom.', state } },
    }));
  const deal = (): PlayCall => {
    states = Array.from({ length: roll(8) }, () => of(['free', 'set', 'used'] as const));
    return {
      plays: Array.from({ length: roll(8) }, (_, i) => ({
        id: `Play ${i}`,
        card: { title: `PLAY ${i}`, tag: 'RUN' },
      })),
      tricks,
      coach: of([null, 'Play 1', 'Play 4']),
      tricksLeft: () => 4,
      onPlay: (id) => did(`${buttonName(button!, names)}: ${id}`),
      onTrick: (id) => {
        did(`${buttonName(button!, names)}: ${id}`);
        return roll(3) ? true : 'NOT NOW';
      },
    };
  };

  /** The team that was on show when the first step was left. */
  let home = '';
  const back = (): (() => void) | undefined => (roll(2) ? next : undefined);
  const pair = (): { home: (typeof TEAM_IDS)[number]; away: (typeof TEAM_IDS)[number] } => {
    const first = of(TEAM_IDS);
    return { home: first, away: of(TEAM_IDS.filter((id) => id !== first)) };
  };
  const SCREENS: readonly (() => Screen)[] = [
    () => new TitleScreen(() => (did(' to start.'), next())),
    () => {
      const onDone = (a: (typeof TEAM_IDS)[number], b: (typeof TEAM_IDS)[number]): void => {
        did(`Pick a rival: ${teamName(b)}`);
        if (teamName(a) !== home || a === b) fault(`${teamName(a)} instead of ${home}`);
        next();
      };
      return new TeamSelectScreen({ ...(roll(2) ? pair() : {}), onDone, onBack: back() });
    },
    () => {
      const onBack = back();
      const onDone = (id: Parameters<typeof getArena>[0]): void => {
        did(`Pick the arena: ${getArena(id).name}`);
        next();
      };
      return new ArenaSelectScreen({ onDone, onBack });
    },
    () =>
      new MatchUpScreen({ ...pair(), onDone: () => (did(' against '), next()), onBack: back() }),
    () => {
      const state = of([...RESULTS, SCORE_ONLY]);
      return new ResultScreen({ state, onDone: () => (did(' score.'), next()), onOther: back() });
    },
    () => {
      const line = (label: string) => ({ label, run: () => did(`${label},`) });
      on.hud = new MatchHud({ bar: () => BAR, pauseItems: LINES.slice(1).map(line) });
      on.hud.callPlay(deal());
      return on.hud;
    },
  ];
  /** The game opens another screen. */
  function next(): void {
    shown = '';
    on.hud = undefined;
    const screen = of(SCREENS)();
    // without the work of painting it
    const draw = screen.draw.bind(screen);
    screen.draw = (ui, t, dt) => unseen(ui, () => draw(ui, t, dt));
    host.show(screen);
  }

  let way: (typeof WAYS)[number] | null = null;
  const push = (to: typeof way): void => {
    for (const dir of WAYS) input.setKey(KEY_MAPS[0][dir][0]!, dir === to);
    way = to;
  };
  const touch = (): string | null => {
    // the middle of a pixel: on the line between two targets rounding would decide
    const [x, y] = [roll(host.grid.w) + 0.5, roll(host.grid.h) + 0.5];
    const id = pick(host.hots, x, y);
    if (id?.startsWith('item:')) shown += `${LINES[Number(id.slice(5))]},`;
    if (BUTTONS.some((b) => b === id)) button = id as ArcadeButton;
    const at = { clientX: x * host.grid.css, clientY: y * host.grid.css, pointerId: 1, button: 0 };
    for (const type of ['pointerdown', 'pointerup'])
      host.canvas.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), at));
    return id;
  };

  /** Now and then the game does something for its own reasons. */
  let alone = true;
  const sometimes = (odds: number, act: () => void): void => {
    if (roll(odds)) return;
    alone = false;
    act();
  };

  next();
  let rest = false;
  for (let f = 0; f < 300; f++) {
    const before = [shown, done].join();
    alone = true;
    let touched: string | null = null;
    const looks = own ? 1 : of([1, 1, 1, 1, 2, 3]);
    for (let look = 0; look < looks; look++) {
      if (!roll(6)) push(roll(2) ? of(WAYS) : null);
      button = roll(4) ? null : of(BUTTONS);
      if (button) for (const down of [true, false]) input.setKey(KEY_MAPS[0][button][0]!, down);
      // a finger, when the stick was at rest and no other finger has just been there
      else if (rest && !way && !look && !roll(2)) touched = touch();
      if (own) continue;
      const snap = input.poll(0);
      // a game may open a screen and hand on the snapshot it has used
      sometimes(60, next);
      host.feed(snap);
    }
    const { hud } = on;
    if (hud) {
      sometimes(150, () =>
        hud.announce({ kind: of(['penalty', 'trick'] as const), team: 'ghouls' }),
      );
      sometimes(200, () => hud.pause(true));
      if (!hud.calling) sometimes(20, () => hud.callPlay(deal()));
    }
    const first = /^Pick your team: ([^,]+),/.exec(shown)?.[1];
    now += 1000 / 60;
    host.tick(now);
    shown = host.live.root.textContent!;
    names = host.devices.hands;
    if (first && shown.startsWith('Pick a rival')) home = first;
    if (touched && alone && looks === 1 && before === [shown, done].join())
      fault(`a touch on ${touched} did nothing`);
    rest = !way && !touched;
    const view = { x: 0, y: 0, w: host.grid.w, h: host.grid.h };
    if (!host.hots.every((spot) => within(view, spot.seen) && within(view, spot.box)))
      fault('a target outside the window');
    if (/undefined|NaN/.test(shown)) fault('no words');
  }
  host.destroy();
  return done;
}

it('whatever anybody presses at any moment, it does what was on show and nothing else', () => {
  const faults: string[] = [];
  let done = 0;
  for (let seed = 1; seed <= 80; seed++) done += anybody(seed, faults);
  expect(faults.slice(0, 5), `${faults.length} faults`).toEqual([]);
  expect(done, 'things done').toBeGreaterThan(500);
});
