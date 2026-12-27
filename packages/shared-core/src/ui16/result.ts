/** Half time and final result: the winner with a golden name plate, the score and the numbers. */
import type { FactionId } from '../factions/index';
import { drawCrest } from './crest';
import { capHeight, drawText, fitText, textWidth } from './font';
import { grain } from './carve';
import { PLUM, ink } from './colors';
import { KNOB, RAIL, drawFrame, drawPlaque, snap } from './frame';
import { SKULL, STAR } from './icons';
import { drawNamePlate, plateWidth } from './nameplate';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import {
  captainWidth,
  drawBackdrop,
  drawCaptain,
  drawFog,
  drawTitle,
  splitColumns,
} from './scenery';
import type { Rect } from './surface';
import { teamLook } from './teams';
import type { Hot, Ui } from './ui';

export interface StatRow {
  label: string;
  home: number;
  away: number;
  /** Which value is the good one; the better side is shown in gold. */
  best?: 'high' | 'low';
  /** Casualties carry a small skull. */
  skull?: boolean;
}

export interface ResultState {
  /** FINAL SCORE, HALF TIME. */
  title: string;
  home: { team: FactionId; score: number };
  away: { team: FactionId; score: number };
  /** Who is ahead; null for a tie. */
  winner: 'home' | 'away' | null;
  /** Word on the tag below the name plate: WINNER, LEADS, TIE GAME. */
  tag: string;
  rows: readonly StatRow[];
  prompts?: readonly Prompt[];
}

const PROMPTS: readonly Prompt[] = [
  { button: 'A', label: 'REMATCH' },
  { button: 'B', label: 'NEW TEAMS' },
];
const BOX_W = 208;
const SCORE_H = 80;
/** Where the face is in every captain's picture. */
const FACE_X = 128;
/** Row with both crests on top of the numbers, where there is room. */
const HEAD_H = 20;

export interface ResultLayout {
  hero: { mid: number; w: number; room: number; plateY: number; captainY: number };
  title: { mid: number; y: number; room: number };
  score: Rect;
  table: Rect;
  rowH: number;
  /** Height of the row with the crests; 0 where the numbers need the room. */
  head: number;
  /** Two captains in frames when nobody is ahead: top and height of the frames, row of the plate. */
  pair: { y: number; h: number; w: number; tag: number };
}

/** The pair stands on its plate, or level with the numbers beside it. */
function layoutPair(
  plateY: number,
  captainY: number,
  room: number,
  middle?: number,
): ResultLayout['pair'] {
  const h = snap(plateY + 10 - Math.max(6, captainY));
  const tag = middle === undefined ? plateY + 2 : middle + Math.floor((h + 24) / 2) - 32;
  return { y: tag + 8 - h, h, w: Math.min(112, snap((room - 12) / 2)), tag };
}

