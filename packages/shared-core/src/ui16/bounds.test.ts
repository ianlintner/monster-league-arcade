/**
 * The promise of docs/ui16.md about boxes, held in every window it speaks of: all parts of a screen
 * are inside the window (and clear of a notch), and none covers another. `everyWindow.test.ts` does
 * the same for text, `touch.test.ts` for touch targets.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { layoutArenaSelect } from './arenaSelect';
import type { Art } from './art';
import { badgeSize } from './badge';
import { SIGN, layoutBanner } from './banner';
import { offenseChalk, placeMarks } from './chalk';
import { capHeight } from './font';
import { KNOB, RAIL, TILE } from './frame';
import { pickGrid } from './grid';
import { HUD_ART } from './hud';
import { layoutMatchUp, tightMatchUp } from './matchup';
import { MENU_ART } from './menus';
import { tagRows } from './nameplate';
import { layoutPause } from './pause';
import { LIFT, boardOf, clockHeight, layoutPlayCall } from './playcallLayout';
import { stripHeight } from './prompt';
import { layoutResult } from './resultLayout';
import { meterStep } from './scenery';
import { BAR_H, drawScoreBar } from './scorebar';
import { Surface, type Rect } from './surface';
import { TEAM_IDS } from './teams';
import { layoutTeamSelect, tightTeamSelect } from './teamSelect';
import { TOUCH, apart, everyWindow, sizeName, testArt, uiFor, unseen, within } from './testKit';
import {
  BANNERS,
  BAR,
  BLURBS,
  PAUSE,
  PAUSE_LONG,
  PLAYS,
  RESULTS,
  STOPS,
  TRICKS,
  bannerName,
} from './testScreens';
import { layoutTitle } from './titleLayout';
import { TITLE_ART } from './titleScreen';
import { layoutTrick } from './trickCard';
import { TEXT_CSS, type Insets, type Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
});

/** Layouts are only calculated here, so one small picture is enough for all windows. */
const surface = new Surface(8, 8);

/** Parts that must be apart; `edge` is how far the joints of a frame stick out of its box. */
type Parts = { box: Rect; edge: number }[];
const framed = (...boxes: (Rect | null)[]): Parts =>
  boxes.flatMap((box) => (box ? [{ box, edge: KNOB }] : []));
const flat = (...boxes: (Rect | null)[]): Parts =>
  boxes.flatMap((box) => (box ? [{ box, edge: 0 }] : []));

/** Row where the strip along the bottom begins, its joints included. */
const foot = (ui: Ui): number => ui.h - ui.safe.bottom - stripHeight(ui) - KNOB * 2 - 1;

const call =
  (texts: Parameters<typeof layoutPlayCall>[1]) =>
  (ui: Ui): Parts => {
    const at = layoutPlayCall(ui, texts);
    const lift = at.stacked ? 0 : LIFT;
    const above = { x: 0, y: 0, w: ui.w, h: ui.safe.top + BAR_H + clockHeight(ui) - KNOB };
    // the golden card stands out by `lift`: that row has to be free above every card
    const air = lift ? at.cards.map((c) => ({ x: c.x, y: c.y - lift, w: c.w, h: lift })) : [];
    return [...framed(...at.cards, at.strip), ...flat(above, ...air)];
  };

