/**
 * Choosing teams and the arena, in the style of the match-up screen: a captain with his name plate
 * on one side, the crests and ratings on the other; three arena cards in a row or stacked.
 */
import { ARENAS, getArena, getFaction, type ArenaId, type FactionId } from '../factions/index';
import { drawCrest } from './crest';
import {
  capHeight,
  drawText,
  fitText,
  textWidth,
  wrap,
  wrapEven,
  type FontName,
  type StyleName,
} from './font';
import { KNOB, RAIL, drawFrame, drawPlaque, pit, snap } from './frame';
import { drawNamePlate, plateWidth } from './nameplate';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import {
  captainWidth,
  drawBackdrop,
  drawCaptain,
  drawFog,
  drawMeter,
  drawTitle,
  meterStep,
  splitColumns,
} from './scenery';
import { drawGlow } from './playcall';
import type { Rect } from './surface';
import { TEAM_IDS, teamRatings } from './teams';
import { hot, type Hot, type Ui } from './ui';

export interface TeamSelectState {
  /** Your own team first, then the opponent. */
  step: 'home' | 'away';
  /** The highlighted team. */
  team: FactionId;
  /** The team that is already chosen and cannot play against itself. */
  taken?: FactionId | null;
  /** Seconds since the highlight moved. */
  moved: number;
}

const PICK: readonly Prompt[] = [
  { dirs: ['left', 'right'], label: 'MOVE' },
  { button: 'A', label: 'CHOOSE' },
  { button: 'B', label: 'BACK' },
];
const TITLES = { home: 'PICK YOUR TEAM', away: 'PICK A RIVAL' } as const;
const GAP = 8;

export interface TeamSelectLayout {
  hero: { x: number; y: number; right: boolean };
  plate: { x: number; y: number; w: number; h: 40 | 48 };
  title: { mid: number; y: number; w: number };
  cards: Rect[];
  bars: { x: number; y: number; w: number };
  stars: Rect;
  /** The home field, where a tall screen has room for it. */
  home: Rect | null;
}

const STARS_H = 48;

/** Four crest cards around `mid`: six tiles large, five where the column is narrow or low. */
function crestRow(mid: number, y: number, room: number, low = false): Rect[] {
  const [size, gap] = !low && room >= 48 * 4 + GAP * 3 + 6 ? [48, GAP] : [40, 4];
  const x = mid - Math.floor((size * 4 + gap * 3) / 2);
  return TEAM_IDS.map((_, i) => ({ x: x + i * (size + gap), y, w: size, h: size }));
}

