/**
 * The hidden text says what the picture shows. Every screen is drawn, every word on it is noted, and
 * each one must be found in what a screen reader gets: the words, what the buttons do, the score.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { InputManager, emptySnapshot } from '../input/InputManager';
import type { Art } from './art';
import { UiHost, type Screen } from './host';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import {
  ArenaSelectScreen,
  MENU_ART,
  MatchUpScreen,
  ResultScreen,
  TeamSelectScreen,
} from './menus';
import type { Hands } from './device';
import { KEYS, TOUCH, apart, testArt, uiFor, unseen } from './testKit';
import { BANNERS, BAR, CALL, PAUSE, RESULTS, SCORE_ONLY, TRICK_PAGE } from './testScreens';
import { TITLE_ART, TitleScreen } from './titleScreen';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
});

const PAD: Hands = { ...KEYS, device: 'pad', brand: 'nintendo' };
const nothing = (): void => undefined;
const press = (button: 'A' | 'C' | 'START'): ReturnType<typeof emptySnapshot> => {
  const s = emptySnapshot();
  s.pressed[button] = true;
  return s;
};

function hudWith(setUp: (hud: MatchHud) => void, call: Partial<PlayCall> = {}): MatchHud {
  const hud = new MatchHud({
    bar: () => BAR,
    hints: () => PAUSE.hints,
    pauseItems: PAUSE.items.slice(1).map((label) => ({ label, run: nothing })),
  });
  const ids = (cards: typeof CALL.cards): { id: string; card: (typeof cards)[number] }[] =>
    [...cards, ...cards].map((card, i) => ({ id: `${i}`, card }));
  hud.callPlay({
    plays: ids(CALL.cards),
    tricks: () => ids(TRICK_PAGE.cards),
    tricksLeft: () => 4,
    playClock: () => 18,
    coach: '1',
    onPlay: nothing,
    onTrick: () => 'THE DEMON REF CANNOT BE BOUGHT',
    ...call,
  });
  setUp(hud);
  return hud;
}
const toTricks = (hud: MatchHud): void => hud.input({ ...emptySnapshot(), y: 1 });

const SCREENS: readonly (readonly [string, () => Screen])[] = [
  ['title', () => new TitleScreen(nothing)],
  ['pick your team', () => new TeamSelectScreen({ onDone: nothing, onBack: nothing })],
  [
    'pick a rival',
    () => {
      const s = new TeamSelectScreen({ home: 'ghouls', away: 'nightstalkers', onDone: nothing });
      s.input(press('A'), 0);
      return s;
    },
  ],
  ['pick the arena', () => new ArenaSelectScreen({ onDone: nothing, onBack: nothing })],
  [
    'match-up',
    () => new MatchUpScreen({ home: 'reapers', away: 'ghouls', onDone: nothing, onBack: nothing }),
  ],
  ...[...RESULTS, SCORE_ONLY].map((state) => {
    const make = (): Screen => new ResultScreen({ state, onDone: nothing, onOther: nothing });
    return [`result, ${state.rows.length ? state.tag : 'only the score'}`, make] as const;
  }),
  ['play call', () => hudWith(nothing)],
  ['no plays', () => hudWith(nothing, { plays: [], tricks: () => [] })],
  ['dirty tricks', () => hudWith(toTricks)],
  [
    'a trick refused',
    () =>
      hudWith((hud) => {
        toTricks(hud);
        hud.input(press('A'));
      }),
  ],
  ['during a play', () => hudWith((hud) => hud.clear())],
  ['pause', () => hudWith((hud) => hud.pause(true))],
  ...BANNERS.map((b) => {
    const make = (): Screen => hudWith((hud) => hud.announce(b));
    return [`banner ${b.words ?? b.kind}`, make] as const;
  }),
];

/** Signs that stand for a word. */
const MEANS: Readonly<Record<string, string>> = {
  '&': 'AND',
  VS: 'AGAINST',
  NO: 'REFUSED',
  '1ST': 'FIRST',
  '2ND': 'SECOND',
  '3RD': 'THIRD',
  '4TH': 'FOURTH',
  '↑': 'UP',
  '↓': 'DOWN',
  '←': 'LEFT',
  '→': 'RIGHT',
  QB: 'QUARTERBACK',
  RB: 'RUNNING',
  WR: 'WIDE',
  TE: 'TIGHT',
  DL: 'LINEMAN',
  LB: 'LINEBACKER',
  DB: 'DEFENSIVE',
};
/** Headings and ornaments: the sentences say the same without them. */
const ORNAMENT = new Set(['MATCH', 'STATS', '→', '-', '•']);

