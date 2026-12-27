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
  button: ArcadeButton;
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

/** Bottom strip with button prompts on a raised plate in the middle, split by small bones. */
export function drawFooter(ui: Ui, prompts: readonly Prompt[]): Hot[] {
  const h = stripHeight(ui);
  const looks = prompts.map((p) => badgeFor(p.button, ui.hands));
  const sizes = prompts.map((p, i) => badgeWidth(looks[i]!) + 5 + textWidth('text', p.label));
  const total = sizes.reduce((a, b) => a + b, 0);
  const room = snap(ui.w - ui.safe.left - ui.safe.right - (KNOB + 3) * 2);
  const gap = Math.max(4, Math.min(30, Math.floor((room - total - RAIL * 2 - 12) / Math.max(1, prompts.length))));
  const need = snapUp(total + gap * (prompts.length - 1) + RAIL * 2 + 22);
  const mid = Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const y = ui.h - ui.safe.bottom - h - KNOB - 1;
  // a thinner beam runs out to both sides when there is room for one
  if (room - need > 80) {
    const wide = Math.min(room, 640);
    drawFrame(ui.s, mid - Math.floor(wide / 2), y + (h - 16) / 2, wide, 16, { fill: 'pit' });
  }
  const w = Math.min(room, need);
  drawFrame(ui.s, mid - Math.floor(w / 2), y, w, h, { fill: 'pit' });
  let x = mid - Math.floor((total + gap * (prompts.length - 1)) / 2);
  const line = y + Math.floor(h / 2);
  const hots: Hot[] = [];
  prompts.forEach((p, i) => {
    const bw = drawBadge(ui.s, looks[i]!, x, line - 9);
    drawText(ui.s, p.label, x + bw + 5, line - 5);
    hots.push(hot(ui, p.button, { x: x - 2, y, w: sizes[i]! + 4, h }));
    x += sizes[i]!;
    if (i < prompts.length - 1 && gap >= 16) ui.s.blit(boneUpright(h + 2), x + Math.floor(gap / 2) - 4, y - 1);
    x += gap;
  });
  return hots;
}
