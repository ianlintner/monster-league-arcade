/** What a finger hits: every target answers for itself, where its picture is, while things move too. */
import { beforeAll, describe, expect, it } from 'vitest';
import { ARENAS } from '../factions/index';
import type { Art } from './art';
import { HUD_ART } from './hud';
import { MENU_ART } from './menus';
import { drawMatchUp } from './matchup';
import { drawPause } from './pause';
import { drawPlayCall, type PlayCallState } from './playcall';
import { drawArenaSelect, drawTeamSelect } from './select';
import type { Rect } from './surface';
import { TEAM_IDS } from './teams';
import { KEYS, SWEEP, TOUCH, WINDOWS, sizeName, testArt, uiFor } from './testKit';
import { drawTitleScreen, TITLE_ART } from './titleScreen';
import { hot, pick, type Hot, type Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...HUD_ART, ...MENU_ART, ...TITLE_ART]);
});

const card = (title: string): PlayCallState['cards'][number] => ({ title, tag: 'RUN' });
const CALL: PlayCallState = {
  cards: [card('INSIDE GORE RUN'), card('QUICK SLANTS'), card('POST CORNER')],
  gold: 1,
  showing: 'plays',
  more: true,
  tricksLeft: 3,
  since: 9,
};

/** The targets of a screen without the work of painting it. */
function targets(ui: Ui, draw: (ui: Ui) => readonly Hot[]): readonly Hot[] {
  let hots: readonly Hot[] = [];
  ui.s.clip({ x: 0, y: 0, w: 0, h: 0 }, () => (hots = draw(ui)));
  return hots;
}

/** Points all over a box, its edges included. */
function* points({ x, y, w, h }: Rect): Generator<[number, number]> {
  for (const u of [0, 0.25, 0.5, 0.75, 1])
    for (const v of [0, 0.25, 0.5, 0.75, 1])
      yield [x + Math.min(w - 0.01, u * w), y + Math.min(h - 0.01, v * h)];
}
const apart = (a: Rect, b: Rect): boolean =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

/** Nothing in the list hides another target, reaches out of the window or answers for another. */
function faults(ui: Ui, hots: readonly Hot[]): string[] {
  const out: string[] = [];
  hots.forEach((h, i) => {
    const { seen, box } = h;
    if (seen.w <= 0 || seen.h <= 0) out.push(`${h.id} has nothing to see`);
    for (const b of [seen, box])
      if (b.x < 0 || b.y < 0 || b.x + b.w > ui.w || b.y + b.h > ui.h)
        out.push(`${h.id} reaches out of the window`);
    for (const other of hots.slice(i + 1))
      if (!apart(seen, other.seen)) out.push(`${h.id} lies under ${other.id}`);
    for (const [x, y] of points(seen)) {
      const got = pick(hots, x, y);
      if (got !== h.id) out.push(`${h.id} answers ${got} at ${Math.round(x)}, ${Math.round(y)}`);
    }
  });
  return [...new Set(out)];
}

const FRAMES = Array.from({ length: 40 }, (_, i) => i / 60);

describe('one target', () => {
  const ui = (): Ui => uiFor([390, 844, 3], art, TOUCH);

  it('is finger-sized around a whole picture', () => {
    const [got] = hot(ui(), 'A', { x: 100, y: 100, w: 10, h: 10 });
    expect(got!.seen).toEqual({ x: 100, y: 100, w: 10, h: 10 });
    expect(Math.min(got!.box.w, got!.box.h) * ui().css).toBeGreaterThanOrEqual(44);
  });

  it('is only what can be seen of a picture that is cut off, and nothing when it is outside', () => {
    const { w, h } = ui();
    const [low] = hot(ui(), 'A', { x: 40, y: h - 10, w: 100, h: 80 });
    expect(low!.box).toEqual({ x: 40, y: h - 10, w: 100, h: 10 });
    expect(hot(ui(), 'A', { x: 40, y: h, w: 100, h: 80 })).toEqual([]);
    expect(hot(ui(), 'A', { x: w + 3, y: 5, w: 10, h: 10 })).toEqual([]);
    expect(hot(ui(), 'A', { x: 0, y: 50, w: 50, h: 50 }, { x: 0, y: 0, w, h: 50 })).toEqual([]);
  });

  it('never takes a touch from the picture of its neighbour; between two margins the nearer wins', () => {
    const list = [
      ...hot(ui(), 'A', { x: 100, y: 100, w: 10, h: 10 }),
      ...hot(ui(), 'B', { x: 114, y: 100, w: 10, h: 10 }),
    ];
    expect(pick(list, 109, 105)).toBe('A');
    expect(pick(list, 115, 105)).toBe('B');
    expect(pick(list, 111, 105)).toBe('A');
    expect(pick(list, 113, 105)).toBe('B');
    expect(pick(list, 60, 105)).toBeNull();
  });
});

