/** The pause menu: a short list and what the buttons do. The caller darkens the match behind it. */
import { badgeSize } from './badge';
import { capHeight, drawText, textWidth, type FontName } from './font';
import { ink } from './colors';
import { KNOB, RAIL, boneBar, drawFrame, snap, snapUp } from './frame';
import { badgesWidth, drawBadges, drawFooter, stripHeight, type Prompt } from './prompt';
import { drawTitle } from './scenery';
import type { Rect } from './surface';
import { across, hot, type Hot, type Ui } from './ui';

export interface PauseState {
  title?: string;
  items: readonly string[];
  picked: number;
  /** What the buttons do right now; shown beside or below the list. */
  hints: readonly Prompt[];
  /** Lines at the top that the menu leaves free; they keep the score readable. */
  clear?: number;
}

export const PAUSE_PROMPTS: readonly Prompt[] = [
  { dirs: ['up', 'down'], label: 'MOVE' },
  { button: 'A', label: 'CHOOSE' },
  { button: 'START', label: 'RESUME' },
];
/** From one hint to the next: a badge and a little air. */
const hintRow = (ui: Ui): number => badgeSize(ui) + 2;

export interface PauseLayout {
  /** Null in the smallest windows when the list needs its rows; the words say it. */
  title: { mid: number; y: number } | null;
  menu: Rect;
  /** One box for each entry, in one column or in two. */
  rows: Rect[];
  /** Large letters with a bone on both sides of the chosen entry, or plain ones without. */
  large: boolean;
  hints: Rect | null;
}

const TITLE_H = 32;
const FRAME = RAIL * 2 + 4;

/**
 * Low windows: first the air goes, then the list stands in two columns, or the title goes, and in
 * the end the rows move together.
 */
export function layoutPause(ui: Ui, st: PauseState): PauseLayout {
  const { mid, w: free } = across(ui);
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const ceiling = Math.max(ui.safe.top, st.clear ?? 0);
  let top = ceiling + 2;
  const count = Math.max(1, st.items.length);
  const finger = Math.max(22, ui.touch > 24 ? ui.touch : 0);
  const listH = (columns: number): number => snapUp(Math.ceil(count / columns) * finger + FRAME);
  const widest = (font: FontName): number =>
    Math.max(0, ...st.items.map((i) => textWidth(font, i)));
  const listW = (columns: number, large: boolean): number =>
    snapUp(columns * (large ? widest('head') + 50 : widest(ui.plain) + 12) + FRAME);
  const high = top + TITLE_H + listH(1) <= footer;
  const titleH = high || listW(2, false) <= free - 8 ? TITLE_H : 0;
  // the joints of the list stand out higher than those of the title
  if (!titleH) top = ceiling + KNOB + 1;
  const columns = high || !titleH ? 1 : 2;
  const lines = Math.ceil(count / columns);
  const menuH = Math.min(listH(columns), snap(footer - top - titleH));
  const rowH = Math.min(finger, Math.floor((menuH - FRAME) / lines));
  const large = listW(columns, true) <= free - 8;
  const menuW = listW(columns, large);

  const hints = shown(ui, st);
  const labels = Math.max(0, ...hints.map((h) => textWidth(ui.plain, h.label)));
  const hintW = hints.length ? snapUp(badgeColumn(ui, hints) + 8 + labels + 28) : 0;
  const hintH = hints.length ? snapUp(hints.length * hintRow(ui) + RAIL * 2 + 6) : 0;
  const beside = hintW > 0 && menuW + 12 + hintW <= free - 16 && top + titleH + hintH <= footer;
  const below = hintH > 0 && !beside && top + titleH + menuH + 12 + hintH <= footer;
  const h = beside ? Math.max(menuH, hintH) : menuH;
  const all = h + (below ? 12 + hintH : 0);
  const air = Math.max(0, Math.min(8, footer - top - titleH - all));
  const y = top + Math.floor((footer - top - titleH - air - all) / 2);
  const menuY = y + titleH + air;
  const x = mid - Math.floor((menuW + (beside ? 12 + hintW : 0)) / 2);
  const menu = { x, y: menuY, w: menuW, h };
  const inner = Math.floor((menuW - FRAME) / columns);
  const first = menuY + Math.floor((h - lines * rowH) / 2);
  return {
    title: titleH ? { mid, y } : null,
    menu,
    rows: st.items.map((_, i) => ({
      x: x + FRAME / 2 + Math.floor(i / lines) * inner,
      y: first + (i % lines) * rowH,
      w: inner,
      h: rowH,
    })),
    large,
    hints: beside
      ? { x: x + menuW + 12, y: menuY, w: hintW, h }
      : below
        ? { x: mid - Math.floor(hintW / 2), y: menuY + menuH + 12, w: hintW, h: hintH }
        : null,
  };
}

const badgeColumn = (ui: Ui, hints: readonly Prompt[]): number =>
  Math.max(0, ...hints.map((h) => badgesWidth(ui, h)));

/** On touch the pad is on the screen already, so only the buttons are explained. */
const shown = (ui: Ui, st: PauseState): Prompt[] =>
  st.hints.filter((h) => h.button || ui.hands.device !== 'touch');

export function drawPause(ui: Ui, st: PauseState, t: number): Hot[] {
  const { s } = ui;
  const at = layoutPause(ui, st);
  const { menu } = at;
  drawFrame(s, menu.x, menu.y, menu.w, menu.h, { fill: 'pit' });
  if (at.title) drawTitle(ui, st.title ?? 'TIME OUT', { ...at.title, metal: 'gold' });
  const font: FontName = at.large ? 'head' : ui.plain;
  const hots = st.items.flatMap((item, i) => {
    const row = at.rows[i]!;
    const on = i === st.picked;
    if (on) {
      s.rect(row.x - 1, row.y, row.w + 2, row.h, ink('213'));
      if (at.large) {
        const nudge = ui.calm ? 0 : Math.floor(t * 3) % 2;
        const bone = boneBar(18, 9);
        const by = row.y + Math.floor((row.h - 9) / 2);
        for (const bx of [row.x + 3 + nudge, row.x + row.w - 21 - nudge]) {
          s.blit(bone, bx, by);
          s.note('picture', bx, by, bone.w, bone.h);
        }
      }
    }
    const style = at.large ? (on ? 'goldStone' : 'stone') : on ? 'gold' : 'bone';
    const y = row.y + Math.floor((row.h - capHeight(font)) / 2);
    drawText(s, item, row.x + Math.floor(row.w / 2), y, { font, align: 'center', style });
    return hot(ui, `item:${i}`, row);
  });
  if (at.hints) hintList(ui, shown(ui, st), at.hints);
  return [...hots, ...drawFooter(ui, PAUSE_PROMPTS)];
}

function hintList(ui: Ui, hints: readonly Prompt[], box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const font = ui.plain;
  const top = box.y + Math.floor((box.h - hints.length * hintRow(ui)) / 2);
  const col = badgeColumn(ui, hints);
  const wide = col + 8 + Math.max(...hints.map((h) => textWidth(font, h.label)));
  const x = box.x + Math.floor((box.w - wide) / 2);
  hints.forEach((h, i) => {
    const y = top + i * hintRow(ui) + 1;
    drawBadges(ui, h, x + Math.floor((col - badgesWidth(ui, h)) / 2), y);
    drawText(ui.s, h.label, x + col + 8, y + ((badgeSize(ui) - 1 - capHeight(font)) >> 1), {
      font,
    });
  });
}
