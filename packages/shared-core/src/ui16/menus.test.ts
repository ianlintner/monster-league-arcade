/** The menus in a player's hands: every button, push and touch does what the picture promises. */
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ARENAS } from '../factions/index';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { KNOB } from './frame';
import type { Screen } from './host';
import {
  ArenaSelectScreen,
  MENU_ART,
  MatchUpScreen,
  ResultScreen,
  TeamSelectScreen,
} from './menus';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import {
  KEYS,
  PAD,
  TOUCH,
  WINDOWS,
  apart,
  sizeName,
  testArt,
  uiFor,
  unseen,
  within,
} from './testKit';
import { RESULTS } from './testScreens';
import { TEAM_IDS } from './teams';
import type { Ui } from './ui';

let art: Art;
let ui: Ui;
beforeAll(async () => {
  art = testArt();
  await art.load(MENU_ART);
  ui = uiFor([1366, 768, 1], art);
});

const press = (name: ArcadeButton): InputSnapshot => {
  const s = emptySnapshot();
  s.pressed[name] = true;
  return s;
};
const push = (x: number, y: number): InputSnapshot => ({ ...emptySnapshot(), x, y });
/** Push once and let go again, `t` seconds after the screen opened. */
const step = (s: Screen, x: number, y: number, t: number): void => {
  s.input!(push(x, y), t);
  s.input!(emptySnapshot(), t + 0.05);
};

type Go = () => void;
const SCREENS: readonly (readonly [string, (on: Go, back?: Go) => Screen])[] = [
  ['the arena', (onDone, onBack) => new ArenaSelectScreen({ onDone, onBack })],
  [
    'the match-up',
    (onDone, onBack) => new MatchUpScreen({ home: 'reapers', away: 'ghouls', onDone, onBack }),
  ],
  ['the result', (onDone, onOther) => new ResultScreen({ state: RESULTS[0]!, onDone, onOther })],
];

describe.each(SCREENS)('%s', (_, make) => {
  it('goes on with A or Start, back with B, and nowhere with C or nothing', () => {
    const [on, back] = [vi.fn<Go>(), vi.fn<Go>()];
    const s = make(on, back);
    const went = (): number[] => [on.mock.calls.length, back.mock.calls.length];
    s.input!(emptySnapshot(), 1);
    s.input!(press('C'), 1);
    expect(went()).toEqual([0, 0]);
    s.input!(press('A'), 1);
    expect(went()).toEqual([1, 0]);
    s.input!(press('START'), 1);
    expect(went()).toEqual([2, 0]);
    s.input!(press('B'), 1);
    expect(went()).toEqual([2, 1]);
    expect(s.draw(ui, 2, 0).map((h) => h.id)).toContain('B');
    expect(s.actions!(ui)).toContain('K key:');
  });

  it('neither shows nor says a way back where there is none', () => {
    const on = vi.fn<Go>();
    const s = make(on);
    s.input!(press('B'), 1);
    expect(on).not.toHaveBeenCalled();
    expect(s.draw(ui, 2, 0).map((h) => h.id)).not.toContain('B');
    expect(s.actions!(ui)).not.toContain('K key:');
  });
});

describe('the footer', () => {
  const steer: Prompt = { dirs: ['left', 'right'], label: 'CHANGE' };
  const prompts: readonly Prompt[] = [
    steer,
    { button: 'A', label: 'PICK' },
    { button: 'B', label: 'BACK' },
  ];

  it.each([
    // a cap for each way on a keyboard, one cross on a pad; a finger goes straight to a card
    ['keys', KEYS, { CHANGE: 2, PICK: 1, BACK: 1 }],
    ['pad', PAD, { CHANGE: 1, PICK: 1, BACK: 1 }],
    ['touch', TOUCH, { PICK: 1, BACK: 1 }],
  ])('has the badges of every word in front of it: %s', (_, hands, badges) => {
    const wide = uiFor([1366, 768, 1], art, hands);
    wide.s.notes = [];
    const hots = unseen(wide, () => drawFooter(wide, prompts));
    expect(hots.map((h) => h.id)).toEqual(['A', 'B']);
    const words = wide.s.notes.filter((n) => Object.keys(badges).includes(n.text));
    const small = wide.s.notes.filter((n) => n.kind !== 'text' && n.w < 40);
    // a badge is lower than the bones between two buttons
    const signs = small.filter((n) => n.h < 22);
    let from = 0;
    const found = words.map((word) => {
      const mine = signs.filter((p) => p.x >= from && p.x < word.x);
      for (const p of mine) {
        expect(p.x, 'clear of the one before').toBeGreaterThanOrEqual(from);
        expect(Math.abs(p.y + p.h / 2 - (word.y + word.h / 2)), 'on one line').toBeLessThan(2);
        from = p.x + p.w;
      }
      expect(word.x - from, 'close to its word').toBeGreaterThan(2);
      expect(word.x - from).toBeLessThan(9);
      from = word.x + word.w;
      const target = hots.find((h) => h.id === prompts.find((q) => q.label === word.text)!.button);
      // a touch counts from the badge to the end of the word
      if (target) expect([...mine, word].every((n) => within(target.seen, n))).toBe(true);
      return [word.text, mine.length];
    });
    expect(Object.fromEntries(found)).toEqual(badges);
    expect(signs).toHaveLength(found.reduce((n, [, m]) => n + Number(m), 0));
    const bones = small.filter((n) => n.h >= 22);
    expect(bones, 'one between each two').toHaveLength(found.length - 1);
    for (const n of [...signs, ...words]) expect(bones.every((b) => apart(b, n))).toBe(true);
  });

  it('is inside every window, clear of a notch, with all buttons, at the height screens leave free', () => {
    const long: Prompt[] = [steer, { button: 'A', label: 'SECOND HALF' }, prompts[2]!];
    for (const size of WINDOWS)
      for (const hands of [KEYS, PAD, TOUCH])
        for (const notch of [0, 24]) {
          const side = size[0] > size[1] ? notch : 0;
          const safe = { top: 0, right: side, bottom: notch / 2, left: side };
          const at = uiFor(size, art, hands, { safe });
          const name = `${sizeName(size)} ${hands.device} ${notch}`;
          const hots = drawFooter(at, long);
          expect(
            hots.map((h) => h.id),
            name,
          ).toEqual(['A', 'B']);
          const [go, back] = [hots[0]!.seen, hots[1]!.seen];
          expect(back.x - go.x - go.w, `${name}: air between two buttons`).toBeGreaterThan(1);
          const inked = [...at.s.data.keys()].filter((n) => at.s.data[n] !== 0);
          const columns = inked.map((n) => n % at.w).sort((a, b) => a - b);
          const low = at.h - safe.bottom;
          expect(Math.floor(inked[0]! / at.w), name).toBe(low - stripHeight(at) - KNOB * 2 - 1);
          expect(Math.floor(inked.at(-1)! / at.w), name).toBeLessThan(low);
          expect(columns[0], name).toBeGreaterThanOrEqual(side);
          expect(columns.at(-1), name).toBeLessThan(at.w - side);
        }
  });

  it('is not there when there is no button to name', () => {
    for (const size of WINDOWS)
      for (const none of [[], [steer]]) {
        const empty = uiFor(size, art, TOUCH);
        expect(drawFooter(empty, none)).toEqual([]);
        expect(empty.s.data.every((c) => c === 0)).toBe(true);
      }
  });
});