/** Everything with a place of its own, for each screen. */
const LAYOUTS: Record<string, (ui: Ui) => Parts> = {
  'score bar': (ui) => flat(unseen(ui, () => drawScoreBar(ui, BAR))),
  'play call': call(PLAYS.map((title) => ({ title, tag: 'FIELD GOAL' }))),
  defence: call(STOPS.map((title) => ({ title, tag: 'STOP RUN' }))),
  'dirty tricks': call(TRICKS.map((title, i) => ({ title, tag: 'USED', blurb: BLURBS[i]! }))),
  'one play': call([{ title: 'PUNT', tag: 'KICK' }]),
  ...Object.fromEntries(
    BANNERS.map((b) => [
      bannerName(b),
      (ui: Ui): Parts => {
        const { sign, text, font } = layoutBanner(ui, b);
        return flat({ ...sign, w: SIGN, h: SIGN }, { ...text, h: capHeight(font) });
      },
    ]),
  ),
  title: (ui) => {
    const { logo, start } = layoutTitle(ui);
    const { w, h } = ui.art.get(logo.name)!;
    return flat({ x: logo.x, y: logo.y, w, h }, { x: 0, y: start - 2, w: ui.w, h: 20 });
  },
  ...Object.fromEntries(
    (['home', 'away'] as const).map((step) => [
      `team select, ${step}`,
      (ui: Ui): Parts => {
        const tight = tightTeamSelect(ui);
        if (tight)
          return [
            ...framed(...tight.cards, tight.stars),
            ...flat(tight.tag, tight.numbers, { x: 0, y: 0, w: ui.w, h: ui.safe.top + 37 }),
          ];
        const at = layoutTeamSelect(ui, step, 'nightstalkers');
        const title = { x: at.title.mid - at.title.w / 2, y: at.title.y, w: at.title.w, h: 32 };
        return [
          ...framed(...at.cards, at.stars, at.home),
          // the chosen card stands out by 4 pixels
          ...flat(...at.cards.map((c) => ({ x: c.x, y: c.y - 4, w: c.w, h: 4 }))),
          ...flat({ ...at.bars, h: 4 * meterStep(ui) }, at.plate, title),
        ];
      },
    ]),
  ),
  'arena select': (ui) => {
    const { cards, note, lift } = layoutArenaSelect(ui);
    const air = lift ? cards.map((c) => ({ x: c.x, y: c.y - lift, w: c.w, h: lift })) : [];
    return [...framed(...cards, note), ...flat(...air)];
  },
  ...Object.fromEntries(
    TEAM_IDS.map((home) => [
      `match-up of the ${home}`,
      (ui: Ui): Parts => {
        const tight = tightMatchUp(ui);
        if (tight) return flat(...tight.tags, tight.numbers);
        const at = layoutMatchUp(ui, home, home === 'ghouls' ? 'nightstalkers' : 'ghouls');
        return flat(
          ...[at.home, at.away].flatMap((h) => [h.plate, { ...h.bars, h: 3 * meterStep(ui) }]),
        );
      },
    ]),
  ),
  ...Object.fromEntries(
    RESULTS.map((st) => [
      `result, ${st.tag}`,
      (ui: Ui): Parts => {
        const at = layoutResult(ui, st);
        const parts = framed(at.score, at.table);
        if (at.title)
          parts.push(
            ...flat({
              x: at.title.mid - at.title.room / 2,
              y: at.title.y,
              w: at.title.room,
              h: 32,
            }),
          );
        if (at.hero && st.winner) {
          const { mid, w, plateY } = at.hero;
          // the plate with his name, and the tag below it
          const h = (ui.portrait ? 40 : 48) + 4 + tagRows(ui);
          parts.push(...flat({ x: mid - w / 2, y: plateY, w, h }));
        } else if (at.hero && at.pair) {
          // two captains in frames, their plate hangs over the lower edge
          const { y, w, tag } = at.pair;
          parts.push(...flat({ x: at.hero.mid - 4 - w, y, w: w * 2 + 8, h: tag + 32 - y }));
        }
        return parts;
      },
    ]),
  ),
  ...Object.fromEntries(
    [PAUSE, PAUSE_LONG].map((st) => [
      `pause with ${st.items.length} lines`,
      (ui: Ui): Parts => {
        const at = layoutPause(ui, st);
        const title = at.title && { x: at.title.mid - 60, y: at.title.y, w: 120, h: 32 };
        return [...framed(at.menu, at.hints), ...flat(title)];
      },
    ]),
  ),
};
/** These have no strip along the bottom, or it is one of their parts. */
const NO_FOOT = /bar|banner|title|play|defence|tricks/;

/** Phones with a camera notch and rounded corners, as iPhones report them, in CSS pixels. */
const NOTCHES: Insets[] = [
  { top: 47, right: 0, bottom: 34, left: 0 },
  { top: 0, right: 47, bottom: 21, left: 47 },
];

