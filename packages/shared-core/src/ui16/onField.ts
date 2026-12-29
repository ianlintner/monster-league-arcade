/**
 * The little that may lie over a running play: what the buttons do, a line of news, and the meter of
 * a kick. No frame around the prompts, so the field stays in view.
 */
import { badgeSize } from './badge';
import { BAR_H } from './scorebar';
import { BLACK, BONE, ink } from './colors';
import { capHeight, drawText, fitText, textWidth, type FontName, type StyleName } from './font';
import { RAIL, drawFrame, drawPlaque, snapUp } from './frame';
import { badgesWidth, drawBadges, type Prompt } from './prompt';
import type { Rect } from './surface';
import { across, type Ui } from './ui';

const GAP = 16;
/** Rows from the lower edge to the prompts. */
const LOW = 5;

/** Rows that prompts take at the lower edge. */
export const hintsHeight = (ui: Ui): number => badgeSize(ui) + LOW + 3;

/** Prompts side by side, and how wide they are together. */
interface Line {
  readonly prompts: readonly Prompt[];
  readonly total: number;
}

/** From one prompt to the next. Buttons that share a word stand close together. */
const step = (ui: Ui, font: FontName, p: Prompt): number =>
  badgesWidth(ui, p) + (p.label ? 4 + textWidth(font, p.label) + GAP : 2);

function lineOf(ui: Ui, font: FontName, prompts: readonly Prompt[]): Line {
  return { prompts, total: prompts.reduce((sum, p) => sum + step(ui, font, p), -GAP) };
}

/** One line where there is room for it. Else those of the second player get one of their own. */
function linesOf(ui: Ui, prompts: readonly Prompt[]): { font: FontName; lines: readonly Line[] } {
  const { w: free } = across(ui);
  for (const font of [ui.plain, ui.fine]) {
    const whole = lineOf(ui, font, prompts);
    if (whole.total <= free - 12) return { font, lines: [whole] };
  }
  const half = Math.ceil(prompts.length / 2);
  const other = prompts.findIndex((p) => p.hands !== undefined);
  const cut = other > 0 ? other : half;
  const parts = [prompts.slice(0, cut), prompts.slice(cut)];
  return { font: ui.fine, lines: parts.map((part) => lineOf(ui, ui.fine, part)) };
}

/**
 * Prompts side by side in the middle, on a strip of darker field that fades at both ends. `above` is
 * what lies below them, like the pad of an upright phone.
 */
export function drawHints(ui: Ui, prompts: readonly Prompt[], above = 0): void {
  if (!prompts.length) return;
  const { font, lines } = linesOf(ui, prompts);
  const { mid } = across(ui);
  const size = badgeSize(ui);
  let y = ui.h - ui.safe.bottom - above - LOW - lines.length * (size + 3) + 3;
  for (const { prompts: some, total } of lines) {
    let x = mid - (total >> 1);
    for (const out of [22, 14, 6]) ui.s.shade(x - out, y - 2, total + out * 2, size + 4, 1);
    for (const p of some) {
      drawBadges(ui, p, x, y);
      const at = x + badgesWidth(ui, p) + 4;
      if (p.label) drawText(ui.s, p.label, at, y + ((size - capHeight(font)) >> 1), { font });
      x += step(ui, font, p);
    }
    y += size + 3;
  }
}

/** A line of news on a small plate below the score, `t` seconds after it came up. */
export function drawNotice(ui: Ui, text: string, t: number, style: StyleName = 'gold'): Rect {
  const { mid, w: free } = across(ui);
  const room = free - 48;
  const one = fitText(text, room, [ui.plain, ui.fine], 1);
  // a narrow picture needs two
  const fit = one.width <= room ? one : fitText(text, room, [ui.fine], 2);
  const pitch = capHeight(fit.font) + 4;
  const h = fit.lines.length * pitch + 6;
  const w = fit.width + 26;
  const drop = ui.calm ? 0 : Math.round(h * Math.max(0, 1 - t / 0.12));
  const y = ui.safe.top + BAR_H + 5 - drop;
  drawPlaque(ui.s, mid - (w >> 1), y, w, h);
  fit.lines.forEach((line, i) => {
    drawText(ui.s, line, mid, y + 5 + i * pitch, { font: fit.font, align: 'center', style });
  });
  return { x: mid - (w >> 1), y, w, h };
}

export interface KickMeter {
  /** Where the pointer is and where the kick is good, 0 to 1. */
  at: number;
  from: number;
  to: number;
  /** The kick is away: the pointer stays, and shines when it was good. */
  locked: boolean;
}

const GREEN = [ink('141'), ink('252'), ink('030')] as const;
const RED = [ink('410'), ink('630'), ink('200')] as const;
const POINTER_W = 5;

/** The meter lies above the prompts. `above` is what lies below those. */
export function drawKickMeter(ui: Ui, meter: KickMeter, above = 0): Rect {
  const { mid, w: free } = across(ui);
  const w = snapUp(Math.min(free - 40, 200));
  const h = 24;
  const x = mid - w / 2;
  const y = ui.h - ui.safe.bottom - above - hintsHeight(ui) - h - 8;
  drawFrame(ui.s, x, y, w, h, { fill: 'pit' });
  const [left, wide] = [x + RAIL + 1, w - RAIL * 2 - 2];
  const [top, tall] = [y + RAIL + 1, h - RAIL * 2 - 2];
  const spot = (share: number): number => left + Math.round(share * (wide - 1));
  const band = ([face, light, dark]: readonly [number, number, number], a: number, b: number) => {
    ui.s.rect(a, top, b - a, tall, face);
    ui.s.rect(a, top, b - a, 2, light);
    ui.s.rect(a, top + tall - 2, b - a, 2, dark);
  };
  band(RED, left, left + wide);
  band(GREEN, spot(meter.from), spot(meter.to) + 1);
  const good = meter.locked && meter.at >= meter.from && meter.at <= meter.to;
  const p = Math.max(left, Math.min(left + wide - POINTER_W, spot(meter.at) - (POINTER_W >> 1)));
  ui.s.rect(p - 1, y + 1, POINTER_W + 2, h - 2, BLACK);
  ui.s.rect(p, y + 2, POINTER_W, h - 4, good ? ink('770') : BONE[1]!);
  ui.s.rect(p + POINTER_W - 1, y + 2, 1, h - 4, BONE[4]!);
  return { x, y, w, h };
}
