/**
 * The play call: three cards on A, B and C with chalk diagrams, and one slim strip for dirty tricks
 * and more plays. Side by side on wide screens, stacked on upright phones, always fully inside the
 * window.
 */
import { badgeSize } from './badge';
import { capHeight, drawText, textWidth, type FontName } from './font';
import { KNOB, RAIL, drawFrame, drawPlaque, snapUp } from './frame';
import { BOMB } from './icons';
import { LED_RED, drawLed, ledWidth } from './led';
import { drawCard, type PlayCard } from './playcard';
import { LIFT, clockHeight, layoutPlayCall, type PlayCallLayout } from './playcallLayout';
import { directionWidth, drawDirection, drawStrip } from './prompt';
import { BAR_H } from './scorebar';
import type { Rect } from './surface';
import { tellOf } from './trickCard';
import { hot, type Hot, type Ui } from './ui';

export { drawGlow, type PlayCard } from './playcard';
export { layoutPlayCall, type PlayCallLayout } from './playcallLayout';

export interface PlayCallState {
  /** What this page offers on A, B and C, in this order: three at most, none when the list is empty. */
  cards: readonly PlayCard[];
  /** The card in gold: the coach's tip, or the card that was just called. */
  gold: 0 | 1 | 2 | null;
  showing: 'plays' | 'tricks';
  /** There is another page. */
  more: boolean;
  /** Dirty tricks that can still be called, or null when there are none to look at. */
  tricksLeft: number | null;
  /** Those of them that wait for the snap. */
  tricksSet?: number;
  /** Seconds left to call the play. */
  playClock?: number;
  /** The card the coach would call, for the spoken words; on the picture gold says it. */
  coach?: 0 | 1 | 2 | null;
  /** Seconds since these cards came up. */
  since: number;
  /** Seconds since the play call opened, when that was earlier: the strip stays while cards change. */
  open?: number;
  /** Seconds since a card was called; cards leave after it. */
  called?: number;
}

const SLOTS = ['A', 'B', 'C'] as const;

const easeOut = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

/** How far below its place a piece still is while it comes up; `since` counts from its own start. */
const rising = (ui: Ui, travel: number, since: number): number =>
  ui.calm ? 0 : Math.round(travel * (1 - easeOut(since / 0.24)));

/** How far a piece has fallen out of the window, `since` seconds after its turn to leave. */
function falling(ui: Ui, box: Rect, since: number): number {
  const travel = ui.h - box.y + KNOB;
  if (ui.calm) return since > 0 ? travel : 0;
  return Math.round(travel * Math.max(0, Math.min(1, since / 0.16)) ** 2);
}

/**
 * Card `i` comes up from behind row `edge`, the upper edge of the strip. After a call the
 * others leave first, the lowest one ahead where they stand one above the other.
 */
function cardDrop(ui: Ui, box: Rect, i: number, st: PlayCallState, edge: number): number {
  const turn = ui.portrait ? 2 - i : i;
  if (st.called !== undefined)
    return falling(ui, box, st.called - (i === st.gold ? 0.22 : 0.02 * turn));
  return rising(ui, edge + KNOB - box.y, st.since - 0.04 - i * 0.05);
}

function stripDrop(ui: Ui, plan: PlayCallLayout, st: PlayCallState): number {
  if (st.called !== undefined) return falling(ui, plan.strip, st.called - 0.06);
  return rising(ui, ui.h - plan.strip.y + KNOB, st.open ?? st.since);
}

interface StripWords {
  left: string;
  right: string;
  font: FontName;
  bomb: boolean;
  w: number;
}

/** The words on the strip, as long and as large as fits in `room`. */
function stripWords(ui: Ui, st: PlayCallState, room: number): StripWords {
  const tricks = st.showing === 'tricks';
  const other = tricks || st.tricksLeft !== null;
  const dir = directionWidth(ui) ? directionWidth(ui) + 5 : 0;
  const make = (long: boolean, font: FontName, bomb: boolean): StripWords => {
    const list = long ? 'DIRTY TRICKS' : 'TRICKS';
    const back = long ? 'BACK TO PLAYS' : 'PLAYS';
    const set = st.tricksSet ?? 0;
    const count = !set
      ? `${list} ${st.tricksLeft}`
      : `${set} ${long ? (set > 1 ? 'TRICKS ' : 'TRICK ') : ''}SET`;
    const left = !other ? '' : tricks ? back : count;
    const right = !st.more ? '' : long ? (tricks ? 'MORE TRICKS' : 'MORE PLAYS') : 'MORE';
    const w =
      (left ? (bomb ? BOMB.w + 4 : 0) + textWidth(font, left) + dir : 0) +
      (right ? textWidth(font, `→ ${right}`) + dir : 0) +
      (left && right ? 12 : 0);
    return { left, right, font, bomb, w };
  };
  const all = [
    make(true, ui.plain, true),
    make(false, ui.plain, true),
    make(false, ui.fine, true),
    make(false, ui.fine, false),
  ];
  return all.find((x) => x.w <= room) ?? all[3]!;
}

/** There is another list or another page to go to. */
const hasStrip = (st: PlayCallState): boolean =>
  st.showing === 'tricks' || st.tricksLeft !== null || st.more;