/** Words in capitals, without the marks around them. */
const words = (text: string): string[] =>
  text
    .toUpperCase()
    .split(/[\s-]+/)
    .map((w) => w.replace(/^[:(+]+|[.,:;!)]+$/g, ''))
    .filter(Boolean);

function seenAndSaid(screen: Screen, hands: Hands): { seen: string[]; said: Set<string> } {
  const ui = uiFor(hands === TOUCH ? [390, 844, 3] : [1366, 768, 1], art, hands);
  // only where the words are matters here, so nothing needs to be painted
  for (let f = 0; f < 30; f++) unseen(ui, () => screen.draw(ui, f / 30, 1 / 30));
  ui.s.notes = [];
  unseen(ui, () => screen.draw(ui, 1.7, 0));
  const seen = ui.s.notes
    .filter((n) => n.kind === 'text' && !apart(n, { x: 0, y: 0, w: ui.w, h: ui.h }))
    .flatMap((n) => words(n.text!));
  const said = [screen.words, screen.news, screen.actions, screen.facts]
    .map((say) => say?.call(screen, ui) ?? '')
    .join(' ');
  expect(said).not.toMatch(/undefined|null|NaN|\[object/);
  return { seen, said: new Set(words(said)) };
}

describe('what the picture shows is said', () => {
  for (const [device, hands] of [
    ['keys', KEYS],
    ['touch', TOUCH],
    ['pad', PAD],
  ] as const)
    it.each(SCREENS)(`%s, with ${device}`, (_, make) => {
      const { seen, said } = seenAndSaid(make(), hands);
      const silent = seen.filter(
        (w) => ![w, MEANS[w] ?? w].some((x) => ORNAMENT.has(x) || said.has(x)),
      );
      expect([...new Set(silent)]).toEqual([]);
    });
});

describe('the way to tricks and other pages', () => {
  it.each([
    ['keys', KEYS, 'W key', 'S key', 'D key'],
    ['touch', TOUCH, 'Tap', 'Tap', 'Tap'],
    ['pad', PAD, 'Pad up', 'Pad down', 'Pad right'],
  ] as const)('is told in the terms of the device: %s', (_, hands, up, down, right) => {
    const ui = uiFor([1366, 768, 1], art, hands);
    const plays = hudWith(nothing).words(ui);
    const tricks = `${down}: dirty tricks, 4 left, 2 set for this play.`;
    expect(plays.endsWith(` ${tricks} ${right}: more plays.`), plays).toBe(true);
    const others = hudWith(toTricks).words(ui);
    const back = `${up}: back to the plays.`;
    expect(others.endsWith(` ${back} ${right}: more tricks.`), others).toBe(true);
  });
});

describe('what the buttons do', () => {
  const page = (screen: Screen): { host: UiHost; tick: () => void; actions: () => string } => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = new UiHost({ parent, input: new InputManager(), art });
    host.show(screen);
    let now = performance.now();
    const tick = (): void => host.tick((now += 16));
    const actions = (): string =>
      host.live.root.querySelector('[data-testid="ui16-actions"]')!.textContent!;
    tick();
    return { host, tick, actions };
  };

  it('is said once when a menu opens, not again with every step', () => {
    const screen = new TeamSelectScreen({ onDone: nothing, onBack: nothing });
    const { host, tick, actions } = page(screen);
    expect(actions()).toMatch(
      /^Choices: Boneyard Reapers, .* A key, D key: move\. J key: choose\./,
    );
    const node = host.live.root.querySelector('[data-testid="ui16-actions"]')!;
    let [text, writes] = [node.textContent, 0];
    Object.defineProperty(node, 'textContent', {
      get: () => text,
      set: (value: string) => {
        text = value;
        writes++;
      },
    });
    for (let n = 0; n < 5; n++) {
      screen.tap(`team:${n % 2 ? 'ghouls' : 'nightstalkers'}`);
      tick();
    }
    expect(host.live.root.querySelector('[role="status"]')!.textContent).toContain('Nightstalkers');
    expect(writes).toBe(0);
    host.destroy();
  });

  it('follows the device and goes with its screen', () => {
    const { host, tick, actions } = page(
      new ArenaSelectScreen({ onDone: nothing, onBack: nothing }),
    );
    host.devices.hands = TOUCH;
    tick();
    expect(actions()).toMatch(/ Tap A: choose\. Tap B: back\.$/);
    host.devices.hands = PAD;
    tick();
    expect(actions()).toMatch(/ Pad left or right: move\. B button: choose\. A button: back\.$/);
    host.show({ draw: () => [] });
    expect(actions()).toBe('');
    host.destroy();
  });

  it('names only what works: no way back where the game gives none', () => {
    const ui = uiFor([1366, 768, 1], art);
    for (const [screen, first] of [
      [new TeamSelectScreen({ onDone: nothing }), true],
      [new ArenaSelectScreen({ onDone: nothing }), false],
      [new MatchUpScreen({ home: 'reapers', away: 'ghouls', onDone: nothing }), false],
      [new ResultScreen({ state: RESULTS[0]!, onDone: nothing }), false],
    ] as const) {
      const ids = (): string[] => screen.draw(ui, 9).map((h) => h.id);
      expect(ids()).toContain('A');
      expect(ids()).not.toContain('B');
      expect(screen.actions(ui)).not.toMatch(/K key/);
      if (!first) continue;
      // from the rival the way back leads to the own team
      screen.input(press('A'), 1);
      expect(ids()).toContain('B');
      expect(screen.actions(ui)).toContain('K key: back.');
    }
  });

  it('is part of the pause menu, with the buttons of the match', () => {
    const hud = hudWith((h) => h.pause(true));
    const ui = uiFor([1366, 768, 1], art);
    expect(hud.words(ui)).toBe('Time out. Resume, 1 of 4.');
    expect(hud.actions(ui)).toBe(
      'Choices: resume, restart, new teams, quit. W key, S key: move. J key: choose. P key: resume. In the match: W key, A key, S key, D key: steer. J key: dive tackle. K key: switch.',
    );
    hud.pause(false);
    expect(hud.actions(ui)).toBe('');
  });
});

describe('the score', () => {
  it('leaves with the match', () => {
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = new UiHost({ parent, input: new InputManager(), art });
    const now = performance.now();
    host.show(hudWith(nothing));
    host.tick(now + 16);
    expect(host.live.root.textContent).toContain('Nightstalkers 38');
    host.show(new TitleScreen(nothing));
    expect(host.live.root.textContent).toBe('');
    host.tick(now + 32);
    expect(host.live.root.textContent).toBe('Monster League. Press P key to start.');
    host.destroy();
  });
});

describe('ground that was lost', () => {
  it('is shown and said as such', () => {
    const [state] = RESULTS;
    const rows = [
      { label: 'PASSING', home: -12, away: 3, best: 'high' as const },
      { label: 'RUSHING', home: 20, away: 0, best: 'high' as const },
    ];
    const screen = new ResultScreen({ state: { ...state!, rows }, onDone: nothing });
    const ui = uiFor([1366, 768, 1], art);
    ui.s.notes = [];
    screen.draw(ui, 9);
    expect(ui.s.notes.map((n) => n.text)).toContain('-12');
    expect(screen.words()).toContain('Passing: minus 12 to 3.');
  });
});
