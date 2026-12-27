/** Choosing the arena: three cards side by side or one above the other, and what to watch out for. */
import { ARENAS, getArena, type ArenaId } from '../factions/index';
import {
  capHeight,
  drawText,
  fitText,
  textWidth,
  wrap,
  wrapEven,
  type Fitted,
  type FontName,
  type StyleName,
} from './font';
import { KNOB, RAIL, drawFrame, pit, snap } from './frame';
import { drawGlow } from './playcard';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import { drawBackdrop, drawTitle } from './scenery';
import type { Rect } from './surface';
import { across, hot, type Hot, type Ui } from './ui';

export const ARENA_PROMPTS: readonly Prompt[] = [
  { dirs: ['left', 'right'], label: 'MOVE' },
  { button: 'A', label: 'CHOOSE' },
  { button: 'B', label: 'BACK' },
];

/** Middle part of an arena picture inside a box. */
export function postcard(ui: Ui, id: ArenaId, view: Rect, dim: number): void {
  const pic = ui.art.get(`arena-${id}`);
  if (!pic) return;
  const part = {
    x: Math.floor((pic.w - view.w) / 2),
    y: Math.floor((pic.h - view.h) / 2),
    w: view.w,
    h: view.h,
  };
  ui.s.blit(pic, view.x, view.y, { part });
  ui.s.note('picture', view.x, view.y, view.w, view.h);
  if (dim) ui.s.shade(view.x, view.y, view.w, view.h, dim);
}

export interface ArenaSelectLayout {
  /** One above the other, with the name beside the picture. */
  stacked: boolean;
  cards: Rect[];
  /** Height of the name bar in a card (side by side only). */
  header: number;
  /** Width of the picture in a card (stacked only). */
  pic: number;
  /** How far the chosen card stands out. */
  lift: number;
  /** What to watch out for; left out in the lowest windows, where it is only spoken. */
  note: Rect | null;
}

const PICTURE = { w: 144, h: 88 } as const;
const GAP = 8;
const TITLE_H = 32;
/** The longest words in the names of the arenas; every card has room for them. */
const longest = (font: FontName): number =>
  Math.max(
    ...ARENAS.flatMap((a) => a.name.toUpperCase().split(' ')).map((w) => textWidth(font, w)),
  );

/** The name of an arena on one line, or in small print on several. */
function nameLines(ui: Ui, id: ArenaId, room: number): Fitted {
  const name = getArena(id).name.toUpperCase();
  const one = fitText(name, room, [ui.plain, ui.fine], 1);
  return one.width <= room ? one : fitText(name, room, [ui.fine], 4);
}

/** The lines of a name beside the picture of a card `h` pixels tall, or null when they do not fit. */
function beside(id: ArenaId, font: FontName, w: number, h: number): string[] | null {
  const room = w - RAIL * 2 - 9;
  const lines = wrap(font, getArena(id).name.toUpperCase(), room);
  const fits =
    lines.every((l) => textWidth(font, l) <= room) &&
    lines.length * (capHeight(font) + 3) - 3 <= h - RAIL * 2 - 2;
  return fits ? lines : null;
}

export function layoutArenaSelect(ui: Ui): ArenaSelectLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1 + TITLE_H;
  const { mid, w: free } = across(ui);
  const third = snap((free - 16 - 2 * GAP) / 3);
  const names = ARENAS.map((a) => nameLines(ui, a.id, third - RAIL * 2 - 6).lines.length);
  const header = Math.max(2, ...names) * (capHeight(ui.fine) + 2) + 5;
  const low = footer - top - 40 - 22 - (RAIL * 3 + header) < 24;
  if (!ui.portrait && third >= longest(ui.fine) + RAIL * 2 + 6 && !low) {
    const w = Math.min(PICTURE.w + RAIL * 2 - 2, third);
    const noteH = 40;
    const h = snap(Math.min(snap(footer - top - noteH - 22), RAIL * 3 + header + PICTURE.h));
    const spare = footer - top - h - noteH;
    const y = top + Math.floor(spare / 2) + 2;
    const total = w * 3 + GAP * 2;
    const x = mid - Math.floor(total / 2);
    return {
      stacked: false,
      header,
      pic: 0,
      lift: 4,
      cards: ARENAS.map((_, i) => ({ x: x + i * (w + GAP), y, w, h })),
      note: { x, y: footer - noteH, w: snap(total), h: noteH },
    };
  }
  const w = snap(Math.min(free, 420) - 14);
  const room = footer - top;
  const wanted = room > 460 ? 88 : room > 230 ? 56 : 40;
  // three cards of at least 32 pixels come first
  const noteH = room - wanted - 5 * 10 >= 3 * 32 ? wanted : 0;
  const parts = noteH ? 4 : 3;
  const h = Math.min(PICTURE.h + RAIL * 2 - 2, snap((room - noteH - (parts + 1) * 10) / 3));
  const cardH = Math.max(32, h);
  const spare = room - noteH - cardH * 3;
  const gap = Math.max(GAP, Math.min(40, Math.floor(spare / (parts + 1))));
  const y = top + Math.max(5, Math.floor((spare - gap * (parts - 1)) / 2));
  const x = mid - Math.floor(w / 2);
  // low cards: the picture gives way until every name fits beside it
  let pic = Math.min(130, w - RAIL * 2 - 14 - longest(ui.fine));
  while (pic > 40 && !ARENAS.every((a) => beside(a.id, ui.fine, w - pic, cardH))) pic -= 2;
  return {
    stacked: true,
    header: 0,
    pic,
    lift: gap >= 11 ? 4 : 0,
    cards: ARENAS.map((_, i) => ({ x, y: y + i * (cardH + gap), w, h: cardH })),
    note: noteH ? { x, y: y + 3 * (cardH + gap), w, h: noteH } : null,
  };
}

