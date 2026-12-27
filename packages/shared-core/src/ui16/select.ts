/**
 * Choosing teams and the arena, in the style of the match-up screen: a captain with his name plate
 * on one side, the crests and ratings on the other; three arena cards in a row or stacked.
 */
import { ARENAS, getArena, getFaction, type ArenaId, type FactionId } from '../factions/index';
import { drawCrest } from './crest';
import { capHeight, drawText, fitText, textWidth, wrap, type FontName, type StyleName } from './font';
import { KNOB, RAIL, drawFrame, drawPlaque, pit, snap } from './frame';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import { METER_STEP, PLATE_W, captainWidth, drawBackdrop, drawCaptain, drawFog, drawMeter, drawNamePlate, drawTitle } from './scenery';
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
const CARD = 48;
const GAP = 8;

export interface TeamSelectLayout {
  hero: { x: number; y: number; right: boolean };
  plate: { x: number; y: number; h: 40 | 48 };
  title: { mid: number; y: number; w: number };
  cards: Rect[];
  bars: { x: number; y: number };
  stars: Rect;
  /** The home field, where a tall screen has room for it. */
  home: Rect | null;
}

const STARS_H = 48;

/** Places for the hero, the four crests, the ratings and the star players. */
export function layoutTeamSelect(ui: Ui, step: 'home' | 'away', team: FactionId): TeamSelectLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1;
  const right = step === 'away';
  const cw = captainWidth(ui, team);
  const row = CARD * 4 + GAP * 3;
  const cardRow = (mid: number, y: number): Rect[] =>
    TEAM_IDS.map((_, i) => ({ x: mid - Math.floor(row / 2) + i * (CARD + GAP), y, w: CARD, h: CARD }));
  const bars = 4 * METER_STEP;
  const px = (mid: number): number => mid - Math.floor(PLATE_W / 2);
  if (!ui.portrait) {
    const half = Math.floor(ui.w / 2);
    const heroMid = right ? ui.w - Math.floor(half / 2) : Math.floor(half / 2);
    const mid = right ? Math.floor(half / 2) + 2 : ui.w - Math.floor(half / 2) - 2;
    const plateY = footer - 48 - 27;
    const spare = Math.max(0, footer - top - 32 - CARD - bars - STARS_H - 4);
    const gap = Math.min(14, Math.floor(spare / 4));
    const cards = cardRow(mid, top + 32 + gap + 4);
    const barsY = cards[0]!.y + CARD + gap;
    return {
      hero: { x: heroMid - Math.floor(cw / 2), y: Math.max(1, plateY + 14 - 150), right },
      plate: { x: px(heroMid), y: plateY, h: 48 },
      title: { mid, y: top, w: half - 14 },
      cards,
      bars: { x: px(mid), y: barsY },
      stars: { x: px(mid), y: barsY + bars + gap, w: PLATE_W, h: STARS_H },
      home: null,
    };
  }
  const mid = Math.floor(ui.w / 2);
  const fixed = 32 + 48 + CARD + bars + STARS_H;
  const seen = Math.min(136, footer - top - fixed - 30);
  let spare = footer - top - fixed - seen;
  const homeH = spare >= 120 ? Math.min(96, snap(spare - 60)) : 0;
  spare -= homeH;
  const gap = Math.max(6, Math.min(24, Math.floor(spare / (homeH ? 6 : 5))));
  const plateY = top + 32 + gap + seen;
  const cards = cardRow(mid, plateY + 40 + gap + 4);
  const barsY = cards[0]!.y + CARD + gap;
  const starsY = barsY + bars + gap - 4;
  return {
    hero: { x: mid - Math.floor(cw / 2), y: plateY - seen, right },
    plate: { x: px(mid), y: plateY, h: 40 },
    title: { mid, y: top, w: ui.w - 16 },
    cards,
    bars: { x: px(mid), y: barsY },
    stars: { x: px(mid), y: starsY, w: PLATE_W, h: STARS_H },
    home: homeH ? { x: mid - 76, y: starsY + STARS_H + gap, w: 152, h: homeH } : null,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

export function drawTeamSelect(ui: Ui, st: TeamSelectState, t: number): Hot[] {
  const at = layoutTeamSelect(ui, st.step, st.team);
  const faction = getFaction(st.team);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 1);
  const slide = ui.calm ? 0 : Math.round((1 - ease(st.moved / 0.22)) * ui.w * 0.5) * (at.hero.right ? 1 : -1);
  drawCaptain(ui, st.team, at.hero.x + slide, at.hero.y, at.plate.y + 24, at.hero.right);
  drawFog(ui, at.plate.y - 6, 40, t);
  drawNamePlate(ui, st.team, at.plate.x + Math.round(slide / 3), at.plate.y, at.plate.h);
  if (!ui.portrait) {
    const kind = faction.species.toUpperCase();
    const w = textWidth('text', kind) + 26;
    const x = at.plate.x + Math.floor((PLATE_W - w) / 2);
    drawPlaque(ui.s, x, at.plate.y + at.plate.h + 4, w, 20);
    drawText(ui.s, kind, x + 13, at.plate.y + at.plate.h + 9, { style: 'gold' });
  }
  drawTitle(ui, TITLES[st.step], { mid: at.title.mid, y: at.title.y, room: at.title.w });
  const hots = at.cards.map((box, i) => crestCard(ui, st, TEAM_IDS[i]!, box));
  teamRatings(st.team).forEach((r, i) => {
    const fill = ui.calm ? 1 : ease((st.moved - i * 0.04) / 0.3);
    drawMeter(ui, st.team, r.label, r.value, at.bars.x, at.bars.y + i * METER_STEP, PLATE_W, fill);
  });
  stars(ui, st.team, at.stars);
  if (at.home) homeField(ui, faction.homeArena, at.home);
  return [...hots, ...drawFooter(ui, PICK)];
}