export function layoutResult(ui: Ui, winner: ResultState['winner'], rows: number): ResultLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1;
  const half = Math.floor(ui.w / 2);
  const wide = !ui.portrait;
  const cols = wide
    ? splitColumns(ui.w, winner === 'away', BOX_W + 12)
    : { hero: half, heroW: ui.w, side: half, sideW: ui.w };
  const mid = cols.side;
  const w = Math.min(BOX_W, snap(cols.sideW - 8));
  const x = mid - w / 2;
  const free = footer - top - 32 - SCORE_H - (wide ? 0 : 40 + 24 + 100);
  const head = free - 34 >= rows * 15 + HEAD_H ? HEAD_H : 0;
  const rowH = Math.max(12, Math.min(20, Math.floor((free - 34 - head) / rows)));
  const tableH = Math.ceil((rows * rowH + head + RAIL * 2 + 2) / 8) * 8;
  if (wide) {
    const gap = Math.max(4, Math.min(16, Math.floor((footer - top - 32 - SCORE_H - tableH) / 3)));
    const plateY = footer - 48 - 27;
    const scoreY = top + 32 + gap;
    const captainY = Math.max(1, plateY + 14 - 150);
    const middle = Math.floor((top + scoreY + SCORE_H + gap + tableH) / 2);
    return {
      hero: {
        mid: cols.hero,
        w: plateWidth(cols.heroW),
        room: cols.heroW,
        plateY,
        captainY,
      },
      pair: layoutPair(plateY, captainY, cols.heroW, middle),
      title: { mid, y: top, room: cols.sideW - 12 },
      score: { x, y: scoreY, w, h: SCORE_H },
      table: { x, y: scoreY + SCORE_H + gap, w, h: tableH },
      rowH,
      head,
    };
  }
  const fixed = 32 + 40 + 22 + SCORE_H + tableH;
  const seen = Math.min(136, footer - top - fixed - 24);
  const gap = Math.max(5, Math.min(36, Math.floor((footer - top - fixed - seen) / 4)));
  const plateY = top + 32 + gap + seen;
  const scoreY = plateY + 40 + 22 + gap;
  return {
    hero: { mid, w: plateWidth(ui.w), room: ui.w, plateY, captainY: plateY - seen },
    pair: layoutPair(plateY, plateY - seen, ui.w),
    title: { mid, y: top, room: ui.w - 16 },
    score: { x, y: scoreY, w, h: SCORE_H },
    table: { x, y: scoreY + SCORE_H + gap, w, h: tableH },
    rowH,
    head,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
/** Numbers count up while the screen opens. */
const rolling = (ui: Ui, n: number, t: number): number =>
  ui.calm ? n : Math.round(n * ease((t - 0.25) / 0.8));

export function drawResult(ui: Ui, st: ResultState, t: number): Hot[] {
  const at = layoutResult(ui, st.winner, st.rows.length);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 1);
  hero(ui, st, at, t);
  drawTitle(ui, st.title, { mid: at.title.mid, y: at.title.y, room: at.title.room, metal: 'gold' });
  scores(ui, st, at.score, t);
  table(ui, st, at, t);
  return drawFooter(ui, st.prompts ?? PROMPTS);
}

function hero(ui: Ui, st: ResultState, at: ResultLayout, t: number): void {
  const { mid, w: plateW, plateY, captainY } = at.hero;
  const right = st.winner === 'away';
  const slide = ui.calm ? 0 : Math.round((1 - ease(t / 0.35)) * ui.w * 0.5) * (right ? 1 : -1);
  const h = ui.portrait ? 40 : 48;
  if (st.winner) {
    const { team } = st[st.winner];
    drawCaptain(
      ui,
      team,
      mid - Math.floor(captainWidth(ui, team) / 2) + slide,
      captainY,
      plateY + 24,
      right,
    );
    drawFog(ui, plateY - 6, 40, t);
    drawNamePlate(ui, team, mid - plateW / 2, plateY, h, 'gold', plateW);
  } else {
    // nobody won: both captains look at each other from their own frames
    const { y, h: tall, w, tag } = at.pair;
    portrait(ui, st.home.team, { x: mid - 4 - w + slide, y, w, h: tall }, false);
    portrait(ui, st.away.team, { x: mid + 4 - slide, y, w, h: tall }, true);
    drawTitle(ui, st.tag, { mid, y: tag, room: plateW, metal: 'gold' });
    return;
  }
  const w = textWidth('text', st.tag) + 60;
  const x = mid - Math.floor(w / 2);
  const y = plateY + h + 4;
  drawPlaque(ui.s, x, y, w, 20, 'gold');
  drawText(ui.s, st.tag, mid, y + 5, { align: 'center', style: 'gold' });
  ui.s.blit(STAR, x + 11, y + 5);
  ui.s.blit(STAR, x + w - 20, y + 5);
}

/** A captain's head and shoulders in a frame, with a light in the team's colour behind him. */
function portrait(ui: Ui, team: FactionId, box: Rect, right: boolean): void {
  const { s } = ui;
  const { ramp, captain } = teamLook(team);
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const view = { x: box.x + RAIL, y: box.y + RAIL, w: box.w - RAIL * 2, h: box.h - RAIL * 2 };
  for (let y = 0; y < view.h; y++)
    for (let x = 0; x < view.w; x++) {
      const far = Math.hypot(x / view.w - 0.5, y / view.h - 0.38) + grain(x, y, 44) * 0.08;
      s.set(view.x + x, view.y + y, far < 0.3 ? ramp[1] : far < 0.52 ? ramp[0] : PLUM);
    }
  const pic = ui.art.get(captain);
  if (!pic) return;
  const air = 5;
  const h = Math.min(pic.h, view.h - air);
  s.blit(pic, view.x, view.y + view.h - h, {
    flipX: right,
    part: { x: FACE_X - Math.floor(view.w / 2), y: 0, w: view.w, h },
  });
}