/** The strip offers only what there is: the other list on the left, the next page on the right. */
function strip(ui: Ui, st: PlayCallState, dy: number): Hot[] {
  const tricks = st.showing === 'tricks';
  const { s } = ui;
  const box = drawStrip(ui, dy);
  const mid = box.y + Math.floor(box.h / 2);
  const dir = directionWidth(ui);
  const badgeY = mid - (badgeSize(ui) >> 1);
  const say = stripWords(ui, st, box.w - RAIL * 2 - 11);
  const { font } = say;
  const textY = mid - (capHeight(font) >> 1);
  const hots: Hot[] = [];
  let x = box.x + RAIL + 5;
  if (say.left) {
    if (say.bomb) {
      s.blit(BOMB, x, mid - 12);
      s.note('picture', x, mid - 12, BOMB.w, BOMB.h);
      x += BOMB.w + 4;
    }
    x += drawText(s, say.left, x, textY, { font }) + 5;
    if (dir) x += drawDirection(ui, tricks ? 'up' : 'down', x, badgeY);
    const id = tricks ? 'up' : 'down';
    hots.push(...hot(ui, id, { x: box.x, y: box.y, w: x - box.x, h: box.h }));
  }
  let r = box.x + box.w - RAIL - 6;
  if (say.right) {
    if (dir) {
      r -= dir;
      drawDirection(ui, 'right', r, badgeY);
      r -= 5;
    }
    r -= textWidth(font, say.right);
    drawText(s, say.right, r, textY, { font });
    r -= 5 + textWidth(font, '→');
    drawText(s, '→', r, textY, { font, style: 'gold' });
    hots.push(...hot(ui, 'right', { x: r - 4, y: box.y, w: box.x + box.w - r + 4, h: box.h }));
  }
  // the one rule about tricks, where it fits between the two ends
  const rule = 'EACH ONCE A HALF';
  if (tricks && st.cards.length && r - x >= textWidth(ui.fine, rule) + 24)
    drawText(s, rule, Math.floor((x + r) / 2), mid - (capHeight(ui.fine) >> 1), {
      font: ui.fine,
      align: 'center',
      style: 'gold',
    });
  return hots;
}

/** An empty list says so, where the cards would be. */
function nothing(ui: Ui, st: PlayCallState, below: number): void {
  const words = emptyWords(st);
  const font = ui.plain;
  const w = snapUp(textWidth(font, words) + RAIL * 2 + 16);
  const box = {
    x: Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2),
    y: below - 48,
    w,
    h: 32,
  };
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const y = box.y + 16 - (capHeight(font) >> 1);
  drawText(ui.s, words, box.x + Math.floor(w / 2), y, { font, align: 'center' });
}
export const emptyWords = (st: PlayCallState): string =>
  st.showing === 'tricks' ? 'NO DIRTY TRICKS' : 'NO PLAY TO CALL';

/** Seconds left to call a play, on a small plate that hangs from the score bar. */
function playClock(ui: Ui, seconds: number, dy: number): void {
  const text = `:${String(Math.max(0, Math.ceil(seconds))).padStart(2, '0')}`;
  const w = ledWidth(text) + 16;
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const hung = ui.safe.top + BAR_H - 1;
  // while the cards move, the plate comes and goes from under the bar, not over it
  ui.s.clip({ x: 0, y: hung, w: ui.w, h: ui.h - hung }, () => {
    drawPlaque(ui.s, x, hung - dy, w, clockHeight(ui));
    drawLed(ui.s, text, x + 8, hung - dy + 4, seconds <= 5 ? LED_RED : undefined, ui.led);
  });
}

/**
 * Draw everything; returns what can be touched. The strip lies over the cards, so a thumb on it
 * never meets a card that is passing by.
 */
/** Where these cards go. */
export const planPlayCall = (ui: Ui, st: PlayCallState): PlayCallLayout =>
  layoutPlayCall(
    ui,
    st.cards.map((c) => ({
      title: c.title.toUpperCase(),
      tag: c.tag || (c.trick ? 'USED' : ''),
      blurb: c.trick && tellOf(c.trick),
    })),
  );

export function drawPlayCall(ui: Ui, st: PlayCallState, plan = planPlayCall(ui, st)): Hot[] {
  const hots: Hot[] = [];
  const low = stripDrop(ui, plan, st);
  // without a strip the cards come up from the edge of the window
  const shown = hasStrip(st);
  const edge = shown ? plan.strip.y + low : ui.h;
  const order = st.cards
    .map((_, i) => i)
    .sort((a, b) => Number(st.gold === a) - Number(st.gold === b));
  if (st.playClock !== undefined && low < 24) playClock(ui, st.playClock, low);
  const behind = shown ? Math.floor(plan.strip.h / 2) : 0;
  ui.s.clip({ x: 0, y: 0, w: ui.w, h: edge + behind }, () => {
    for (const i of order) {
      const b = plan.cards[i]!;
      const up = { ...b, y: b.y - (st.gold === i && !plan.stacked ? LIFT : 0) };
      const at = { ...up, y: up.y + cardDrop(ui, up, i, st, edge) };
      if (at.y < Math.min(edge, ui.h) + KNOB) drawCard(ui, st, plan, i, at);
      // a trick that is used up is on show, not on offer
      if (st.cards[i]!.trick?.state === 'used') continue;
      hots.push(...hot(ui, SLOTS[i]!, at, { x: 0, y: 0, w: ui.w, h: edge }));
    }
  });
  if (!st.cards.length && !low) nothing(ui, st, plan.strip.y);
  if (shown && edge < ui.h + KNOB) hots.push(...strip(ui, st, low));
  return st.called === undefined ? hots : [];
}
