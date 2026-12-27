import { beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import { BADGE } from './badge';
import { SIGN, layoutBanner } from './banner';
import { ink } from './colors';
import { capHeight, textWidth } from './font';
import { KNOB, TILE } from './frame';
import { layoutMatchUp } from './matchup';
import { meterStep } from './scenery';
import { MENU_ART } from './menus';
import { HUD_ART } from './hud';
import { drawPause, layoutPause } from './pause';
import { cardInside, drawPlayCall, layoutPlayCall, type PlayCallState } from './playcall';
import { drawResult, layoutResult } from './result';
import { drawArenaSelect, drawTeamSelect, layoutArenaSelect, layoutTeamSelect } from './select';
import type { Rect } from './surface';
import { drawMatchUp } from './matchup';
import { TEAM_IDS } from './teams';
import { TITLE_ART, drawTitleScreen, layoutTitle, skyLeft } from './titleScreen';
import { WINDOWS, handsFor, sizeName, testArt, uiFor } from './testKit';
import { layoutTrick } from './trickCard';
import { TEXT_CSS, TOUCH_CSS, type Hot, type Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
});

const inside = (ui: Ui, b: Rect, edge = 0): boolean =>
  b.x - edge >= 0 && b.y - edge >= 0 && b.x + b.w + edge <= ui.w && b.y + b.h + edge <= ui.h;
const apart = (a: Rect, b: Rect): boolean =>
  a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y;

const within = (room: Rect, b: Rect): boolean =>
  b.x >= room.x && b.y >= room.y && b.x + b.w <= room.x + room.w && b.y + b.h <= room.y + room.h;

/** As long as the longest ones in the game. */
const BLURBS = [
  'Toxic cloud stuns and poisons tacklers (Button B).',
  "RB gets 3 jack-o'-lantern grenades (Button B).",
  'Hunt the Necro-Ref; slay him and the Demon Ref flags you.',
];
const NAMES = ['BOOTLEG BANSHEE', 'DEEP CROSSING COFFIN', 'FLEA-FLICKER FRIGHT'];
const card = (title: string) => ({
  title,
  tag: 'DEEP',
  chalk: { ours: [{ x: 0, y: -2 }], theirs: [{ x: 0, y: 2 }], routes: [] },
});
const call: PlayCallState = {
  cards: [card(NAMES[0]!), card(NAMES[1]!), card(NAMES[2]!)],
  gold: 1,
  coach: 1,
  showing: 'plays',
  more: true,
  tricksLeft: 6,
  playClock: 25,
  since: 9,
};
const rows = ['TOTAL YARDS', 'RUSHING', 'PASSING', 'FIRST DOWNS', 'TURNOVERS', 'CASUALTIES'].map(
  (label) => ({ label, home: 312, away: 9, best: 'high' as const }),
);