/** Two rows: head, short name, big score. The side that is behind steps back. */
function scores(ui: Ui, st: ResultState, box: Rect, t: number): void {
  const { s } = ui;
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  (['home', 'away'] as const).forEach((who, i) => {
    const { team, score } = st[who];
    const y = box.y + RAIL + i * 35;
    const ahead = st.winner === who;
    s.rect(box.x + RAIL + 1, y + 1, 3, 33, teamLook(team).ramp[2]);
    drawCrest(s, ui.art, team, 32, box.x + 9, y + 1);
    const nick = teamLook(team).nick;
    const room = box.w - 47 - 13 - textWidth('mega', '00') - 4;
    const { font, width } = fitText(nick, room, ['head', 'text', 'small']);
    // very narrow windows: the crest says who it is
    if (width <= room)
      drawText(s, nick, box.x + 47, y + Math.floor((35 - capHeight(font)) / 2), {
        font,
        style: font === 'head' ? 'stone' : 'bone',
      });
    drawText(s, String(rolling(ui, score, t)), box.x + box.w - 13, y + 2, {
      font: 'mega',
      align: 'right',
      style: ahead ? 'goldStone' : 'stone',
    });
    if (st.winner && !ahead) s.shade(box.x + RAIL, y, box.w - RAIL * 2, 35, 1);
  });
  s.rect(box.x + RAIL + 3, box.y + box.h / 2, box.w - RAIL * 2 - 6, 1, ink('433'));
}

function table(ui: Ui, st: ResultState, at: ResultLayout, t: number): void {
  const { s } = ui;
  const box = at.table;
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const x0 = box.x + RAIL;
  const x1 = box.x + box.w - RAIL;
  const start = box.y + Math.floor((box.h - st.rows.length * at.rowH - at.head) / 2);
  const top = start + at.head;
  // whose numbers are whose: team colours down both sides and a crest on top of each, or on the
  // corners of the frame where the numbers need all the room
  for (const [who, x, crest, corner] of [
    ['home', x0 + 1, x0 + 7, box.x - 5],
    ['away', x1 - 4, x1 - 23, box.x + box.w - 11],
  ] as const) {
    s.rect(x, start, 3, at.head + st.rows.length * at.rowH, teamLook(st[who].team).ramp[2]);
    if (at.head) drawCrest(s, ui.art, st[who].team, 16, crest, start + 1);
    else drawCrest(s, ui.art, st[who].team, 16, corner, box.y - 6);
  }
  if (at.head)
    drawText(s, 'MATCH STATS', box.x + box.w / 2, start + 5, { align: 'center', style: 'gold' });
  st.rows.forEach((r, i) => {
    const y = top + i * at.rowH;
    if (i % 2 === 0) s.rect(x0 + 4, y, x1 - x0 - 8, at.rowH, ink('212'));
    const ty = y + Math.floor((at.rowH - 10) / 2);
    const lead =
      r.home === r.away || !r.best ? 0 : r.home > r.away === (r.best === 'high') ? -1 : 1;
    const value = (n: number, left: boolean): void => {
      const x = left ? x0 + 10 : x1 - 10;
      const style = lead === (left ? -1 : 1) ? 'gold' : 'bone';
      const w = drawText(s, String(rolling(ui, n, t)), x, ty, {
        style,
        align: left ? 'left' : 'right',
      });
      if (r.skull) s.blit(SKULL, left ? x + w + 4 : x - w - 4 - SKULL.w, ty);
    };
    value(r.home, true);
    value(r.away, false);
    drawText(s, r.label, box.x + box.w / 2, ty, { align: 'center' });
  });
}
