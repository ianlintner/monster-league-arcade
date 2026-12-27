/** Prompts in the player's own terms: "J KICK OFF", a lit direction cross, or nothing on touch. */
import type { ArcadeButton } from '../input/InputManager';
import { BADGE, badgeWidth, drawBadge } from './badge';
import { badgeFor, directionKey } from './device';
import { drawText, textWidth } from './font';
import { KNOB, RAIL, boneUpright, drawFrame, snap, snapUp } from './frame';
import { padIcon, type Direction } from './icons';
import type { Rect } from './surface';
import { hot, type Hot, type Ui } from './ui';

export function directionWidth(ui: Ui): number {
  return ui.hands.device === 'touch' ? 0 : ui.hands.device === 'pad' ? 13 : BADGE;
}

/** Show which way to push. Returns the width used. */
export function drawDirection(ui: Ui, dir: Direction, x: number, y: number): number {
  if (ui.hands.device === 'touch') return 0;
  if (ui.hands.device === 'pad') {
    ui.s.blit(padIcon(dir), x, y + 2);
    return 13;
  }
  return drawBadge(ui.s, directionKey(dir, ui.hands.player), x, y);
}

export interface Prompt {
  /** The button, or the directions that do it. Directions are left out on touch: you tap there. */
  button?: ArcadeButton;
  dirs?: readonly Direction[];
  label: string;
}

/** Height of the strip at the bottom: taller where fingers use it. */
export const stripHeight = (ui: Ui): number => (ui.touch > 24 ? 32 : 24);

/** The iron strip along the bottom edge. Returns its box. */
export function drawStrip(ui: Ui, maxW = 640, dy = 0): Rect {
  const h = stripHeight(ui);
  const room = ui.w - ui.safe.left - ui.safe.right - (KNOB + 3) * 2;
  const w = snap(Math.min(room, maxW));
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const y = ui.h - ui.safe.bottom - h - KNOB - 1 + dy;
  drawFrame(ui.s, x, y, w, h, { fill: 'pit' });
  return { x, y, w, h };
}

interface Laid {
  p: Prompt;
  w: number;
  badge: number;
}

/** One cross stands for all directions on a pad; keyboards show a cap for each. */
const dirsOf = (ui: Ui, p: Prompt): readonly Direction[] =>
  ui.hands.device === 'pad' ? (p.dirs ?? []).slice(-1) : (p.dirs ?? []);

/** Width of the badges in front of a prompt. */
export function badgesWidth(ui: Ui, p: Prompt): number {
  if (p.button) return badgeWidth(badgeFor(p.button, ui.hands));
  return Math.max(0, dirsOf(ui, p).length * (directionWidth(ui) + 2) - 2);
}

export function drawBadges(ui: Ui, p: Prompt, x: number, y: number): void {
  if (p.button) drawBadge(ui.s, badgeFor(p.button, ui.hands), x, y);
  else dirsOf(ui, p).forEach((d, i) => drawDirection(ui, d, x + i * (directionWidth(ui) + 2), y));
}

/** Bottom strip with button prompts on a raised plate in the middle, split by small bones. */
export function drawFooter(ui: Ui, prompts: readonly Prompt[]): Hot[] {
  const h = stripHeight(ui);
  const list: Laid[] = prompts
    .filter((p) => p.button || ui.hands.device !== 'touch')
    .map((p) => {
      const badge = badgesWidth(ui, p);
      return { p, badge, w: badge + 5 + textWidth('text', p.label) };
    });
  const total = list.reduce((a, b) => a + b.w, 0);
  const room = snap(ui.w - ui.safe.left - ui.safe.right - (KNOB + 3) * 2);
  const gap = Math.max(
    4,
    Math.min(30, Math.floor((room - total - RAIL * 2 - 12) / Math.max(1, list.length))),
  );
  const need = snapUp(total + gap * (list.length - 1) + RAIL * 2 + 22);
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const y = ui.h - ui.safe.bottom - h - KNOB - 1;
  // a thinner beam runs out to both sides when there is room for one
  if (room - need > 80) {
    const wide = Math.min(room, 640);
    drawFrame(ui.s, mid - Math.floor(wide / 2), y + (h - 16) / 2, wide, 16, { fill: 'pit' });
  }
  const w = Math.min(room, need);
  drawFrame(ui.s, mid - Math.floor(w / 2), y, w, h, { fill: 'pit' });
  let x = mid - Math.floor((total + gap * (list.length - 1)) / 2);
  const line = y + Math.floor(h / 2);
  const hots: Hot[] = [];
  list.forEach(({ p, w: size, badge }, i) => {
    drawBadges(ui, p, x, line - 9);
    drawText(ui.s, p.label, x + badge + 5, line - 5);
    if (p.button) hots.push(...hot(ui, p.button, { x: x - 2, y, w: size + 4, h }));
    x += size;
    if (i < list.length - 1 && gap >= 16)
      ui.s.blit(boneUpright(h + 2), x + Math.floor(gap / 2) - 4, y - 1);
    x += gap;
  });
  return hots;
}
