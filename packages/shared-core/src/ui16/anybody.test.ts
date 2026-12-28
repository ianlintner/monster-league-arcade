/**
 * Somebody who presses, pushes and touches without looking: on every screen, in any window, with keys,
 * a pad or a finger, while the game changes its lists, opens screens and lets the other player take
 * over. What happens then must be what was on show when the button went down, and nothing else. It
 * all goes through the real host and the real input.
 */
import { afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { getArena } from '../factions/index';
import {
  GAMEPAD_BUTTONS,
  InputManager,
  KEY_MAPS,
  type ArcadeButton,
  type InputSnapshot,
  type PlayerIndex,
} from '../input/InputManager';
import type { Art } from './art';
import type { Choice } from './cards';
import { buttonName, type Hands } from './device';
import { UiHost, type Screen } from './host';
import { HUD_ART, MatchHud, type PauseItem, type PlayCall } from './hud';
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
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: undefined });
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
const STATES = ['free', 'set', 'used'] as const;
const NONE = { A: false, B: false, C: false, START: false };
/** How the hidden text goes on after the name of a choice. */
const SAID = {
  free: '',
  set: ', set for this play',
  used: ', already used',
  play: ', run',
} as const;
type Team = (typeof TEAM_IDS)[number];

interface Tally {
  faults: string[];
  /** How often something was done, and how often a choice had gone before the game looked. */
  done: number;
  gone: number;
}

