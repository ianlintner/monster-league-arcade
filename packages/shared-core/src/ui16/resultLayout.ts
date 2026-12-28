/** Where everything of the result goes, for any window docs/ui16.md speaks of. */
import { capHeight, textWidth } from './font';
import { KNOB, RAIL, snap, snapUp } from './frame';
import { plateMin, plateWidth, tagRows } from './nameplate';
import { stripHeight } from './prompt';
import type { ResultState } from './result';
import { splitColumns } from './scenery';
import type { Rect } from './surface';
import { teamLook } from './teams';
import { across, type Ui } from './ui';

/** Width of the score and of the numbers; larger letters need more of it. */
const boxWidth = (ui: Ui): number => (ui.fine === 'small' ? 208 : 240);
const TITLE_H = 32;
/** The score on two rows, a crest and a name in each. */
const SCORE_H = 80;
/** The winner's plate, and the least of him that is worth showing above it. */
const HERO_H = 40 + 60;
/** Row with both crests on top of the numbers, where there is room. */
const HEAD_H = 20;
/** Narrowest column that holds the numbers. */
const TABLE_W = 168;

export interface ResultLayout {
  /** The winner; null in small windows. */
  hero: {
    mid: number;
    w: number;
    room: number;
    plateY: number;
    plateH: 40 | 48;
    captainY: number;
  } | null;
  /** Two captains in frames when nobody is ahead: top and height of the frames, row of the plate. */
  pair: { y: number; h: number; w: number; tag: number } | null;
  title: { mid: number; y: number; room: number } | null;
  score: Rect;
  /**
   * Low windows have the title and the score on one line on the same plate: this is what stands
   * below them there, the winner and the tag, unless he has a plate of his own.
   */
  line: string[] | null;
  /** Row of the tag that hangs below the score when there is no hero to carry it. */
  tag: number | null;
  /** Null where the game counts nothing but the score. */
  table: Rect | null;
  rowH: number;
  /** Height of the row with the crests; 0 where the numbers need the room. */
  head: number;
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

/** Title and score on the plate of a low window, with `texts` lines below them. */
const plateRows = (ui: Ui, texts: number, air: number): number =>
  capHeight(ui.fine) + 2 + 16 + texts * (capHeight(ui.fine) + air);
/** Height of that plate, with `air` rows between the lines. */
const lineHeight = (ui: Ui, texts: number, air = 3): number =>
  snapUp(RAIL * 2 + 4 + Math.max(32, plateRows(ui, texts, air)));
/** Rows between the lines on a plate `h` high. */
export const airOf = (ui: Ui, texts: number, h: number): number =>
  plateRows(ui, texts, 3) + RAIL * 2 + 4 <= h ? 3 : 2;

export function layoutResult(ui: Ui, st: ResultState): ResultLayout {
  const { winner } = st;
  const rows = st.rows.length;
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const top = ui.safe.top + KNOB + 1;
  const { mid: half, w: free } = across(ui);
  const least = rows ? snapUp(rows * (capHeight(ui.fine) + 2) + RAIL * 2 + 2) : 0;
  /** The numbers in the height that is left for them. */
  const numbers = (free: number): Pick<ResultLayout, 'head' | 'rowH'> & { h: number } => {
    if (!rows) return { head: 0, rowH: 0, h: 0 };
    const room = free - RAIL * 2 - 2;
    const head = room - 22 >= rows * 15 + HEAD_H ? HEAD_H : 0;
    const rowH = Math.max(
      capHeight(ui.fine) + 2,
      Math.min(20, Math.floor((room - head - (head ? 22 : 0)) / rows)),
    );
    return { head, rowH, h: snapUp(rows * rowH + head + RAIL * 2 + 2) };
  };
  const cols = splitColumns(ui, winner === 'away', boxWidth(ui) + 12);
  if (!ui.portrait && cols.sideW - 8 >= TABLE_W && cols.heroW >= plateMin(ui) + 8) {
    const mid = cols.side;
    const w = Math.min(boxWidth(ui), snap(cols.sideW - 8));
    const x = mid - w / 2;
    // low windows: title, score and tag share one plate, so that all the numbers fit
    const low = footer - top - TITLE_H - SCORE_H - least < 12;
    const scoreH = low ? lineHeight(ui, 0) : SCORE_H;
    const above = low ? 0 : TITLE_H;
    const { head, rowH, h } = numbers(footer - top - above - scoreH - 12);
    const gap = Math.max(4, Math.min(16, Math.floor((footer - top - above - scoreH - h) / 3)));
    const plateY = footer - 48 - 27;
    const scoreY = top + above + (low ? 1 : gap);
    const captainY = Math.max(1, plateY + 14 - 150);
    const middle = Math.floor((top + scoreY + scoreH + gap + h) / 2);
    return {
      hero: {
        mid: cols.hero,
        w: plateWidth(cols.heroW),
        room: cols.heroW,
        plateY,
        plateH: 48,
        captainY,
      },
      pair: layoutPair(plateY, captainY, cols.heroW, low ? undefined : middle),
      title: low ? null : { mid, y: top, room: cols.sideW - 12 },
      score: { x, y: scoreY, w, h: scoreH },
      line: low ? [] : null,
      tag: null,
      table: h ? { x, y: scoreY + scoreH + gap, w, h } : null,
      rowH,
      head,
    };
  }
  const w = Math.min(boxWidth(ui), snap(free - 8));
  const x = half - w / 2;
  const tagH = tagRows(ui);
  const under = tagH + 2;
  if (footer - top - TITLE_H - HERO_H - under - SCORE_H - least >= 24) {
    const { head, rowH, h } = numbers(footer - top - TITLE_H - HERO_H - under - SCORE_H - 42);
    const fixed = TITLE_H + 40 + under + SCORE_H + h;
    const seen = Math.min(136, footer - top - fixed - 24);
    const gap = Math.max(5, Math.min(36, Math.floor((footer - top - fixed - seen) / 4)));
    const plateY = top + TITLE_H + gap + seen;
    const scoreY = plateY + 40 + under + gap;
    return {
      hero: {
        mid: half,
        w: plateWidth(free),
        room: free,
        plateY,
        plateH: 40,
        captainY: plateY - seen,
      },
      pair: layoutPair(plateY, plateY - seen, free),
      title: { mid: half, y: top, room: free - 16 },
      score: { x, y: scoreY, w, h: SCORE_H },
      line: null,
      tag: null,
      table: h ? { x, y: scoreY + SCORE_H + gap, w, h } : null,
      rowH,
      head,
    };
  }
  // small windows: no captain, and in the lowest ones no plate for the title
  const tagged = SCORE_H + tagH - 6;
  const high = footer - top - TITLE_H - tagged - least >= 16;
  const nick = winner ? teamLook(st[winner].team).nick : '';
  const whole = nick ? `${nick} ${st.tag}` : st.tag;
  // between the crests, or the tag alone on a line below them
  const line = textWidth(ui.fine, whole) <= w - (RAIL + 40) * 2 ? [whole] : [nick, st.tag];
  let lineH = lineHeight(ui, line.length);
  // in the lowest windows the lines stand closer together
  if (top + 1 + lineH + 4 + least > footer) lineH = lineHeight(ui, line.length, 2);
  const above = high ? TITLE_H + tagged : lineH;
  const { head, rowH, h } = numbers(footer - top - above - 12);
  const gap = Math.max(4, Math.min(16, Math.floor((footer - top - above - h) / 3)));
  const scoreY = top + (high ? TITLE_H + gap : 1);
  const tableY = scoreY + (high ? tagged : lineH) + gap;
  return {
    hero: null,
    pair: null,
    title: high ? { mid: half, y: top, room: free - 16 } : null,
    score: { x, y: scoreY, w, h: high ? SCORE_H : lineH },
    line: high ? null : line,
    tag: high ? scoreY + SCORE_H - 6 : null,
    table: h ? { x, y: tableY, w, h } : null,
    rowH,
    head,
  };
}