describe('the play call under a finger', () => {
  const cases: [string, Partial<PlayCallState>, (t: number) => Partial<PlayCallState>][] = [
    ['coming in', {}, (t) => ({ since: t, open: t })],
    ['turning a page', { open: 5 }, (t) => ({ since: t })],
    ['the tricks', { showing: 'tricks', open: 5, gold: null }, (t) => ({ since: t })],
    ['leaving', { open: 5 }, (t) => ({ called: t })],
  ];

  it.each(cases)('has every target where its picture is while %s', (_, fixed, at) => {
    const bad: string[] = [];
    for (const size of [...WINDOWS, ...SWEEP])
      for (const t of FRAMES) {
        const ui = uiFor(size, art, TOUCH);
        const hots = targets(ui, () => drawPlayCall(ui, { ...CALL, ...fixed, ...at(t) }));
        for (const f of faults(ui, hots)) bad.push(`${sizeName(size)} after ${t.toFixed(2)} s: ${f}`);
      }
    expect(bad.slice(0, 5)).toEqual([]);
  });

  it('keeps the strip under the thumb: it answers in every frame of a page turn', () => {
    for (const size of WINDOWS) {
      const ui = uiFor(size, art, TOUCH);
      const rest = targets(ui, () => drawPlayCall(ui, { ...CALL, open: 5 }));
      for (const id of ['down', 'right']) {
        const { seen } = rest.find((h) => h.id === id)!;
        for (const since of FRAMES) {
          const hots = targets(ui, () => drawPlayCall(ui, { ...CALL, open: 5, since }));
          for (const [x, y] of points(seen)) expect(pick(hots, x, y), sizeName(size)).toBe(id);
        }
      }
    }
  });

  it('shows a card nowhere but above the strip, and only there it can be touched', () => {
    const ui = uiFor([390, 844, 3], art, TOUCH);
    const hots = targets(ui, () => drawPlayCall(ui, { ...CALL, since: 0, open: 5 }));
    expect(hots.map((h) => h.id).sort()).toEqual(['down', 'right']);
    expect(targets(ui, () => drawPlayCall(ui, { ...CALL, since: 0, open: 0 }))).toEqual([]);
    expect(targets(ui, () => drawPlayCall(ui, { ...CALL, called: 0 }))).toEqual([]);
  });

  it.each([0.1, 0.16, 0.24, 9])('has solid pixels under every target after %s s', (t) => {
    for (const size of WINDOWS.slice(0, 4)) {
      const ui = uiFor(size, art, TOUCH);
      const hots = drawPlayCall(ui, { ...CALL, since: t, open: t });
      expect(hots.length).toBeGreaterThan(0);
      for (const { id, seen } of hots) {
        let solid = 0;
        for (let y = seen.y; y < seen.y + seen.h; y++)
          for (let x = seen.x; x < seen.x + seen.w; x++)
            if (ui.s.get(x, y) >>> 24 === 255) solid++;
        expect(solid / (seen.w * seen.h), `${sizeName(size)} ${id}`).toBeGreaterThan(0.95);
      }
    }
  });
});

describe('the other screens under a finger', () => {
  const PAUSE = {
    items: ['RESUME', 'RESTART', 'NEW TEAMS', 'QUIT'],
    picked: 1,
    hints: [{ button: 'A', label: 'DIVE TACKLE' }],
  } as const;
  const screens: [string, (ui: Ui, t: number) => readonly Hot[]][] = [
    ['title', (ui, t) => drawTitleScreen(ui, t)],
    ...(['home', 'away'] as const).map(
      (step): [string, (ui: Ui, t: number) => readonly Hot[]] => [
        `team select, ${step}`,
        (ui, t) => drawTeamSelect(ui, { step, team: TEAM_IDS[2]!, taken: null, moved: t }, t),
      ],
    ),
    ['arena select', (ui) => drawArenaSelect(ui, ARENAS[1]!.id)],
    ['match-up', (ui, t) => drawMatchUp(ui, { home: 'reapers', away: 'ghouls' }, t)],
    ['pause', (ui, t) => drawPause(ui, PAUSE, t)],
  ];

  it.each(screens)('%s: every target answers for itself', (_, draw) => {
    const bad: string[] = [];
    for (const size of [...WINDOWS, ...SWEEP])
      for (const hands of [KEYS, TOUCH])
        for (const t of [0, 0.2, 0.5, 3]) {
          const ui = uiFor(size, art, hands);
          const hots = targets(ui, () => draw(ui, t));
          if (!hots.length) bad.push(`${sizeName(size)} has no target`);
          for (const f of faults(ui, hots)) bad.push(`${sizeName(size)} ${hands.device}: ${f}`);
        }
    expect(bad.slice(0, 5)).toEqual([]);
  });
});