function faults(name: string, ui: Ui): string[] {
  const out: string[] = [];
  const parts = LAYOUTS[name]!(ui);
  const low = NO_FOOT.test(name) ? ui.h : foot(ui);
  parts.forEach(({ box, edge }, i) => {
    const at = `${box.x}, ${box.y}, ${box.w}x${box.h} in ${ui.w}x${ui.h}`;
    if (edge && (box.w % TILE || box.h % TILE)) out.push(`part ${i} has half a tile: ${at}`);
    if (box.w <= 0 || box.h <= 0) out.push(`nothing left of part ${i}: ${at}`);
    if (
      box.x - edge < 0 ||
      box.y - edge < 0 ||
      box.x + box.w + edge > ui.w ||
      box.y + box.h + edge > low + (edge && low < ui.h ? edge : 0)
    )
      out.push(`part ${i} is cut off: ${at}`);
    for (const [n, o] of parts.entries())
      if (n > i && !apart(box, o.box)) out.push(`part ${i} covers part ${n}: ${at}`);
  });
  return out;
}

describe('boxes in every window', () => {
  const all: (readonly [name: string, ui: Ui])[] = [];
  beforeAll(() => {
    for (const size of everyWindow(20))
      all.push([sizeName(size), uiFor(size, art, TOUCH, { surface })]);
  });

  it('means a lot of windows', () => {
    expect(all.length).toBeGreaterThan(8000);
  });

  it.each(Object.keys(LAYOUTS))('%s: inside, and apart', (name) => {
    const bad: string[] = [];
    for (const [size, ui] of all) for (const f of faults(name, ui)) bad.push(`${size}: ${f}`);
    expect(bad.slice(0, 6), `${bad.length} faults`).toEqual([]);
  });

  it.each(Object.keys(LAYOUTS))('%s: clear of notches and rounded corners', (name) => {
    const bad: string[] = [];
    for (let long = 640; long <= 960; long += 12)
      for (let short = 360; short <= 440; short += 10)
        for (const lying of [false, true]) {
          const size = lying ? ([long, short, 3] as const) : ([short, long, 3] as const);
          const notch = NOTCHES[lying ? 1 : 0]!;
          const { css } = pickGrid(...size);
          const px = (n: number): number => Math.ceil(n / css);
          const safe = {
            top: px(notch.top),
            right: px(notch.right),
            bottom: px(notch.bottom),
            left: px(notch.left),
          };
          const ui = uiFor(size, art, TOUCH, { safe, surface });
          for (const f of faults(name, ui)) bad.push(`${sizeName(size)}: ${f}`);
          for (const { box } of LAYOUTS[name]!(ui))
            if (
              box.w < ui.w &&
              (box.x < safe.left || box.x + box.w > ui.w - safe.right || box.y < safe.top)
            )
              bad.push(`${sizeName(size)}: under the notch: ${box.x}, ${box.y}, ${box.w}x${box.h}`);
        }
    expect(bad.slice(0, 6), `${bad.length} faults`).toEqual([]);
  });

  it('has letters of 8 game pixels and 12 CSS pixels or more to write with', () => {
    const bad = all.filter(
      ([, ui]) =>
        capHeight(ui.fine) < 8 ||
        capHeight(ui.plain) < 10 ||
        Math.min(capHeight(ui.fine), capHeight(ui.plain), ui.led) * ui.css < TEXT_CSS,
    );
    expect(bad.map(([size]) => size)).toEqual([]);
  });

  it('keeps the name of a card between its button and the frame', () => {
    const bad: string[] = [];
    for (const [size, ui] of all)
      for (const titles of [PLAYS, STOPS, TRICKS]) {
        const at = layoutPlayCall(
          ui,
          titles.map((title) => ({ title, tag: 'STOP RUN' })),
        );
        const fine =
          at.name.x >= RAIL + 2 + badgeSize(ui) &&
          at.titles.every((t) => t.width <= at.name.w) &&
          at.name.x + at.name.w <= at.cards[0]!.w - RAIL;
        if (!fine) bad.push(`${size}: ${JSON.stringify([at.name, at.titles])}`);
      }
    expect(bad.slice(0, 3), `${bad.length} faults`).toEqual([]);
  });

  it('keeps every player of a chalk drawing whole and on its board', () => {
    // the widest and the deepest places in the playbook: split receivers, a punter, a safety
    const spread = { L: { x: -26, y: 0 }, C: { x: 0, y: 0 }, R: { x: 26, y: 0 } };
    const back = {
      Q: { x: 0, y: -5 },
      H: { x: 4, y: -7 },
      P: { x: 0, y: -15 },
      K: { x: -3, y: -8 },
    };
    const deep = { S: { x: 6, y: 16 }, N: { x: 0, y: 1 }, W: { x: -26, y: 5 } };
    const none = { kind: 'PUNT', carrier: 'P', receivers: {} };
    const assignments = { P: { role: 'KICK', route: [{ x: 0, y: 0 }] } };
    const kick = offenseChalk(
      { ...none, assignments },
      { positions: { ...spread, ...back } },
      { positions: deep },
    );
    const boards = new Map<string, Rect>();
    for (const [, ui] of all)
      for (const texts of [PLAYS, ['PUNT']]) {
        const at = layoutPlayCall(
          ui,
          texts.map((title) => ({ title, tag: 'DEEP' })),
        );
        const box = boardOf(ui, at);
        if (box) boards.set(`${box.w}x${box.h}`, { ...box, x: 0, y: 0 });
      }
    expect(boards.size).toBeGreaterThan(50);
    const bad: string[] = [];
    for (const [name, box] of boards) {
      const { ours, theirs, small } = placeMarks(kick, box);
      // half the size of a circle and of a cross, as they are drawn
      for (const [marks, r] of [
        [ours, small ? 3 : 4],
        [theirs, small ? 2 : 3],
      ] as const)
        for (const { x, y } of marks)
          if (!within(box, { x: x - r, y: y - r, w: r * 2, h: r * 2 }))
            bad.push(`${name}: ${x}, ${y}`);
    }
    expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
  });

  it('keeps the words of a banner on its plate, and its emblem beside them', () => {
    const bad: string[] = [];
    for (const [size, ui] of all)
      for (const words of ['TOUCHDOWN!', 'FIELD GOAL!', 'INTERCEPTED!', 'GOAL!']) {
        const at = layoutBanner(ui, { kind: 'touchdown', team: 'reapers', words });
        const letters = { ...at.text, h: capHeight(at.font) };
        const sign = { ...at.sign, w: SIGN, h: SIGN };
        const window = { x: 0, y: 0, w: ui.w, h: ui.h };
        const { x, y, w, h } = at.plate;
        const plate = { x: x - KNOB, y: y - KNOB, w: w + KNOB * 2, h: h + KNOB * 2 };
        const fine =
          within(at.plate, letters) &&
          within(window, plate) &&
          within(window, sign) &&
          apart(sign, letters);
        if (!fine) bad.push(`${size}: ${words} ${JSON.stringify(at)}`);
      }
    expect(bad.slice(0, 3), `${bad.length} faults`).toEqual([]);
  });

  it('keeps the picture and the whole sentence of a dirty trick on its card', () => {
    const bad: string[] = [];
    const texts = TRICKS.map((title, i) => ({ title, blurb: BLURBS[i]! }));
    for (const [size, ui] of all) {
      const plan = layoutPlayCall(ui, texts);
      const { form, pictured } = plan;
      // the word USED is stamped on the picture, or hangs over the edge of a card without one
      const view = pictured ? plan.view : boardOf(ui, plan);
      if (!view) continue;
      for (const blurb of BLURBS) {
        const { picture, text, lines } = layoutTrick(ui, view, blurb, pictured);
        const told = lines.join(' ').length >= blurb.length - 1;
        const fine =
          told &&
          within(view, text) &&
          (!picture || (within(view, picture) && apart(picture, text)));
        if (!fine) bad.push(`${size}: ${form} ${JSON.stringify({ view, picture, text })}`);
      }
    }
    expect(bad.slice(0, 6), `${bad.length} faults`).toEqual([]);
  });
});
