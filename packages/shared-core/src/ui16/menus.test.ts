/** The menus in a player's hands: every button, push and touch does what the picture promises. */
import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { ARENAS } from '../factions/index';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import type { Screen } from './host';
import {
  ArenaSelectScreen,
  MENU_ART,
  MatchUpScreen,
  ResultScreen,
  TeamSelectScreen,
} from './menus';
import { testArt, uiFor } from './testKit';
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
    s.input(press('A'), 5);
    expect(s.state).toMatchObject({ step: 'away', moved: 0 });
    s.draw(ui, 6);
    expect(s.state.moved).toBeCloseTo(1);
    s.input(press('B'), 7);
    expect(s.state).toMatchObject({ step: 'home', moved: 0 });
  });
});