export function drawArenaSelect(
  ui: Ui,
  arena: ArenaId,
  prompts: readonly Prompt[] = ARENA_PROMPTS,
): Hot[] {
  const at = layoutArenaSelect(ui);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 2);
  drawTitle(ui, 'PICK THE ARENA');
  const hots = ARENAS.flatMap((a, i) => arenaCard(ui, a.id, at, at.cards[i]!, a.id === arena));
  if (at.note) note(ui, arena, at.note);
  return [...hots, ...drawFooter(ui, prompts)];
}

function arenaCard(ui: Ui, id: ArenaId, at: ArenaSelectLayout, box: Rect, on: boolean): Hot[] {
  const { s } = ui;
  const y = box.y - (on ? at.lift : 0);
  const name = getArena(id).name.toUpperCase();
  const metal = on ? 'gold' : 'iron';
  const style = on ? 'bone' : 'dim';
  if (on) drawGlow(ui, { ...box, y });
  const paint = (view: Rect): void => postcard(ui, id, view, on ? 0 : 1);
  const fonts = ui.fine === ui.plain ? [ui.plain] : [ui.plain, ui.fine];
  if (at.stacked) {
    drawFrame(s, box.x, y, box.w, box.h, { metal, fill: 'pit' });
    const view = { x: box.x + RAIL, y: y + RAIL, w: at.pic, h: box.h - RAIL * 2 };
    paint(view);
    s.rect(view.x + view.w, view.y, 1, view.h, 0xff000000);
    const x = view.x + view.w + 7;
    // as large as the card allows, in height and in width
    const fits = (f: FontName): string[] | null => beside(id, f, box.w - at.pic, box.h);
    const font = fonts.find((f) => fits(f)) ?? ui.fine;
    const lines = fits(font) ?? wrap(font, name, box.w - at.pic - RAIL * 2 - 9);
    const air = view.h - lines.length * capHeight(font);
    const step = capHeight(font) + Math.min(4, Math.max(2, Math.floor(air / (lines.length + 1))));
    const top = y + Math.floor((box.h - lines.length * step + (step - capHeight(font))) / 2);
    lines.forEach((l, i) => drawText(s, l, x, top + i * step, { font, style }));
  } else {
    const split = RAIL + at.header;
    drawFrame(s, box.x, y, box.w, box.h, { metal, fill: 'pit', cross: [split] });
    pit(s, box.x + RAIL, y + RAIL, box.w - RAIL * 2, at.header);
    paint({
      x: box.x + RAIL,
      y: y + split + RAIL,
      w: box.w - RAIL * 2,
      h: box.h - split - RAIL * 2,
    });
    const fit = nameLines(ui, id, box.w - RAIL * 2 - 6);
    const step = capHeight(fit.font) + 2;
    const top = y + RAIL + Math.floor((at.header - fit.lines.length * step + 2) / 2);
    fit.lines.forEach((l, i) =>
      drawText(s, l, box.x + Math.floor(box.w / 2), top + i * step, {
        font: fit.font,
        align: 'center',
        style,
      }),
    );
  }
  return hot(ui, `arena:${id}`, { ...box, y });
}

type Line = [text: string, style: StyleName, font: FontName];

/** What makes the highlighted arena dangerous: one line, or a list where there is room. */
function note(ui: Ui, arena: ArenaId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const a = getArena(arena);
  const room = box.w - RAIL * 2 - 12;
  const rows = (font: FontName): number => Math.floor((box.h - RAIL * 2) / (capHeight(font) + 4));
  const about = a.description.replace(/\.$/, '').toUpperCase();
  const list = a.hazards.map((h) => h.toUpperCase());
  let lines: Line[] = [];
  for (const font of [ui.plain, ui.fine]) {
    const joined = wrapEven(font, list.join(' • '), room);
    const danger = rows(font) >= 5 ? list : joined;
    lines = [
      ...wrapEven(font, about, room).map((l): Line => [l, 'bone', font]),
      ...danger.map((l): Line => [l, 'gold', font]),
    ];
    if (lines.length <= rows(font)) break;
    // too much to say: the dangers matter more than the scenery
    lines = lines.slice(-joined.length).slice(0, rows(font));
  }
  const step = capHeight(lines[0]![2]) + 4;
  const top = box.y + Math.floor((box.h - lines.length * step + 4) / 2);
  lines.forEach(([l, style, font], i) =>
    drawText(ui.s, l, box.x + Math.floor(box.w / 2), top + i * step, {
      font,
      align: 'center',
      style,
    }),
  );
}
