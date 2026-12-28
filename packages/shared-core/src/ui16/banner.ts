/**
 * News banners: touchdown, goal, first down, fumble, casualty, penalty. A dark ribbon in the team's
 * colours runs in from one side and an iron plate with the word from the other; they hold and leave.
 * They are part of the picture, so nothing on the page ever moves.
 */
import type { FactionId } from '../factions/index';
import {
  capHeight,
  drawText,
  fitText,
  textWidth,
  type FontName,
  type StyleName,
  type TextStyle,
} from './font';
import { ink } from './colors';
import { KNOB, RAIL, boneBar, drawFrame, drawPlaque, snapUp, type Metal } from './frame';
import { SKULL, SKULL_EMPTY } from './icons';
import { BAR_H } from './scorebar';
import type { Rect } from './surface';
import { teamLook } from './teams';
import { TRICK_PIC } from './trickCard';
import type { Ui } from './ui';

export type BannerKind =
  'kickoff' | 'touchdown' | 'goal' | 'firstDown' | 'fumble' | 'casualty' | 'penalty' | 'trick';

export interface Banner {
  kind: BannerKind;
  /** The team the news is about; gives the ribbon its colours. */
  team: FactionId;
  /** Headline instead of the usual word (FIELD GOAL!, INTERCEPTED!). */
  words?: string;
  /** Small line below: who, how far, the new score. */
  line?: string;
  /** Casualties so far and the number that ends the match, shown as skulls. */
  skulls?: { lost: number; limit: number };
  /** News about a dirty trick: the number of its picture, see `trickIcon`. */
  trick?: number;
  /** Seconds it stands still instead of the usual time, for a match that is in a hurry. */
  hold?: number;
}

interface Spec {
  words: string;
  /** Column in the emblem sheet. */
  sign: number;
  metal: Metal;
  style: StyleName;
  /** Seconds the banner stands still. */
  hold: number;
  big: boolean;
}

const SPECS: Record<BannerKind, Spec> = {
  kickoff: { words: 'KICK OFF!', sign: 0, metal: 'iron', style: 'stone', hold: 1.2, big: true },
  touchdown: {
    words: 'TOUCHDOWN!',
    sign: 0,
    metal: 'gold',
    style: 'goldStone',
    hold: 1.8,
    big: true,
  },
  goal: { words: 'GOAL!', sign: 1, metal: 'gold', style: 'goldStone', hold: 1.8, big: true },
  fumble: { words: 'FUMBLE!', sign: 2, metal: 'iron', style: 'stone', hold: 1.4, big: true },
  casualty: {
    words: 'CASUALTY!',
    sign: 3,
    metal: 'iron',
    style: 'bloodStone',
    hold: 1.7,
    big: true,
  },
  penalty: { words: 'PENALTY!', sign: 4, metal: 'iron', style: 'goldStone', hold: 1.5, big: true },
  firstDown: {
    words: 'FIRST DOWN!',
    sign: 5,
    metal: 'iron',
    style: 'stone',
    hold: 0.9,
    big: false,
  },
  // shows the picture of the trick itself
  trick: {
    words: 'DIRTY TRICK!',
    sign: 0,
    metal: 'iron',
    style: 'goldStone',
    hold: 1.4,
    big: false,
  },
};

const ENTER = 0.26;
const LEAVE = 0.2;
/** Size of an emblem. */
export const SIGN = 56;
const GLINT: TextStyle = { face: [ink('777')] };

/** How long a banner is on screen, in seconds. */
export const bannerTime = (kind: BannerKind, hold = SPECS[kind].hold): number =>
  ENTER + hold + LEAVE;

/** The moment it starts to leave. */
export const bannerLeaves = (b: Banner): number => bannerTime(b.kind, b.hold) - LEAVE;

export const bannerWord = (b: Banner): string => b.words ?? SPECS[b.kind].words;

/** Sideways shift of the plate: in fast with a small knock at the end, out faster. */
export function bannerSlide(
  kind: BannerKind,
  t: number,
  width: number,
  hold = SPECS[kind].hold,
): number {
  const out = t - ENTER - hold;
  if (out > 0) return -Math.round(width * Math.min(1, out / LEAVE) ** 2);
  if (t >= ENTER + 0.08) return 0;
  if (t >= ENTER) return t < ENTER + 0.04 ? -3 : 1;
  return Math.round(width * (1 - t / ENTER) ** 2);
}

