/** Half time and final result: the winner with a golden name plate, the score and the numbers. */
import type { FactionId } from '../factions/index';
import { grain } from './carve';
import { PLUM, ink } from './colors';
import { drawCrest } from './crest';
import { capHeight, drawText, fitText, textWidth } from './font';
import { RAIL, drawFrame, drawPlaque } from './frame';
import { SKULL, STAR } from './icons';
import { drawNamePlate, tagRows } from './nameplate';
import { drawFooter, type Prompt } from './prompt';
import { airOf, layoutResult, type ResultLayout } from './resultLayout';
import { captainWidth, drawBackdrop, drawCaptain, drawFog, drawTitle } from './scenery';
import type { Rect } from './surface';
import { teamLook } from './teams';
import { FACE_X } from './tight';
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
  /** The numbers, any that the game counts or none. Six rows fit every window. */
  rows: readonly StatRow[];
  prompts?: readonly Prompt[];
}

export const RESULT_PROMPTS: readonly Prompt[] = [
  { button: 'A', label: 'REMATCH' },
  { button: 'B', label: 'NEW TEAMS' },
];
/** Yards can be negative: sacks count against passing. Adding 0 turns -0 into 0. */
const digits = (n: number): string => String(Math.round(n) + 0);
const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;
/** Numbers count up while the screen opens. */
const rolling = (ui: Ui, n: number, t: number): number =>
  ui.calm ? n : Math.round(n * ease((t - 0.25) / 0.8));

export function drawResult(ui: Ui, st: ResultState, t: number): Hot[] {
  const at = layoutResult(ui, st);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 1);
  if (at.hero && at.pair) hero(ui, st, at.hero, at.pair, t);
  if (at.title) drawTitle(ui, st.title, { ...at.title, metal: 'gold' });
  if (at.line) scoreLine(ui, st, at.score, at.line, t);
  else scores(ui, st, at.score, t);
  if (at.tag !== null) tagPlate(ui, st.tag, at.score.x + at.score.w / 2, at.tag, at.score.w);
  if (at.table) table(ui, st, at, at.table, t);
  return drawFooter(ui, st.prompts ?? RESULT_PROMPTS);
}

/** WINNER on a golden plate between two stars, or without them where it is narrow. */
function tagPlate(ui: Ui, tag: string, mid: number, y: number, room: number): void {
  const font = textWidth(ui.plain, tag) + 20 <= room ? ui.plain : ui.fine;
  const starred = textWidth(font, tag) + 60 <= room;
  const w = Math.min(room, textWidth(font, tag) + (starred ? 60 : 20));
  const x = Math.floor(mid - w / 2);
  const h = tagRows(ui);
  drawPlaque(ui.s, x, y, w, h, 'gold');
  const textY = y + ((h - capHeight(font)) >> 1);
  drawText(ui.s, tag, Math.floor(mid), textY, { font, align: 'center', style: 'gold' });
  if (!starred) return;
  for (const sx of [x + 11, x + w - 20]) {
    ui.s.blit(STAR, sx, y + (h >> 1) - 5);
    ui.s.note('picture', sx, y + (h >> 1) - 5, STAR.w, STAR.h);
  }
}