describe.each(WINDOWS.map((size) => [sizeName(size), size] as const))('window %s', (_, size) => {
  const make = (): Ui => uiFor(size, art, handsFor(size));
  /** Finger targets: large enough on every device, inside the picture. */
  const fingers = (ui: Ui, hots: readonly Hot[]): void => {
    for (const h of hots) {
      expect(h.box.w * ui.css, h.id).toBeGreaterThanOrEqual(TOUCH_CSS);
      expect(h.box.h * ui.css, h.id).toBeGreaterThanOrEqual(TOUCH_CSS);
      expect(inside(ui, h.box), h.id).toBe(true);
    }
  };

  it('shows the three cards and the strip completely, clear of each other and of the score', () => {
    const ui = make();
    const at = layoutPlayCall(ui, NAMES);
    const all = [...at.cards, at.strip];
    for (const b of all) expect(inside(ui, b, KNOB)).toBe(true);
    all.forEach((a, i) => all.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
    // score bar, play clock below it, and the lifted golden card
    for (const c of at.cards) expect(c.y).toBeGreaterThanOrEqual(28 + 6);
    for (const c of at.cards) expect([c.w % TILE, c.h % TILE]).toEqual([0, 0]);
    // every title fits between its badge and the frame
    for (const t of at.titles) expect(t.width).toBeLessThanOrEqual(at.cards[0]!.w - 10 - BADGE - 4);
    fingers(ui, drawPlayCall(ui, call));
  });

  it('keeps the picture and the whole sentence of a dirty trick on its card', () => {
    const ui = make();
    const names = ['PUMPKIN BOMB PASS', 'DYNAMITE PITCH', 'KILL REF'];
    const at = layoutPlayCall(ui, names, BLURBS);
    at.cards.forEach((c, i) => {
      const room = cardInside(c, at.header);
      const spot = layoutTrick(ui, room, BLURBS[i]!);
      expect(within(room, spot.picture), names[i]).toBe(true);
      expect(within(room, spot.text), names[i]).toBe(true);
      expect(apart(spot.picture, spot.text), names[i]).toBe(true);
      expect(spot.lines.join(' ').length, names[i]).toBeGreaterThanOrEqual(BLURBS[i]!.length - 1);
      expect(inside(ui, c, KNOB) && c.y >= 34, names[i]).toBe(true);
    });
  });

  it('keeps small print at 8 game pixels and 12 CSS pixels or more', () => {
    const ui = make();
    expect(capHeight(ui.fine)).toBeGreaterThanOrEqual(8);
    expect(capHeight(ui.fine) * ui.css).toBeGreaterThanOrEqual(TEXT_CSS);
  });

  it('keeps banners inside, whatever they say', () => {
    const ui = make();
    for (const words of ['TOUCHDOWN!', 'FIELD GOAL!', 'INTERCEPTED!', 'GOAL!']) {
      const at = layoutBanner(ui, { kind: 'touchdown', team: 'reapers', words });
      expect(inside(ui, at.plate, KNOB), words).toBe(true);
      expect(at.text.x + at.text.w, words).toBeLessThanOrEqual(at.plate.x + at.plate.w - 5);
      expect(textWidth(at.font, words)).toBe(at.text.w);
      const letters = { ...at.text, h: capHeight(at.font) };
      expect(apart({ ...at.sign, w: SIGN, h: SIGN }, letters), `${words} under its emblem`).toBe(
        true,
      );
      expect(inside(ui, { ...at.sign, w: SIGN, h: SIGN }), words).toBe(true);
    }
  });

  it('shows the whole logo and both players on the title screen', () => {
    const ui = make();
    const at = layoutTitle(ui);
    const box = (name: string, spot: { x: number; y: number }): Rect => ({
      ...spot,
      w: ui.art.get(name)!.w,
      h: ui.art.get(name)!.h,
    });
    const logo = box('title-logo', at.logo);
    expect(inside(ui, logo)).toBe(true);
    expect(logo.y + logo.h).toBeLessThan(at.start);
    const vampire = box('title-vampire', at.vampire);
    expect(vampire.x).toBeGreaterThanOrEqual(0);
    expect(vampire.y + vampire.h).toBeLessThanOrEqual(ui.h);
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

  it('fits the match-up, both selections, pause and result', () => {
    const ui = make();
    const foot = ui.h - 24;
    for (const home of TEAM_IDS)
      for (const away of TEAM_IDS) {
        const m = layoutMatchUp(ui, home, away);
        const bars = (h: typeof m.home): Rect => ({ ...h.bars, h: 3 * meterStep(ui) });
        const parts = [m.home.plate, bars(m.home), m.away.plate, bars(m.away)];
        for (const b of parts)
          expect(inside(ui, b) && b.y + b.h <= foot, `${home} ${away}`).toBe(true);
        parts.forEach((a, i) => parts.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
      }
    fingers(ui, drawMatchUp(ui, { home: 'ghouls', away: 'nightstalkers' }, 9));

    for (const step of ['home', 'away'] as const) {
      const at = layoutTeamSelect(ui, step, 'nightstalkers');
      const boxes: Rect[] = [...at.cards, { ...at.bars, h: 4 * meterStep(ui) }, at.stars, at.plate];
      if (at.home) boxes.push(at.home);
      for (const b of boxes) expect(inside(ui, b, 1) && b.y + b.h <= foot, step).toBe(true);
      boxes.forEach((a, i) =>
        boxes.slice(i + 1).forEach((b) => expect(apart(a, b), step).toBe(true)),
      );
      fingers(ui, drawTeamSelect(ui, { step, team: 'reapers', moved: 9 }, 9));
    }

    const arena = layoutArenaSelect(ui);
    const spots = [...arena.cards, arena.note];
    for (const b of spots) expect(inside(ui, b, KNOB) && b.y + b.h <= foot).toBe(true);
    spots.forEach((a, i) => spots.slice(i + 1).forEach((b) => expect(apart(a, b)).toBe(true)));
    fingers(ui, drawArenaSelect(ui, 'brimstone-hellfire-pit'));

    for (const winner of ['home', 'away', null] as const) {
      const at = layoutResult(ui, winner, rows.length);
      for (const b of [at.score, at.table])
        expect(inside(ui, b, KNOB) && b.y + b.h <= foot, String(winner)).toBe(true);
      expect(apart(at.score, at.table)).toBe(true);
      // two captains in frames, their plate below, both clear of the numbers and of the footer
      const { y, h, w, tag } = at.pair;
      const both = { x: at.hero.mid - 4 - w, y, w: w * 2 + 8, h };
      const plate = { x: at.hero.mid - at.hero.w / 2, y: tag, w: at.hero.w, h: 32 };
      for (const b of [both, plate]) {
        expect(inside(ui, b, 1) && b.y + b.h <= foot, `pair ${winner}`).toBe(true);
        expect(apart(b, at.score) && apart(b, at.table), `pair ${winner}`).toBe(true);
      }
      const state = {
        title: 'FINAL SCORE',
        home: { team: 'reapers', score: 24 },
        away: { team: 'ghouls', score: 17 },
        tag: 'WINNER',
        rows,
      } as const;
      fingers(ui, drawResult(ui, { ...state, winner }, 9));
    }

    const pause = {
      items: ['RESUME', 'RESTART', 'NEW TEAMS', 'QUIT'],
      picked: 1,
      hints: [{ button: 'A' as const, label: 'DIVE TACKLE' }],
    };
    const at = layoutPause(ui, pause);
    expect(inside(ui, at.menu, KNOB)).toBe(true);
    if (at.hints) expect(inside(ui, at.hints, KNOB) && apart(at.menu, at.hints)).toBe(true);
    drawPause(ui, pause, 9);
  });
});

it('respects notches and rounded corners', () => {
  const ui = uiFor([844, 390, 3], art);
  const plain = layoutPlayCall(ui, NAMES);
  ui.safe = { top: 0, left: 36, right: 36, bottom: 16 };
  const at = layoutPlayCall(ui, NAMES);
  expect(at.strip.x).toBeGreaterThanOrEqual(36);
  expect(at.strip.x + at.strip.w).toBeLessThanOrEqual(ui.w - 36);
  expect(plain.strip.y - at.strip.y).toBe(16);
});