/** Places for the hero, the four crests, the ratings and the star players. */
export function layoutTeamSelect(ui: Ui, step: 'home' | 'away', team: FactionId): TeamSelectLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1;
  const right = step === 'away';
  const cw = captainWidth(ui, team);
  const bars = 4 * meterStep(ui);
  if (!ui.portrait) {
    const { hero, heroW, side, sideW } = splitColumns(ui.w, right, 224);
    const [plateW, barsW] = [plateWidth(heroW), plateWidth(sideW)];
    const plateY = footer - 48 - 27;
    const spare = footer - top - 32 - bars - STARS_H - 4;
    const low = spare < 48;
    const gap = Math.max(0, Math.min(14, Math.floor((spare - (low ? 40 : 48)) / 4)));
    const cards = crestRow(side, top + 32 + gap + 4, sideW, low);
    const barsY = cards[0]!.y + cards[0]!.h + gap;
    const x = side - barsW / 2;
    return {
      hero: { x: hero - Math.floor(cw / 2), y: Math.max(1, plateY + 14 - 150), right },
      plate: { x: hero - plateW / 2, y: plateY, w: plateW, h: 48 },
      title: { mid: side, y: top, w: sideW - 12 },
      cards,
      bars: { x, y: barsY, w: barsW },
      stars: { x, y: barsY + bars + gap, w: barsW, h: STARS_H },
      home: null,
    };
  }
  const mid = Math.floor(ui.w / 2);
  const w = plateWidth(ui.w);
  const fixed = 32 + 48 + 48 + bars + STARS_H;
  const seen = Math.min(136, footer - top - fixed - 30);
  let spare = footer - top - fixed - seen;
  const homeH = spare >= 120 ? Math.min(96, snap(spare - 60)) : 0;
  spare -= homeH;
  const gap = Math.max(6, Math.min(24, Math.floor(spare / (homeH ? 6 : 5))));
  const plateY = top + 32 + gap + seen;
  const cards = crestRow(mid, plateY + 40 + gap + 4, ui.w);
  const barsY = cards[0]!.y + 48 + gap;
  const starsY = barsY + bars + gap - 4;
  return {
    hero: { x: mid - Math.floor(cw / 2), y: plateY - seen, right },
    plate: { x: mid - w / 2, y: plateY, w, h: 40 },
    title: { mid, y: top, w: ui.w - 16 },
    cards,
    bars: { x: mid - w / 2, y: barsY, w },
    stars: { x: mid - w / 2, y: starsY, w, h: STARS_H },
    home: homeH ? { x: mid - 76, y: starsY + STARS_H + gap, w: 152, h: homeH } : null,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

export function drawTeamSelect(ui: Ui, st: TeamSelectState, t: number): Hot[] {
  const at = layoutTeamSelect(ui, st.step, st.team);
  const faction = getFaction(st.team);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 1);
  const slide = ui.calm
    ? 0
    : Math.round((1 - ease(st.moved / 0.22)) * ui.w * 0.5) * (at.hero.right ? 1 : -1);
  drawCaptain(ui, st.team, at.hero.x + slide, at.hero.y, at.plate.y + 24, at.hero.right);
  drawFog(ui, at.plate.y - 6, 40, t);
  drawNamePlate(
    ui,
    st.team,
    at.plate.x + Math.round(slide / 3),
    at.plate.y,
    at.plate.h,
    'steel',
    at.plate.w,
  );
  if (!ui.portrait) {
    const kind = faction.species.toUpperCase();
    const w = textWidth('text', kind) + 26;
    const x = at.plate.x + Math.floor((at.plate.w - w) / 2);
    drawPlaque(ui.s, x, at.plate.y + at.plate.h + 4, w, 20);
    drawText(ui.s, kind, x + 13, at.plate.y + at.plate.h + 9, { style: 'gold' });
  }
  drawTitle(ui, TITLES[st.step], { mid: at.title.mid, y: at.title.y, room: at.title.w });
  const hots = at.cards.flatMap((box, i) => crestCard(ui, st, TEAM_IDS[i]!, box, at.bars.y));
  teamRatings(st.team).forEach((r, i) => {
    const fill = ui.calm ? 1 : ease((st.moved - i * 0.04) / 0.3);
    drawMeter(
      ui,
      st.team,
      r.label,
      r.value,
      at.bars.x,
      at.bars.y + i * meterStep(ui),
      at.bars.w,
      fill,
    );
  });
  stars(ui, st.team, at.stars);
  if (at.home) homeField(ui, faction.homeArena, at.home);
  return [...hots, ...drawFooter(ui, PICK)];
}

function crestCard(ui: Ui, st: TeamSelectState, id: FactionId, box: Rect, below: number): Hot[] {
  const { s } = ui;
  const on = id === st.team;
  const taken = id === st.taken;
  const y = box.y - (on ? 4 : 0);
  if (on) drawGlow(ui, { ...box, y });
  drawFrame(s, box.x, y, box.w, box.h, { metal: on ? 'gold' : 'iron', fill: 'pit' });
  const inset = Math.floor((box.w - 32) / 2);
  drawCrest(s, ui.art, id, 32, box.x + inset, y + inset - 1);
  if (!on) s.shade(box.x + RAIL, y + RAIL, box.w - RAIL * 2, box.h - RAIL * 2, taken ? 3 : 1);
  if (taken) {
    // a tag that hangs below the card, clear of the face and of the ratings
    const tag = Math.min(y + box.h - 7, below - 19);
    drawPlaque(s, box.x + 5, tag, box.w - 10, 18);
    drawText(s, 'YOU', box.x + Math.floor(box.w / 2) + 1, tag + 4, {
      align: 'center',
      style: 'gold',
    });
  }
  // nobody plays against himself: your own team is on show there, not on offer
  return taken ? [] : hot(ui, `team:${id}`, { ...box, y });
}

function stars(ui: Ui, id: FactionId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const step = capHeight('text') + 3;
  const top = box.y + Math.floor((box.h - step * 3 + 3) / 2);
  getFaction(id).stars.forEach((p, i) => {
    const { font } = fitText(p.name, box.w - 46, ['text', 'small']);
    const y = top + i * step;
    drawText(ui.s, p.position, box.x + 12, y, { style: 'gold' });
    drawText(ui.s, p.name, box.x + 36, y + (font === 'small' ? 1 : 0), { font });
  });
}

/** Middle part of an arena picture inside a box. */
function postcard(ui: Ui, id: ArenaId, view: Rect, dim: number): void {
  const pic = ui.art.get(`arena-${id}`);
  if (!pic) return;
  const part = {
    x: Math.floor((pic.w - view.w) / 2),
    y: Math.floor((pic.h - view.h) / 2),
    w: view.w,
    h: view.h,
  };
  ui.s.blit(pic, view.x, view.y, { part });
  if (dim) ui.s.shade(view.x, view.y, view.w, view.h, dim);
}

