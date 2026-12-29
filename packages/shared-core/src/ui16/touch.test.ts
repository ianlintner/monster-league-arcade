/** What a finger hits: every target answers for itself, where its picture is, while things move too. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import { HUD_ART, MatchHud } from './hud';
import { MENU_ART } from './menus';
import { drawPlayCall, type PlayCallState } from './playcall';
import { BAR_H } from './scorebar';
import type { Rect } from './surface';
import {
  KEYS,
  SWEEP,
  SWEEP_TIME,
  TOUCH,
  WINDOWS,
  apart,
  notched,
  sizeName,
  testArt,
  uiFor,
  unseen,
  within,
} from './testKit';
import { BAR, SAMPLES, type Sample } from './testScreens';
import { TITLE_ART } from './titleScreen';
import { TOUCH_CSS, hot, pick, room, type Hot, type Ui } from './ui';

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

/** Points all over a box, its edges included. */
function* points({ x, y, w, h }: Rect): Generator<[number, number]> {
  for (const u of [0, 0.25, 0.5, 0.75, 1])
    for (const v of [0, 0.25, 0.5, 0.75, 1])
      yield [x + Math.min(w - 0.01, u * w), y + Math.min(h - 0.01, v * h)];
}
/** Nothing in the list hides another target, leaves the room for targets or answers for another. */
function faults(ui: Ui, hots: readonly Hot[]): string[] {
  const out: string[] = [];
  const free = room(ui);
  hots.forEach((h, i) => {
    const { seen, box } = h;
    if (seen.w <= 0 || seen.h <= 0) out.push(`${h.id} has nothing to see`);
    for (const b of [seen, box])
      if (!within(free, b)) out.push(`${h.id} reaches out of the window or under a notch`);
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

  it('grows away from a notch, a corner and the bar of the system, and is nowhere under them', () => {
    const safe = { top: 20, right: 30, bottom: 12, left: 30 };
    const free = uiFor([844, 390, 3], art, TOUCH, { safe });
    const { x, y, w, h } = room(free);
    const [far, low] = [x + w - 10, y + h - 10];
    for (const [px, py, bx, by] of [
      [x, y, x, y],
      [far, y, x + w - free.touch, y],
      [x, low, x, y + h - free.touch],
      [far, low, x + w - free.touch, y + h - free.touch],
    ] as const) {
      const [got] = hot(free, 'A', { x: px, y: py, w: 10, h: 10 });
      expect(got!.seen).toEqual({ x: px, y: py, w: 10, h: 10 });
      expect(got!.box).toEqual({ x: bx, y: by, w: free.touch, h: free.touch });
    }
    // half under it, and all of it
    const [half] = hot(free, 'A', { x: 100, y: 10, w: 40, h: 20 });
    expect([half!.seen, half!.box]).toEqual(Array(2).fill({ x: 100, y: 20, w: 40, h: 10 }));
    expect(hot(free, 'A', { x: 5, y: 40, w: 20, h: 20 })).toEqual([]);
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

  it.each(cases)(
    'has every target where its picture is while %s',
    (_, fixed, at) => {
      const bad: string[] = [];
      for (const size of [...WINDOWS, ...SWEEP])
        for (const t of FRAMES) {
          const ui = uiFor(size, art, TOUCH);
          const hots = unseen(ui, () => drawPlayCall(ui, { ...CALL, ...fixed, ...at(t) }));
          for (const f of faults(ui, hots))
            bad.push(`${sizeName(size)} after ${t.toFixed(2)} s: ${f}`);
        }
      expect(bad.slice(0, 5)).toEqual([]);
    },
    SWEEP_TIME,
  );

  it('lets the play clock come out from under the score bar while the cards move', () => {
    const over: string[] = [];
    const moving = FRAMES.flatMap((t) => [
      { since: t, open: t },
      { open: 5, called: t },
    ]);
    for (const size of WINDOWS)
      for (const at of [{}, ...moving]) {
        const ui = uiFor(size, art, TOUCH);
        const hung = (ui.safe.top + BAR_H - 1) * ui.w;
        ui.s.data.fill(1);
        drawPlayCall(ui, { ...CALL, ...at, playClock: 12 });
        if (ui.s.data.subarray(0, hung).some((pixel) => pixel !== 1))
          over.push(`${sizeName(size)} ${JSON.stringify(at)}`);
      }
    expect(over.slice(0, 5)).toEqual([]);
  });

  it('keeps the strip under the thumb: it answers in every frame of a page turn', () => {
    for (const size of WINDOWS) {
      const ui = uiFor(size, art, TOUCH);
      const rest = unseen(ui, () => drawPlayCall(ui, { ...CALL, open: 5 }));
      for (const id of ['down', 'right']) {
        const { seen } = rest.find((h) => h.id === id)!;
        for (const since of FRAMES) {
          const hots = unseen(ui, () => drawPlayCall(ui, { ...CALL, open: 5, since }));
          for (const [x, y] of points(seen)) expect(pick(hots, x, y), sizeName(size)).toBe(id);
        }
      }
    }
  });

  it('shows a card nowhere but above the strip, and only there it can be touched', () => {
    const ui = uiFor([390, 844, 3], art, TOUCH);
    const hots = unseen(ui, () => drawPlayCall(ui, { ...CALL, since: 0, open: 5 }));
    expect(hots.map((h) => h.id).sort()).toEqual(['down', 'right']);
    expect(unseen(ui, () => drawPlayCall(ui, { ...CALL, since: 0, open: 0 }))).toEqual([]);
    expect(unseen(ui, () => drawPlayCall(ui, { ...CALL, called: 0 }))).toEqual([]);
  });

  it.each([0.1, 0.16, 0.24, 9])('has solid pixels under every target after %s s', (t) => {
    for (const size of WINDOWS.slice(0, 4)) {
      const ui = uiFor(size, art, TOUCH);
      const hots = drawPlayCall(ui, { ...CALL, since: t, open: t });
      expect(hots.length).toBeGreaterThan(0);
      for (const { id, seen } of hots) {
        let solid = 0;
        for (let y = seen.y; y < seen.y + seen.h; y++)
          for (let x = seen.x; x < seen.x + seen.w; x++) if (ui.s.get(x, y) >>> 24 === 255) solid++;
        expect(solid / (seen.w * seen.h), `${sizeName(size)} ${id}`).toBeGreaterThan(0.95);
      }
    }
  });
});

describe('every screen under a finger', () => {
  /** The match: its score bar pauses on a touch, and the cards come up below it. */
  const match: Sample['draw'] = (ui, t) => {
    const hud = new MatchHud({ bar: () => BAR });
    const plays = ['DIVE', 'SWEEP', 'BOMB', 'PUNT'].map((id) => ({ id, card: card(id) }));
    const trick = {
      ...plays[0]!,
      card: { ...card('GAS'), trick: { icon: 1, blurb: 'Boom.', state: 'free' as const } },
    };
    const none = { onPlay: () => undefined, onTrick: () => true as const };
    hud.callPlay({ plays, tricks: () => [trick], tricksLeft: () => 1, ...none });
    hud.draw(ui, 0, 0);
    return hud.draw(ui, t, t);
  };
  const screens = SAMPLES.filter((s) => !/^(score bar|banner)/.test(s.name));
  const cases = [...screens.map((s) => [s.name, s.draw] as const), ['match', match] as const];

  /** What is wrong with the targets after `t` seconds. At rest each is as large as a finger. */
  function look(ui: Ui, draw: Sample['draw'], t: number): string[] {
    const hots = unseen(ui, () => draw(ui, t));
    const out = faults(ui, hots);
    if (t < 9) return out;
    if (!hots.length) out.push('no target');
    for (const { id, box } of hots)
      if (Math.min(box.w, box.h) * ui.css < TOUCH_CSS)
        out.push(`${id} is only ${box.w * ui.css} by ${box.h * ui.css}`);
    return out;
  }

  it.each(cases)(
    '%s: every target answers for itself and is as large as a finger',
    (_, draw) => {
      const bad: string[] = [];
      for (const size of [...WINDOWS, ...SWEEP])
        for (const hands of [KEYS, TOUCH])
          for (const t of [0, 0.2, 0.5, 9])
            for (const f of look(uiFor(size, art, hands), draw, t))
              bad.push(`${sizeName(size)} ${hands.device} after ${t} s: ${f}`);
      expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
    },
    SWEEP_TIME,
  );

  it.each(cases)(
    '%s: so it is beside a notch, and nothing under it can be touched',
    (_, draw) => {
      const bad: string[] = [];
      for (const { size, safe } of notched([...WINDOWS, ...SWEEP]))
        for (const t of [0, 0.2, 0.5, 9])
          for (const f of look(uiFor(size, art, TOUCH, { safe }), draw, t))
            bad.push(
              `${sizeName(size)} beside ${Math.max(safe.top, safe.left)} after ${t} s: ${f}`,
            );
      expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
    },
    SWEEP_TIME,
  );
});