function hero(
  ui: Ui,
  st: ResultState,
  { mid, w: plateW, room, plateY, plateH, captainY }: NonNullable<ResultLayout['hero']>,
  pair: NonNullable<ResultLayout['pair']>,
  t: number,
): void {
  const right = st.winner === 'away';
  const slide = ui.calm ? 0 : Math.round((1 - ease(t / 0.35)) * ui.w * 0.5) * (right ? 1 : -1);
  if (!st.winner) {
    // nobody won: both captains look at each other from their own frames
    const { y, h, w, tag } = pair;
    portrait(ui, st.home.team, { x: mid - 4 - w + slide, y, w, h }, false);
    portrait(ui, st.away.team, { x: mid + 4 - slide, y, w, h }, true);
    drawTitle(ui, st.tag, { mid, y: tag, room: plateW, metal: 'gold' });
    return;
  }
  const { team } = st[st.winner];
  const x = mid - Math.floor(captainWidth(ui, team) / 2) + slide;
  drawCaptain(ui, team, x, captainY, plateY + 24, right);
  drawFog(ui, plateY - 6, 40, t);
  drawNamePlate(ui, team, { x: mid - plateW / 2, y: plateY, w: plateW, h: plateH }, 'gold');
  tagPlate(ui, st.tag, mid, plateY + plateH + 4, room - 4);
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

/** A name is never left out: first the digits get smaller, then the crest. */
const SIZES = [
  { score: 'mega', crest: 32 },
  { score: 'head', crest: 32 },
  { score: 'head', crest: 16 },
] as const;

/** Two rows: head, short name, big score. The side that is behind steps back. */
function scores(ui: Ui, st: ResultState, box: Rect, t: number): void {
  const { s } = ui;
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const nicks = [st.home, st.away].map(({ team }) => teamLook(team).nick);
  const figures = ['00', digits(st.home.score), digits(st.away.score)];
  /** What crest and score leave for a name. */
  const room = ({ score, crest }: (typeof SIZES)[number]): number =>
    box.w - 32 - crest - Math.max(...figures.map((n) => textWidth(score, n)));
  const size = SIZES.find((o) => nicks.every((n) => textWidth(ui.fine, n) <= room(o))) ?? SIZES[2];
  (['home', 'away'] as const).forEach((who, i) => {
    const { team, score } = st[who];
    const y = box.y + RAIL + i * 35;
    const ahead = st.winner === who;
    s.rect(box.x + RAIL + 1, y + 1, 3, 33, teamLook(team).ramp[2]);
    drawCrest(s, ui.art, team, size.crest, box.x + 9, y + ((34 - size.crest) >> 1));
    const { font } = fitText(nicks[i]!, room(size), ['head', ui.plain, ui.fine]);
    const nameY = y + Math.floor((35 - capHeight(font)) / 2);
    const style = font === 'head' ? 'stone' : 'bone';
    drawText(s, nicks[i]!, box.x + 15 + size.crest, nameY, { font, style });
    const scoreY = y + Math.floor((36 - capHeight(size.score)) / 2);
    drawText(s, digits(rolling(ui, score, t)), box.x + box.w - 13, scoreY, {
      font: size.score,
      align: 'right',
      style: ahead ? 'goldStone' : 'stone',
    });
    if (st.winner && !ahead) s.shade(box.x + RAIL, y, box.w - RAIL * 2, 35, 1);
  });
  s.rect(box.x + RAIL + 3, box.y + box.h / 2, box.w - RAIL * 2 - 6, 1, ink('433'));
}

/** Title and score on one plate between the crests, and `under` them the winner and the tag. */
function scoreLine(ui: Ui, st: ResultState, box: Rect, under: readonly string[], t: number): void {
  const { s } = ui;
  drawFrame(s, box.x, box.y, box.w, box.h, { fill: 'pit', metal: 'gold' });
  const mid = box.x + box.w / 2;
  const font = ui.fine;
  const cap = capHeight(font);
  const air = airOf(ui, under.length, box.h);
  const high = cap + 2 + 16 + under.length * (cap + air);
  const top = box.y + Math.floor((box.h - high) / 2);
  drawText(s, st.title, mid, top, { font, align: 'center' });
  const y = top + cap + 2;
  for (const who of ['home', 'away'] as const) {
    const left = who === 'home';
    const { team, score } = st[who];
    const crestX = left ? box.x + RAIL + 4 : box.x + box.w - RAIL - 36;
    // a long tag needs the whole width below the crests
    const crestY = under.length > 1 ? box.y + RAIL + 1 : box.y + ((box.h - 32) >> 1);
    drawCrest(s, ui.art, team, 32, crestX, crestY);
    drawText(s, digits(rolling(ui, score, t)), mid + (left ? -9 : 9), y, {
      font: 'head',
      align: left ? 'right' : 'left',
      style: st.winner === who ? 'goldStone' : 'stone',
    });
  }
  s.rect(mid - 3, y + 7, 6, 2, ink('665'));
  under.forEach((l, i) =>
    drawText(s, l, mid, y + 16 + air + i * (cap + air), { font, align: 'center', style: 'gold' }),
  );
}

function table(ui: Ui, st: ResultState, at: ResultLayout, box: Rect, t: number): void {
  const { s } = ui;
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
    else
      drawCrest(s, ui.art, st[who].team, 16, Math.max(0, Math.min(ui.w - 16, corner)), box.y - 6);
  }
  const font = at.rowH >= capHeight(ui.plain) + 2 ? ui.plain : ui.fine;
  if (at.head)
    drawText(s, 'MATCH STATS', box.x + box.w / 2, start + 10 - (capHeight(font) >> 1), {
      font,
      align: 'center',
      style: 'gold',
    });
  st.rows.forEach((r, i) => {
    const y = top + i * at.rowH;
    if (i % 2 === 0) s.rect(x0 + 4, y, x1 - x0 - 8, at.rowH, ink('212'));
    const ty = y + Math.floor((at.rowH - capHeight(font)) / 2);
    const lead =
      r.home === r.away || !r.best ? 0 : r.home > r.away === (r.best === 'high') ? -1 : 1;
    // a skull stands between the number and the word where both sides have room for it
    const widest = Math.max(...[r.home, r.away].map((n) => textWidth(font, digits(n))));
    const between = (box.w - textWidth(font, r.label)) / 2 - RAIL - 10 - widest;
    const skull = r.skull === true && between >= SKULL.w + 7;
    const value = (n: number, left: boolean): void => {
      const x = left ? x0 + 10 : x1 - 10;
      const style = lead === (left ? -1 : 1) ? 'gold' : 'bone';
      const w = drawText(s, digits(rolling(ui, n, t)), x, ty, {
        font,
        style,
        align: left ? 'left' : 'right',
      });
      const skullY = ty + ((capHeight(font) - SKULL.h) >> 1);
      if (!skull) return;
      const skullX = left ? x + w + 4 : x - w - 4 - SKULL.w;
      s.blit(SKULL, skullX, skullY);
      s.note('picture', skullX, skullY, SKULL.w, SKULL.h);
    };
    value(r.home, true);
    value(r.away, false);
    drawText(s, r.label, box.x + box.w / 2, ty, { font, align: 'center' });
  });
}
