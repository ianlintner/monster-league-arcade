/** The pause menu: a short list and what the buttons do. The caller darkens the match behind it. */
import { capHeight, drawText, textWidth } from './font';
import { ink } from './colors';
import { RAIL, boneBar, drawFrame, snapUp } from './frame';
import { badgesWidth, drawBadges, drawFooter, stripHeight, type Prompt } from './prompt';
import { drawTitle } from './scenery';
import type { Rect } from './surface';
import { hot, type Hot, type Ui } from './ui';

export interface PauseState {
  title?: string;
  items: readonly string[];
  picked: number;
  /** What the buttons do right now; shown beside or below the list. */
  hints: readonly Prompt[];
}

const PROMPTS: readonly Prompt[] = [
  { dirs: ['up', 'down'], label: 'MOVE' },
  { button: 'A', label: 'CHOOSE' },
  { button: 'START', label: 'RESUME' },
];
const HINT_ROW = 21;

export interface PauseLayout {
  title: { mid: number; y: number };
  menu: Rect;
  rowH: number;
  hints: Rect | null;
}

export function layoutPause(ui: Ui, st: PauseState): PauseLayout {
  const hints = shown(ui, st);
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const rowH = Math.max(22, ui.touch > 24 ? ui.touch : 0);
  const menuW = snapUp(Math.max(...st.items.map((i) => textWidth('head', i))) + 64);
  const menuH = snapUp(st.items.length * rowH + RAIL * 2 + 4);
  const labels = Math.max(0, ...hints.map((h) => textWidth('text', h.label)));
  const hintW = hints.length ? snapUp(badgeColumn(ui, hints) + 8 + labels + 28) : 0;
  const hintH = hints.length ? snapUp(hints.length * HINT_ROW + RAIL * 2 + 6) : 0;
  const beside = menuW + 12 + hintW <= ui.w - 16;
  const h = beside ? Math.max(menuH, hintH) : menuH + (hintH ? hintH + 12 : 0);
  const y = Math.max(8, Math.floor((footer - h - 40) / 2));
  const top = y + 40;
  if (beside && hintW) {
    const x = mid - Math.floor((menuW + 12 + hintW) / 2);
    return {
      title: { mid, y },
      menu: { x, y: top, w: menuW, h },
      rowH,
      hints: { x: x + menuW + 12, y: top, w: hintW, h },
    };
  }
  const menu = { x: mid - Math.floor(menuW / 2), y: top, w: menuW, h: menuH };
  const fits = hintH > 0 && top + menuH + 12 + hintH <= footer;
  return {
    title: { mid, y },
    menu,
    rowH,
    hints: fits
      ? { x: mid - Math.floor(hintW / 2), y: top + menuH + 12, w: hintW, h: hintH }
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
  drawTitle(ui, st.title ?? 'TIME OUT', { mid: at.title.mid, y: at.title.y, metal: 'gold' });
  const top = menu.y + Math.floor((menu.h - st.items.length * at.rowH) / 2);
  const hots = st.items.flatMap((item, i) => {
    const y = top + i * at.rowH;
    const on = i === st.picked;
    const mid = menu.x + Math.floor(menu.w / 2);
    if (on) {
      s.rect(menu.x + RAIL + 1, y, menu.w - RAIL * 2 - 2, at.rowH, ink('213'));
      const nudge = ui.calm ? 0 : Math.floor(t * 3) % 2;
      const bone = boneBar(18, 9);
      const by = y + Math.floor((at.rowH - 9) / 2);
      s.blit(bone, menu.x + RAIL + 5 + nudge, by);
      s.blit(bone, menu.x + menu.w - RAIL - 23 - nudge, by);
    }
    drawText(s, item, mid, y + Math.floor((at.rowH - capHeight('head')) / 2), {
      font: 'head',
      align: 'center',
      style: on ? 'goldStone' : 'stone',
    });
    return hot(ui, `item:${i}`, { x: menu.x, y, w: menu.w, h: at.rowH });
  });
  if (at.hints) hintList(ui, shown(ui, st), at.hints);
  return [...hots, ...drawFooter(ui, PROMPTS)];
}

function hintList(ui: Ui, hints: readonly Prompt[], box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const top = box.y + Math.floor((box.h - hints.length * HINT_ROW) / 2);
  const col = badgeColumn(ui, hints);
  const wide = col + 8 + Math.max(...hints.map((h) => textWidth('text', h.label)));
  const x = box.x + Math.floor((box.w - wide) / 2);
  hints.forEach((h, i) => {
    const y = top + i * HINT_ROW + 2;
    drawBadges(ui, h, x + Math.floor((col - badgesWidth(ui, h)) / 2), y);
    drawText(ui.s, h.label, x + col + 8, y + 4);
  });
}