/** Plays with one screen after the other for a while. */
function anybody(seed: number, tally: Tally): void {
  const roll = dice(seed);
  const of = <T>(list: readonly T[]): T => list[roll(list.length)]!;
  const [w, h, dpr] = of(WINDOWS);
  Object.assign(window, { innerWidth: w, innerHeight: h, devicePixelRatio: dpr });
  const input = new InputManager();
  const own = !roll(2);
  /** Pictures from one look of the game to the next, and whether it draws before it looks. */
  const [every, late] = own ? [1, false] : [of([1, 1, 2, 4]), !roll(3)];
  const host = new UiHost({ parent: document.createElement('div'), input, art, poll: own });
  let who: PlayerIndex = 0;
  let names = of([KEYS, TOUCH, PAD]);
  host.devices.hands = names;
  const pads = [0, 1].map(() => Array.from({ length: 16 }, () => ({ pressed: false, value: 0 })));
  const plugged = pads.map((buttons) => ({ id: 'xbox', buttons, axes: [0, 0] }));
  Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => plugged });

  /** All hidden text of the last picture; empty until a new screen has one. */
  let shown = '';
  /** What was on show when each button went down, until the game has looked, and if it was a target. */
  const down = new Map<
    ArcadeButton | 'finger',
    { shown: string; names: Hands; offered?: boolean }
  >();
  const fault = (what: string): void => {
    const how = own ? 'polls' : `is fed every ${every}${late ? ', late' : ''}`;
    const at = [...down].map(([b, d]) => `${b} for ${d.shown || 'nothing'}`).join('; ');
    tally.faults.push(`seed ${seed}, ${how}: ${what}, pressed: ${at || 'nothing'}`);
  };
  /** Something was done. One of the buttons must have promised it; `@` is the name of that button. */
  const did = (words: string): void => {
    tally.done++;
    const said = [...down].some(([b, d]) =>
      d.shown.includes(b === 'finger' ? words : words.replace('@', buttonName(b, d.names))),
    );
    if (!said) fault(`did "${words}"`);
  };

  /** The match, while it is the screen on show. */
  const on: { hud?: MatchHud } = {};
  let [plays, tricks, lines]: [Choice[], Choice[], PauseItem[]] = [[], [], []];
  // two digits each, so that no name begins with another one
  let number = 10;
  const play = (): Choice => {
    const n = number++;
    return { id: `Play ${n}`, card: { title: `PLAY ${n}`, tag: 'RUN' } };
  };
  const trick = (id = `Trick ${number++}`, state = of(STATES)): Choice => ({
    id,
    card: { title: id.toUpperCase(), tag: '', trick: { icon: 1, blurb: 'Boom.', state } },
  });
  const line = (): PauseItem => {
    const label = `Line ${number++}`;
    return { label, run: () => did(`Time out. ${label},`) };
  };
  const some = <T>(make: () => T): T[] => Array.from({ length: roll(8) }, () => make());
  const deal = (): PlayCall => {
    [plays, tricks] = [some(play), some(trick)];
    return {
      plays,
      tricks: () => tricks,
      coach: of([null, plays[1]?.id, plays[4]?.id]),
      tricksLeft: () => 4,
      onPlay: (id) => did(`@: ${id}${SAID.play}`),
      onTrick: (id) => {
        const at = tricks.findIndex((c) => c.id === id);
        const { state } = tricks[at]!.card.trick!;
        did(`@: ${id}${SAID[state]}.`);
        if (state === 'used') fault(`${id} is used up`);
        if (roll(3)) return 'NOT NOW';
        tricks[at] = trick(id, state === 'set' ? 'free' : 'set');
        return true;
      },
    };
  };
  /** The names of what the buttons that went down since the last look were for. */
  const meant = (): string[] =>
    [...down].flatMap(([b, d]) => {
      const card = b === 'finger' ? '' : `${buttonName(b, d.names)}: `;
      return new RegExp(`${card}((Play|Trick) \\d+)|Time out\\. (Line \\d+)`).exec(d.shown) ?? [];
    });
  const nameOf = (x: Choice | PauseItem): string => ('id' in x ? x.id : x.label);
  /** One entry more, one less or another state, most often where somebody has just pressed. */
  const change = (): void => {
    const names = meant();
    const lists = [plays, tricks, lines] as const;
    const list = lists.find((l) => l.some((x) => names.includes(nameOf(x)))) ?? of(lists);
    const hit = list.findIndex((x) => names.includes(nameOf(x)));
    const at = hit >= 0 && roll(4) ? hit : roll(list.length + 1);
    if (!roll(3)) (list as unknown[]).splice(at, 0, [play, trick, line][lists.indexOf(list)]!());
    else if (list === tricks && tricks[at] && roll(2)) tricks[at] = trick(tricks[at].id);
    else list.splice(at, 1);
  };

  /** The team that was on show when the first step was left. */
  let home = '';
  const back = (): (() => void) | undefined => (roll(2) ? next : undefined);
  const pair = (): { home: Team; away: Team } => {
    const first = of(TEAM_IDS);
    return { home: first, away: of(TEAM_IDS.filter((id) => id !== first)) };
  };
  const SCREENS: readonly (() => Screen)[] = [
    () => new TitleScreen(() => (did(' to start.'), next())),
    () => {
      const onDone = (a: Team, b: Team): void => {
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
      lines = some(line);
      on.hud = new MatchHud({ bar: () => BAR, pauseItems: lines });
      on.hud.callPlay(deal());
      return on.hud;
    },
  ];
  let opened = 0;
  /** The game opens another screen. */
  function next(): void {
    opened++;
    shown = '';
    down.clear();
    on.hud = undefined;
    const screen = of(SCREENS)();
    // without the work of painting it
    const draw = screen.draw.bind(screen);
    screen.draw = (ui, t, dt) => unseen(ui, () => draw(ui, t, dt));
    host.show(screen);
  }

  let way: (typeof WAYS)[number] | null = null;
  const push = (to: typeof way): void => {
    for (const dir of WAYS) input.setKey(KEY_MAPS[who][dir][0]!, dir === to);
    way = to;
  };
  const press = (b: ArcadeButton, player: PlayerIndex): void => {
    const button = pads[player]![GAMEPAD_BUTTONS[b]]!;
    if (roll(3)) for (const on of [true, false]) input.setKey(KEY_MAPS[player][b][0]!, on);
    // nobody can press what is still down
    else if (button.pressed) return;
    // a pad is only heard when it is asked; this one is let go after the next picture
    else button.pressed = true;
    if (player === who) down.set(b, { shown, names, offered: host.hots.some((t) => t.id === b) });
  };
  const touch = (): string | null => {
    // the middle of a pixel: on the line between two targets rounding would decide
    const [x, y] = [roll(host.grid.w) + 0.5, roll(host.grid.h) + 0.5];
    const id = pick(host.hots, x, y);
    const row = /^item:(\d+)$/.exec(id ?? '')?.[1];
    const item = row && /Choices: ([^.]+)\./.exec(shown)?.[1]?.split(', ')[Number(row)];
    if (item) down.set('finger', { shown: `Time out. L${item.slice(1)},`, names });
    else down.set(BUTTONS.find((b) => b === id) ?? 'finger', { shown, names, offered: true });
    const at = { clientX: x * host.grid.css, clientY: y * host.grid.css, pointerId: 1, button: 0 };
    for (const type of ['pointerdown', 'pointerup'])
      host.glass.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), at));
    down.delete('finger');
    return id;
  };

  /** Now and then the game does something for its own reasons. */
  let alone = true;
  const sometimes = (odds: number, act: () => void): void => {
    if (roll(odds)) return;
    alone = false;
    act();
  };
  const handOver = (): void => {
    push(null);
    who = who ? 0 : 1;
    host.handTo(who);
    down.clear();
  };
  /** How many of the choices that were pressed are not there any more. */
  const count = (): void => {
    const names = [plays, tricks, lines].flat().map(nameOf);
    if (on.hud?.choosing || on.hud?.paused)
      tally.gone += meant().filter((name) => / \d+$/.test(name) && !names.includes(name)).length;
  };
  /** The card of the one button that went down, when nothing has happened to it: it must be done. */
  const due = (): string | null => {
    const [first, more] = [...down];
    if (!first || more || !first[1].offered || !on.hud?.choosing) return null;
    const card = new RegExp(`${buttonName(first[0] as ArcadeButton, first[1].names)}: ([^.]+)`);
    const face = card.exec(first[1].shown)?.[1] ?? '';
    const there = [...plays, ...tricks].some(
      ({ id, card: { trick: t } }) => face === `${id}${SAID[t?.state ?? 'play']}`,
    );
    return there && shown.includes(`: ${face}.`) ? face : null;
  };
  /** Do what makes the interface look at the input, and see to it that no press gets lost. */
  const heard = (act: () => void): void => {
    count();
    const [must, before] = [due(), tally.done];
    act();
    if (must && tally.done === before) fault(`lost the press on ${must}`);
    down.clear();
  };
  const given: { last?: InputSnapshot } = {};
  const look = (): void => {
    const both = [input.poll(0), input.poll(1)] as const;
    const snap = (given.last = both[who]);
    // a game may open a screen and hand on the snapshot it has used
    sometimes(60, next);
    heard(() => host.feed(snap));
  };

  next();
  let rest = false;
  for (let f = 0; f < 300; f++) {
    const state = (): string => [shown, tally.done, opened].join();
    const before = state();
    alone = true;
    let touched: string | null = null;
    /** A button that is on show and was pressed with a key or on a pad. */
    let pressed: string | null = null;
    const looks = own ? 0 : f % every ? 0 : of([1, 1, 1, 1, 2, 3]);
    for (let turn = 0; turn < Math.max(1, looks); turn++) {
      if (!roll(6)) push(roll(2) ? of(WAYS) : null);
      if (!roll(4)) {
        const b = of(BUTTONS);
        press(b, who);
        if (down.get(b)?.offered) pressed = b;
      }
      // a finger, when the stick was at rest and no other finger has just been there
      else if (rest && !way && !turn && !roll(2)) touched = touch();
      if (!roll(12)) press(of(BUTTONS), who ? 0 : 1);
      sometimes(down.size ? 4 : 20, change);
      if (looks && !late) look();
    }
    // between two looks a game may hand on the last one, as it was or without its presses
    const { last } = given;
    if (last && !looks && !own && roll(3)) host.feed(roll(2) ? last : { ...last, pressed: NONE });
    const { hud } = on;
    if (hud) {
      sometimes(150, () =>
        hud.announce({ kind: of(['penalty', 'trick'] as const), team: 'ghouls' }),
      );
      sometimes(200, () => hud.pause(true));
      if (!hud.calling) sometimes(20, () => hud.callPlay(deal()));
    }
    sometimes(120, handOver);
    const first = /^Pick your team: ([^,]+),/.exec(shown)?.[1];
    now += 1000 / 60;
    if (own) heard(() => host.tick(now));
    else host.tick(now);
    shown = host.live.root.textContent!;
    names = host.devices.hands;
    if (first && shown.startsWith('Pick a rival')) home = first;
    if (looks && late) look();
    const prompt = own || (every === 1 && looks === 1 && !late);
    if ((touched ?? pressed) && alone && prompt && before === state())
      fault(`${touched ? 'a touch' : 'a press'} on ${touched ?? pressed} did nothing`);
    rest = !way && !touched;
    for (const pad of pads) for (const b of pad) b.pressed = false;
    // and it is seen to be up before it can go down again
    input.sampleGamepads();
    const view = { x: 0, y: 0, w: host.grid.w, h: host.grid.h };
    if (!host.hots.every((spot) => within(view, spot.seen) && within(view, spot.box)))
      fault('a target outside the window');
    if (/undefined|NaN/.test(shown)) fault('no words');
  }
  host.destroy();
}

it('whatever anybody presses at any moment, it does what was on show and nothing else', () => {
  const tally: Tally = { faults: [], done: 0, gone: 0 };
  for (let seed = 1; seed <= 100; seed++) anybody(seed, tally);
  expect(tally.faults.slice(0, 5), `${tally.faults.length} faults`).toEqual([]);
  expect(tally.done, 'things done').toBeGreaterThan(500);
  expect(tally.gone, 'choices that went away under the finger').toBeGreaterThan(50);
});
