/** Half time and final result: the winner with a golden name plate, the score and the numbers. */
import type { FactionId } from '../factions/index';
import { drawCrest } from './crest';
import { capHeight, drawText, fitText, textWidth } from './font';
import { ink } from './colors';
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
/** Width of the picture when two captains share it. */
const FACE_OFF = 232;

export interface ResultLayout {
  hero: { mid: number; w: number; plateY: number; captainY: number };
  title: { mid: number; y: number; room: number };
  score: Rect;
  table: Rect;
  rowH: number;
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
  const rowH = Math.max(12, Math.min(20, Math.floor((free - 34) / rows)));
  const tableH = Math.ceil((rows * rowH + RAIL * 2 + 2) / 8) * 8;
  if (wide) {
    const gap = Math.max(4, Math.min(16, Math.floor((footer - top - 32 - SCORE_H - tableH) / 3)));
    const plateY = footer - 48 - 27;
    const scoreY = top + 32 + gap;
    return {
      hero: { mid: cols.hero, w: plateWidth(cols.heroW), plateY, captainY: Math.max(1, plateY + 14 - 150) },
      title: { mid, y: top, room: cols.sideW - 12 },
      score: { x, y: scoreY, w, h: SCORE_H },
      table: { x, y: scoreY + SCORE_H + gap, w, h: tableH },
      rowH,
    };
  }
  const fixed = 32 + 40 + 22 + SCORE_H + tableH;
  const seen = Math.min(136, footer - top - fixed - 24);
  const gap = Math.max(5, Math.min(34, Math.floor((footer - top - fixed - seen) / 5)));
  const plateY = top + 32 + gap + seen;
  const scoreY = plateY + 40 + 22 + gap;
  return {
    hero: { mid, w: plateWidth(ui.w), plateY, captainY: plateY - seen },
    title: { mid, y: top, room: ui.w - 16 },
    score: { x, y: scoreY, w, h: SCORE_H },
    table: { x, y: scoreY + SCORE_H + gap, w, h: tableH },
    rowH,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
/** Numbers count up while the screen opens. */
const rolling = (ui: Ui, n: number, t: number): number => (ui.calm ? n : Math.round(n * ease((t - 0.25) / 0.8)));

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
  const h = ui.portrait ? 40 : 48;
  const slide = ui.calm ? 0 : Math.round((1 - ease(t / 0.35)) * ui.w * 0.5) * (right ? 1 : -1);
  if (st.winner) {
    const { team } = st[st.winner];
    drawCaptain(ui, team, mid - Math.floor(captainWidth(ui, team) / 2) + slide, captainY, plateY + 24, right);
    drawFog(ui, plateY - 6, 40, t);
    drawNamePlate(ui, team, mid - plateW / 2, plateY, h, 'gold', plateW);
  } else {
    // nobody won: both captains nose to nose on a shared plate
    const faces = Math.min(FACE_OFF, plateW + 32);
    const box = { x: mid - faces / 2, y: 0, w: faces, h: ui.h };
    ui.s.clip(box, () => {
      const wide = captainWidth(ui, st.away.team);
      drawCaptain(ui, st.away.team, box.x + faces + 52 - wide - slide, captainY, plateY + 24, true);
      drawCaptain(ui, st.home.team, box.x - 52 + slide, captainY, plateY + 24);
    });
    drawFog(ui, plateY - 6, 40, t);
    drawTitle(ui, st.tag, { mid, y: plateY + 2, room: plateW, metal: 'gold' });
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

/** Two rows: head, short name, big score. The side that is behind steps back. */
function scores(ui: Ui, st: ResultState, box: Rect, t: number): void {
  const { s } = ui;
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  (['home', 'away'] as const).forEach((who, i) => {
    const { team, score } = st[who];
    const y = box.y + RAIL + i * 35;
    const ahead = st.winner === who;
    drawCrest(s, ui.art, team, 32, box.x + 9, y + 1);
    const nick = teamLook(team).nick;
    const room = box.w - 47 - 13 - textWidth('mega', '00') - 4;
    const { font, width } = fitText(nick, room, ['head', 'text', 'small']);
    // very narrow windows: the crest says who it is
    if (width <= room)
      drawText(s, nick, box.x + 47, y + Math.floor((35 - capHeight(font)) / 2), { font, style: font === 'head' ? 'stone' : 'bone' });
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
  const top = box.y + Math.floor((box.h - st.rows.length * at.rowH) / 2);
  st.rows.forEach((r, i) => {
    const y = top + i * at.rowH;
    if (i % 2 === 0) s.rect(x0 + 1, y, x1 - x0 - 2, at.rowH, ink('212'));
    const ty = y + Math.floor((at.rowH - 10) / 2);
    const lead = r.home === r.away || !r.best ? 0 : r.home > r.away === (r.best === 'high') ? -1 : 1;
    const value = (n: number, left: boolean): void => {
      const x = left ? x0 + 10 : x1 - 10;
      const style = lead === (left ? -1 : 1) ? 'gold' : 'bone';
      const w = drawText(s, String(rolling(ui, n, t)), x, ty, { style, align: left ? 'left' : 'right' });
      if (r.skull) s.blit(SKULL, left ? x + w + 4 : x - w - 4 - SKULL.w, ty);
    };
    value(r.home, true);
    value(r.away, false);
    drawText(s, r.label, box.x + box.w / 2, ty, { align: 'center' });
  });
}