function homeField(ui: Ui, id: ArenaId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  postcard(
    ui,
    id,
    { x: box.x + RAIL, y: box.y + RAIL, w: box.w - RAIL * 2, h: box.h - RAIL * 2 },
    0,
  );
  const name = getArena(id).name.toUpperCase();
  const w = textWidth('text', name) + 24;
  const x = box.x + Math.floor((box.w - w) / 2);
  drawPlaque(ui.s, x, box.y + box.h - 13, w, 20);
  drawText(ui.s, name, x + 12, box.y + box.h - 8);
}

export interface ArenaSelectLayout {
  stacked: boolean;
  cards: Rect[];
  /** Height of the name bar in a card (side by side only). */
  header: number;
  note: Rect;
}

const PICTURE = { w: 144, h: 88 } as const;

export function layoutArenaSelect(ui: Ui): ArenaSelectLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1 + 32;
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  if (!ui.portrait) {
    const w = Math.min(PICTURE.w + RAIL * 2 - 2, snap((ui.w - 16 - 2 * GAP) / 3));
    const header = 25;
    const noteH = 40;
    const h = Math.min(snap(footer - top - noteH - 22), RAIL * 3 + header + PICTURE.h);
    const cardH = snap(h);
    const spare = footer - top - cardH - noteH;
    const y = top + Math.floor(spare / 2) + 2;
    const total = w * 3 + GAP * 2;
    const x = mid - Math.floor(total / 2);
    return {
      stacked: false,
      header,
      cards: ARENAS.map((_, i) => ({ x: x + i * (w + GAP), y, w, h: cardH })),
      note: { x, y: footer - noteH, w: snap(total), h: noteH },
    };
  }
  const w = snap(ui.w - 14);
  const noteH = footer - top > 460 ? 88 : 56;
  const h = Math.min(PICTURE.h + RAIL * 2 - 2, snap((footer - top - noteH - 4 * 12) / 3));
  const spare = footer - top - noteH - h * 3;
  const gap = Math.min(40, Math.floor(spare / 5));
  const y = top + Math.floor((spare - gap * 3) / 2);
  const x = mid - Math.floor(w / 2);
  return {
    stacked: true,
    header: 0,
    cards: ARENAS.map((_, i) => ({ x, y: y + i * (h + gap), w, h })),
    note: { x, y: y + 3 * (h + gap), w, h: noteH },
  };
}

export function drawArenaSelect(ui: Ui, arena: ArenaId): Hot[] {
  const at = layoutArenaSelect(ui);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 2);
  drawTitle(ui, 'PICK THE ARENA');
  const hots = ARENAS.flatMap((a, i) => arenaCard(ui, a.id, at, at.cards[i]!, a.id === arena));
  note(ui, arena, at.note);
  return [...hots, ...drawFooter(ui, PICK)];
}

function arenaCard(ui: Ui, id: ArenaId, at: ArenaSelectLayout, box: Rect, on: boolean): Hot[] {
  const { s } = ui;
  const y = box.y - (on ? 4 : 0);
  const name = getArena(id).name.toUpperCase();
  const metal = on ? 'gold' : 'iron';
  const style = on ? 'bone' : 'dim';
  if (on) drawGlow(ui, { ...box, y });
  const paint = (view: Rect): void => postcard(ui, id, view, on ? 0 : 1);
  if (at.stacked) {
    drawFrame(s, box.x, y, box.w, box.h, { metal, fill: 'pit' });
    const view = { x: box.x + RAIL, y: y + RAIL, w: 130, h: box.h - RAIL * 2 };
    paint(view);
    s.rect(view.x + view.w, view.y, 1, view.h, 0xff000000);
    const x = view.x + view.w + 8;
    const lines = wrap('text', name, box.w - 130 - RAIL * 2 - 12);
    const top = y + Math.floor((box.h - lines.length * 14 + 4) / 2);
    lines.forEach((l, i) => drawText(s, l, x, top + i * 14, { style }));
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
    const fit = fitText(name, box.w - RAIL * 2 - 6, ['text', 'small'], 2);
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

/** What makes the highlighted arena dangerous: one line, or a list where there is room. */
function note(ui: Ui, arena: ArenaId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const a = getArena(arena);
  const room = box.w - RAIL * 2 - 12;
  const rows = (font: FontName): number => Math.floor((box.h - RAIL * 2) / (capHeight(font) + 4));
  const about = a.description.replace(/\.$/, '').toUpperCase();
  const list = a.hazards.map((h) => h.toUpperCase());
  let lines: [string, StyleName, FontName][] = [];
  for (const font of ['text', ui.fine] as const) {
    const joined = wrapEven(font, list.join(' • '), room);
    const danger = rows(font) >= 5 ? list : joined;
    lines = [
      ...wrapEven(font, about, room).map((l) => [l, 'bone', font] as [string, StyleName, FontName]),
      ...danger.map((l) => [l, 'gold', font] as [string, StyleName, FontName]),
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