describe('choosing the arena', () => {
  const ids = ARENAS.map((a) => a.id);
  let onDone: Mock<(arena: string) => void>;
  let s: ArenaSelectScreen;
  const now = (): string => ARENAS.find((a) => s.words().includes(a.name))!.id;
  beforeEach(() => {
    onDone = vi.fn<(arena: string) => void>();
    s = new ArenaSelectScreen({ onDone });
  });

  it('moves by one card for each push, both ways and round the end, and not by itself', () => {
    expect(now()).toBe(ids[0]);
    const seen: string[] = [];
    const pushes = [
      [1, 0],
      [0, 1],
      [0, 1],
      [-1, 0],
      [0, -1],
      [0, 0],
    ] as const;
    pushes.forEach(([x, y], n) => {
      step(s, x, y, n);
      seen.push(now());
    });
    expect(seen).toEqual([ids[1], ids[2], ids[0], ids[2], ids[1], ids[1]]);
  });

  it('shows an arena on the first touch and takes it on the second', () => {
    s.tap('team:ghouls');
    s.tap('arena:moon');
    expect(now()).toBe(ids[0]);
    s.tap(`arena:${ids[2]}`);
    expect(now()).toBe(ids[2]);
    expect(onDone).not.toHaveBeenCalled();
    s.draw(ui);
    s.tap(`arena:${ids[2]}`);
    expect(onDone).toHaveBeenCalledExactlyOnceWith(ids[2]);
  });
});

describe('choosing a team', () => {
  it('moves sideways only', () => {
    const s = new TeamSelectScreen({ onDone: vi.fn() });
    const pushes = [
      [0, 1],
      [0, -1],
      [1, 0],
      [1, 0],
      [-1, 0],
      [0, 1],
    ] as const;
    // looked at after every push: four wrong moves would end where they began
    const seen = pushes.map(([x, y], n) => {
      step(s, x, y, n + 1);
      return TEAM_IDS.indexOf(s.state.team);
    });
    expect(seen).toEqual([0, 0, 1, 2, 1, 1]);
  });

  it('offers only the teams it is given, and with two of them there is no rival to pick', () => {
    const onDone = vi.fn();
    const teams = ['reapers', 'deadskins'] as const;
    // the team of the last visit is not on offer any more
    const s = new TeamSelectScreen({ home: 'ghouls', away: 'ghouls', teams, onDone });
    expect(s.state.team).toBe('reapers');
    const ids = s.draw(ui, 0).map((h) => h.id);
    expect(ids.filter((id) => id.startsWith('team:'))).toEqual(['team:reapers', 'team:deadskins']);
    step(s, 1, 0, 1);
    expect(s.state.team).toBe('deadskins');
    step(s, 1, 0, 2);
    expect(s.state.team, 'round the end of the list').toBe('reapers');
    step(s, 1, 0, 3);
    s.draw(ui, 4);
    s.input(press('A'), 5);
    expect(onDone).toHaveBeenCalledExactlyOnceWith('deadskins', 'reapers');
    expect(s.actions(ui)).not.toContain('Ghouls');
  });

  it('starts the entrance of a captain when he comes up, by push, by touch and by step', () => {
    const s = new TeamSelectScreen({ onDone: vi.fn(), onBack: vi.fn() });
    s.draw(ui, 3);
    expect(s.state.moved).toBe(3);
    s.input(push(1, 0), 3.2);
    expect(s.state.moved).toBe(0);
    s.draw(ui, 3.7);
    expect(s.state.moved).toBeCloseTo(0.5);
    s.tap('team:nightstalkers');
    expect(s.state.moved).toBe(0);
    s.draw(ui, 4);
    s.input(press('A'), 5);
    expect(s.state).toMatchObject({ step: 'away', moved: 0 });
    s.draw(ui, 6);
    expect(s.state.moved).toBeCloseTo(1);
    s.input(press('B'), 7);
    expect(s.state).toMatchObject({ step: 'home', moved: 0 });
  });
});