function ribbon(ui: Ui, team: FactionId, y: number, h: number, dx: number): void {
  const { s } = ui;
  const { ramp } = teamLook(team);
  const x = dx;
  s.shade(x, y, ui.w, h, 3);
  for (const [row, c] of [
    [0, ramp[1]],
    [1, ramp[3]],
    [2, ramp[2]],
    [h - 3, ramp[2]],
    [h - 2, ramp[1]],
    [h - 1, ramp[0]],
  ] as const)
    s.rect(x, y + row, ui.w, 1, c);
  // slanted team stripes at both ends
  for (let row = 3; row < h - 3; row++) {
    const lean = Math.floor((h - row) / 2);
    for (let n = 0; n < 3; n++) {
      const w = 12 - n * 3;
      const c = row < h / 3 ? ramp[2] : row < (h * 2) / 3 ? ramp[1] : ramp[0];
      s.rect(x + n * 17 + lean - 12, y + row, w, 1, c);
      s.rect(x + ui.w - n * 17 + lean - 12 - w, y + row, w, 1, c);
    }
  }
}

/** Two passes of light over the letters: a slanted white band that moves to the right. */
function glint(
  ui: Ui,
  word: string,
  font: FontName,
  x: number,
  y: number,
  w: number,
  t: number,
): void {
  const at = Math.round(((t - ENTER - 0.12) / 0.45) * (w + 40)) - 20;
  if (at < -20 || at > w + 20) return;
  const rows = capHeight(font);
  for (let row = 0; row < rows; row++)
    ui.s.clip({ x: x + at + Math.floor((rows - row) / 2) - 8, y: y + row, w: 7, h: 1 }, () => {
      drawText(ui.s, word, x, y, { font, style: GLINT });
    });
}

interface Plan {
  plate: Rect;
  sign: { x: number; y: number };
  font: FontName;
  text: { x: number; y: number; w: number };
}

/** Sizes for a window. The emblem sits beside the word, or above it on narrow screens. */
export function layoutBanner(ui: Ui, b: Banner): Plan {
  const spec = SPECS[b.kind];
  const word = bannerWord(b);
  const room = ui.w - ui.safe.left - ui.safe.right - (KNOB + 8) * 2;
  const beside = SIGN + 2;
  const fonts: FontName[] = spec.big ? ['mega', 'head', ui.plain] : ['head', ui.plain];
  let font = fonts[fonts.length - 1]!;
  let stacked = false;
  for (const f of fonts) {
    const need = textWidth(f, word) + RAIL * 2 + 14;
    if (need + beside <= room || (f === 'mega' && need <= room)) {
      font = f;
      stacked = need + beside > room;
      break;
    }
  }
  const textW = textWidth(font, word);
  const h = snapUp(capHeight(font) + RAIL * 2 + 6);
  const w = Math.max(snapUp(textW + RAIL * 2 + 14 + (stacked ? 0 : beside)), 160);
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const top =
    ui.safe.top + BAR_H + (ui.portrait ? 60 : 28) + (stacked ? SIGN - 14 : 0) + (spec.big ? 0 : 6);
  const plate = { x, y: top, w, h };
  const textX = stacked
    ? x + Math.floor((w - textW) / 2)
    : x + beside + Math.floor((w - beside - textW) / 2);
  const textY = top + Math.floor((h - capHeight(font)) / 2);
  const sign = stacked
    ? { x: x + Math.floor((w - SIGN) / 2), y: textY - SIGN - 1 }
    : // it stands on the lower rail, so that it never hides the line below
      { x: x - 2, y: top + h + 3 - SIGN };
  return {
    plate,
    sign,
    font,
    text: { x: textX, y: textY, w: textW },
  };
}

