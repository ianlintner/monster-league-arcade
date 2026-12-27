/** The painted pictures of the title screen, and a strip that keeps clear of a notch. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import { ink } from './colors';
import { layoutPlayCall } from './playcall';
import { Surface, type Rect } from './surface';
import { SWEEP, WINDOWS, everyWindow, handsFor, sizeName, testArt, uiFor } from './testKit';
import { PLAYS } from './testScreens';
import { FACES, layoutTitle, skyLeft } from './titleLayout';
import { TITLE_ART, drawTitleScreen } from './titleScreen';
import type { Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load(TITLE_ART);
});

const inside = (ui: Ui, b: Rect, edge = 0): boolean =>
  b.x - edge >= 0 && b.y - edge >= 0 && b.x + b.w + edge <= ui.w && b.y + b.h + edge <= ui.h;

describe.each([...WINDOWS, ...SWEEP].map((size) => [sizeName(size), size] as const))(
  'window %s',
  (_, size) => {
    const make = (): Ui => uiFor(size, art, handsFor(size));

    it('shows the whole logo and both players on the title screen', () => {
      const ui = make();
      const at = layoutTitle(ui);
      const box = (name: string, spot: { x: number; y: number }): Rect => ({
        ...spot,
        w: ui.art.get(name)!.w,
        h: ui.art.get(name)!.h,
      });
      const logo = box(at.logo.name, at.logo);
      expect(inside(ui, logo)).toBe(true);
      expect(logo.y + logo.h).toBeLessThan(at.start);
      const vampire = box('title-vampire', at.vampire);
      expect(vampire.x).toBeGreaterThanOrEqual(0);
      // below 240 rows a face matters more than a pair of skates
      if (ui.h >= 240) expect(vampire.y + vampire.h).toBeLessThanOrEqual(ui.h);
      // the whole moon is in the sky, and only once: wide windows mirror the painting at the sides
      const sky = ui.art.get('title-back')!.w;
      const left = skyLeft(ui.w, sky);
      expect(left + 472).toBeLessThan(ui.w);
      expect(left + sky * 2 - 472).toBeGreaterThanOrEqual(ui.w);
      const all = { x: 0, y: 0, w: ui.w, h: ui.h };
      expect(drawTitleScreen(ui, 9)).toEqual([{ id: 'START', seen: all, box: all }]);
      // nothing covers the glowing eyes: cyan for the skeleton, red for the vampire
      const lit = (code: string): number =>
        ui.s.data.reduce((n, c) => n + Number(c === ink(code)), 0);
      expect(lit('277')).toBeGreaterThanOrEqual(20);
      expect(lit('711')).toBeGreaterThanOrEqual(6);
    });
  },
);

it('leaves both faces free in every window: no logo and no other player over them', () => {
  /** Solid pixels of a face that nothing drawn later covers, as a share of all of them. */
  const visible = (ui: Ui, who: 'reaper' | 'vampire'): number => {
    const at = layoutTitle(ui);
    const over = [
      { pic: ui.art.get(at.logo.name)!, ...at.logo },
      ...(who === 'reaper' ? [{ pic: ui.art.get('title-vampire')!, ...at.vampire }] : []),
    ];
    const own = ui.art.get(`title-${who}`)!;
    const face = FACES[who];
    let [all, seen] = [0, 0];
    for (let y = face.y; y < face.y + face.h; y += 2)
      for (let x = face.x; x < face.x + face.w; x += 2) {
        if (!own.data[y * own.w + x]) continue;
        all++;
        const [px, py] = [at[who].x + x, at[who].y + y];
        const free = over.every((o) => {
          const [ox, oy] = [px - o.x, py - o.y];
          return (
            ox < 0 || oy < 0 || ox >= o.pic.w || oy >= o.pic.h || !o.pic.data[oy * o.pic.w + ox]
          );
        });
        if (free && px >= 0 && py >= 0 && px < ui.w && py < ui.h) seen++;
      }
    return seen / all;
  };
  const surface = new Surface(8, 8);
  const bad: string[] = [];
  for (const size of [...WINDOWS, ...everyWindow(20)]) {
    const ui = uiFor(size, art, handsFor(size), { surface });
    for (const who of ['reaper', 'vampire'] as const) {
      const part = visible(ui, who);
      if (part < 0.9)
        bad.push(`${sizeName(size)} ${ui.w}x${ui.h} ${who} ${Math.round(part * 100)}%`);
    }
  }
  expect(bad.slice(0, 8), `${bad.length} faces`).toEqual([]);
});

it('respects notches and rounded corners', () => {
  const ui = uiFor([844, 390, 3], art);
  const texts = PLAYS.map((title) => ({ title }));
  const plain = layoutPlayCall(ui, texts);
  ui.safe = { top: 0, left: 36, right: 36, bottom: 16 };
  const at = layoutPlayCall(ui, texts);
  for (const c of at.cards) expect(inside(ui, c, 4)).toBe(true);
  expect(at.strip.x).toBeGreaterThanOrEqual(36);
  expect(at.strip.x + at.strip.w).toBeLessThanOrEqual(ui.w - 36);
  expect(plain.strip.y - at.strip.y).toBe(16);
});
