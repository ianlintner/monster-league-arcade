/** Prompts in the player's own terms: "J KICK OFF", a lit direction cross, or nothing on touch. */
import type { ArcadeButton } from '../input/InputManager';
import { badgeSize, badgeWidth, drawBadge } from './badge';
import { badgeFor, directionKey, type Hands } from './device';
import { capHeight, drawText, textWidth, type FontName } from './font';
import { KNOB, RAIL, boneUpright, drawFrame, snap, snapUp } from './frame';
import { padIcon, type Direction } from './icons';
import type { Rect } from './surface';
import { across, hot, type Hot, type Ui } from './ui';

export function directionWidth(ui: Ui): number {
  return ui.hands.device === 'touch' ? 0 : ui.hands.device === 'pad' ? 13 : badgeSize(ui);
}

/** Show which way to push. Returns the width used. */
export function drawDirection(ui: Ui, dir: Direction, x: number, y: number): number {
  if (ui.hands.device === 'touch') return 0;
  if (ui.hands.device === 'pad') {
    const [cross, top] = [padIcon(dir), y + ((badgeSize(ui) - 14) >> 1)];
    ui.s.blit(cross, x, top);
    ui.s.note('picture', x, top, cross.w, cross.h);
    return cross.w;
  }
  return drawBadge(ui, directionKey(dir, ui.hands), x, y);
}

export interface Prompt {
  /** The button, or the directions that do it. Directions are left out on touch: you tap there. */
  button?: ArcadeButton;
  dirs?: readonly Direction[];
  label: string;
  /** Whose button it is, when it is not that of the player whose screen this is. */
  hands?: Hands;
}

/** Height of the strip at the bottom: taller where a finger needs it. A target may be 1 row larger. */
export const stripHeight = (ui: Ui): number => (ui.touch > 25 ? 32 : 24);

/** Place of the iron strip along the bottom edge. */
export function stripBox(ui: Ui): Rect {
  const h = stripHeight(ui);
  const { mid, w: free } = across(ui);
  const w = snap(Math.min(free - (KNOB + 3) * 2, 640));
  return { x: mid - w / 2, y: ui.h - ui.safe.bottom - h - KNOB - 1, w, h };
}

/** The strip, `dy` rows below its place. Returns its box. */
export function drawStrip(ui: Ui, dy = 0): Rect {
  const at = stripBox(ui);
  const box = { ...at, y: at.y + dy };
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  return box;
}

/** One cross stands for all directions on a pad; keyboards show a cap for each. */
const dirsOf = (ui: Ui, p: Prompt): readonly Direction[] =>
  ui.hands.device === 'pad' ? (p.dirs ?? []).slice(-1) : (p.dirs ?? []);

/** Width of the badges in front of a prompt. */
export function badgesWidth(ui: Ui, p: Prompt): number {
  if (p.button) return badgeWidth(ui, badgeFor(p.button, p.hands ?? ui.hands));
  return Math.max(0, dirsOf(ui, p).length * (directionWidth(ui) + 2) - 2);
}

export function drawBadges(ui: Ui, p: Prompt, x: number, y: number): void {
  if (p.button) drawBadge(ui, badgeFor(p.button, p.hands ?? ui.hands), x, y);
  else dirsOf(ui, p).forEach((d, i) => drawDirection(ui, d, x + i * (directionWidth(ui) + 2), y));
}

interface Laid {
  p: Prompt;
  w: number;
  badge: number;
}
interface Row {
  list: Laid[];
  font: FontName;
  total: number;
}
const TIGHT = 6;

/** Prompts side by side in `room`: in smaller letters when they must, then without the directions. */
function layPrompts(ui: Ui, prompts: readonly Prompt[], room: number): Row {
  const lay = (some: readonly Prompt[], font: FontName): Row => {
    const list = some.map((p) => {
      const badge = badgesWidth(ui, p);
      return { p, badge, w: badge + 5 + textWidth(font, p.label) };
    });
    return { list, font, total: list.reduce((n, l) => n + l.w, 0) };
  };
  const all = prompts.filter((p) => p.button || ui.hands.device !== 'touch');
  const few = all.filter((p) => p.button);
  const rows = [lay(all, ui.plain), lay(all, ui.fine), lay(few, ui.plain), lay(few, ui.fine)];
  return rows.find((r) => r.total + TIGHT * (r.list.length - 1) + RAIL * 2 + 8 <= room) ?? rows[3]!;
}

/**
 * Bottom strip with button prompts on a raised plate in the middle, split by small bones. Nothing at
 * all when there is no button to name.
 */
export function drawFooter(ui: Ui, prompts: readonly Prompt[]): Hot[] {
  const h = stripHeight(ui);
  const { mid, w: free } = across(ui);
  const room = snap(free - (KNOB + 1) * 2);
  const { list, font, total } = layPrompts(ui, prompts, room);
  if (!list.length) return [];
  const spare = Math.floor((room - total - RAIL * 2 - 12) / Math.max(1, list.length));
  const gap = Math.max(TIGHT, Math.min(30, spare));
  const need = snapUp(total + gap * (list.length - 1) + RAIL * 2 + 22);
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
    drawBadges(ui, p, x, line - (badgeSize(ui) >> 1));
    drawText(ui.s, p.label, x + badge + 5, line - (capHeight(font) >> 1), { font });
    if (p.button) hots.push(...hot(ui, p.button, { x: x - 2, y, w: size + 4, h }));
    x += size;
    if (i < list.length - 1 && gap >= 16) {
      const [bone, bx] = [boneUpright(h + 2), x + Math.floor(gap / 2) - 4];
      ui.s.blit(bone, bx, y - 1);
      ui.s.note('picture', bx, y - 1, bone.w, bone.h);
    }
    x += gap;
  });
  return hots;
}