/** Draw the banner `t` seconds after it started. Returns false when it is over. */
export function drawBanner(ui: Ui, b: Banner, t: number): boolean {
  if (t < 0 || t >= bannerTime(b.kind, b.hold)) return false;
  const spec = SPECS[b.kind];
  const plan = layoutBanner(ui, b);
  const dx = ui.calm ? 0 : bannerSlide(b.kind, t, ui.w, b.hold);
  const { plate, text } = plan;
  const word = bannerWord(b);
  ribbon(ui, b.team, plate.y + 6, plate.h - 12, -dx);
  underline(ui, b, plate, dx, t, spec);
  const bone = boneBar(plate.w + 26, 19);
  ui.s.blit(bone, plate.x - 13 + dx, plate.y + Math.floor(plate.h / 2) - 10);
  drawFrame(ui.s, plate.x + dx, plate.y, plate.w, plate.h, { fill: 'pit', metal: spec.metal });
  drawText(ui.s, word, text.x + dx, text.y, { font: plan.font, style: spec.style });
  if (!ui.calm) glint(ui, word, plan.font, text.x + dx, text.y, text.w, t);
  if (b.kind === 'trick') {
    const part = { x: (b.trick ?? 0) * TRICK_PIC, y: 0, w: TRICK_PIC, h: TRICK_PIC };
    const margin = (SIGN - TRICK_PIC) / 2;
    emblem(ui, 'tricks', part, plan.sign.x + dx + margin, plan.sign.y + margin, t);
  } else {
    const part = { x: spec.sign * SIGN, y: 0, w: SIGN, h: SIGN };
    emblem(ui, 'signs', part, plan.sign.x + dx, plan.sign.y, t);
  }
  return true;
}

/** The emblem drops onto the plate and flashes once. */
function emblem(ui: Ui, name: string, part: Rect, x: number, y: number, t: number): void {
  const sheet = ui.art.get(name);
  if (!sheet) return;
  const fall = ui.calm ? 0 : Math.max(0, Math.round((ENTER + 0.06 - t) * 160));
  const flash = !ui.calm && t > ENTER + 0.05 && t < ENTER + 0.1;
  ui.s.blit(sheet, x, y - fall, flash ? { part, flat: ink('777') } : { part });
  // the painting has a clear margin of a few pixels
  ui.s.note('picture', x + 3, y - fall + 3, part.w - 6, part.h - 6);
}

/** The small plate that hangs below: one line of text and, for casualties, the skull count. */
function underline(ui: Ui, b: Banner, plate: Rect, dx: number, t: number, spec: Spec): void {
  if (!b.line && !b.skulls) return;
  const { s } = ui;
  const skulls = b.skulls ? b.skulls.limit * (SKULL.w + 2) - 2 : 0;
  const gap = b.line && skulls ? 8 : 0;
  const room = ui.w - ui.safe.left - ui.safe.right - 40 - skulls - gap;
  const one = fitText(b.line ?? '', room, [ui.plain, ui.fine], 1);
  // a long name and a score go on two lines where the window is narrow
  const fit = one.width <= room ? one : fitText(b.line!, room, [ui.fine], 2);
  const step = capHeight(fit.font) + 3;
  const high = fit.lines.length * step - 3;
  const w = Math.ceil((fit.width + gap + skulls + 24) / 2) * 2;
  const h = high + 13;
  const drop = ui.calm ? h : Math.min(h, Math.max(0, Math.round((t - ENTER) * 160)));
  if (drop <= 0) return;
  const x = plate.x + Math.floor((plate.w - w) / 2) + dx;
  const y = plate.y + plate.h - h - 3 + drop;
  drawPlaque(s, x, y, w, h, spec.metal);
  const ty = y + 7;
  if (b.line)
    fit.lines.forEach((l, n) =>
      drawText(s, l, x + 12 + Math.floor(fit.width / 2), ty + n * step, {
        font: fit.font,
        align: 'center',
      }),
    );
  for (let n = 0; n < (b.skulls?.limit ?? 0); n++) {
    const at = x + 12 + fit.width + gap + n * (SKULL.w + 2);
    // the newest skull blinks in
    const fresh =
      n === b.skulls!.lost - 1 && !ui.calm && t < ENTER + 0.7 && Math.floor(t * 12) % 2 === 0;
    s.blit(
      n < b.skulls!.lost && !fresh ? SKULL : SKULL_EMPTY,
      at,
      ty + Math.floor((high - SKULL.h) / 2),
    );
    s.note('picture', at, ty + Math.floor((high - SKULL.h) / 2), SKULL.w, SKULL.h);
  }
}