function crestCard(ui: Ui, st: TeamSelectState, id: FactionId, box: Rect): Hot {
  const { s } = ui;
  const on = id === st.team;
  const taken = id === st.taken;
  const y = box.y - (on ? 4 : 0);
  if (on) drawGlow(ui, { ...box, y });
  drawFrame(s, box.x, y, box.w, box.h, { metal: on ? 'gold' : 'iron', fill: 'pit' });
  drawCrest(s, ui.art, id, 32, box.x + 8, y + 7);
  if (!on) s.shade(box.x + RAIL, y + RAIL, box.w - RAIL * 2, box.h - RAIL * 2, taken ? 3 : 1);
  if (taken) {
    // a tag that hangs below the card, clear of the face
    drawPlaque(s, box.x + 5, y + box.h - 7, box.w - 10, 18);
    drawText(s, 'YOU', box.x + Math.floor(box.w / 2) + 1, y + box.h - 3, { align: 'center', style: 'gold' });
  }
  return hot(ui, `team:${id}`, box);
}

function stars(ui: Ui, id: FactionId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const step = capHeight('text') + 3;
  const top = box.y + Math.floor((box.h - step * 3 + 3) / 2);
  getFaction(id).stars.forEach((p, i) => {
    drawText(ui.s, p.position, box.x + 12, top + i * step, { style: 'gold' });
    drawText(ui.s, p.name, box.x + 36, top + i * step);
  });
}

/** Middle part of an arena picture inside a box. */
function postcard(ui: Ui, id: ArenaId, view: Rect, dim: number): void {
  const pic = ui.art.get(`arena-${id}`);
  if (!pic) return;
  const part = { x: Math.floor((pic.w - view.w) / 2), y: Math.floor((pic.h - view.h) / 2), w: view.w, h: view.h };
  ui.s.blit(pic, view.x, view.y, { part });
  if (dim) ui.s.shade(view.x, view.y, view.w, view.h, dim);
}

function homeField(ui: Ui, id: ArenaId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  postcard(ui, id, { x: box.x + RAIL, y: box.y + RAIL, w: box.w - RAIL * 2, h: box.h - RAIL * 2 }, 0);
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
  const gap = Math.min(26, Math.floor(spare / 5));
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
  const hots = ARENAS.map((a, i) => arenaCard(ui, a.id, at, at.cards[i]!, a.id === arena));
  note(ui, arena, at.note);
  return [...hots, ...drawFooter(ui, PICK)];
}

function arenaCard(ui: Ui, id: ArenaId, at: ArenaSelectLayout, box: Rect, on: boolean): Hot {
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
    paint({ x: box.x + RAIL, y: y + split + RAIL, w: box.w - RAIL * 2, h: box.h - split - RAIL * 2 });
    const fit = fitText(name, box.w - RAIL * 2 - 6, ['text', 'small'], 2);
    const step = capHeight(fit.font) + 2;
    const top = y + RAIL + Math.floor((at.header - fit.lines.length * step + 2) / 2);
    fit.lines.forEach((l, i) => drawText(s, l, box.x + Math.floor(box.w / 2), top + i * step, { font: fit.font, align: 'center', style }));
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
    const joined = wrap(font, list.join(' • '), room);
    const danger = rows(font) >= 5 ? list : joined;
    lines = [
      ...wrap(font, about, room).map((l) => [l, 'bone', font] as [string, StyleName, FontName]),
      ...danger.map((l) => [l, 'gold', font] as [string, StyleName, FontName]),
    ];
    if (lines.length <= rows(font)) break;
    // too much to say: the dangers matter more than the scenery
    lines = lines.slice(-joined.length).slice(0, rows(font));
  }
  const step = capHeight(lines[0]![2]) + 4;
  const top = box.y + Math.floor((box.h - lines.length * step + 4) / 2);
  lines.forEach(([l, style, font], i) => drawText(ui.s, l, box.x + Math.floor(box.w / 2), top + i * step, { font, align: 'center', style }));
}
