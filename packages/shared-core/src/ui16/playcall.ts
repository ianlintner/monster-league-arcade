/**
 * The play call: three cards on A, B and C with chalk diagrams, and one slim strip for dirty tricks
 * and more plays. Side by side on wide screens, stacked on upright phones, always fully inside the
 * window.
 */
import { drawBadge, badgeWidth, BADGE } from './badge';
import { drawChalk, type Chalk } from './chalk';
import { badgeFor } from './device';
import {
  LED_RED,
  capHeight,
  drawLed,
  drawText,
  fitText,
  ledWidth,
  textWidth,
  type Fitted,
  type FontName,
} from './font';
import {
  KNOB,
  RAIL,
  TILE,
  cached,
  drawFrame,
  drawPlaque,
  dropShadow,
  pit,
  snap,
  snapUp,
} from './frame';
import { BOMB } from './icons';
import { directionWidth, drawDirection, drawStrip, stripHeight } from './prompt';
import { BAR_H } from './scorebar';
import { Surface, type Rect } from './surface';
import { drawTrick, layoutTrick, type TrickFace } from './trickCard';
import { hot, type Hot, type Ui } from './ui';

export interface PlayCard {
  title: string;
  /** RUN, SHORT, DEEP ... Empty for no tag. */
  tag: string;
  chalk?: Chalk;
  /** A dirty trick instead of a play. */
  trick?: TrickFace;
}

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
const GAP = KNOB * 2 + 2;
const LIFT = 6;

export interface PlayCallLayout {
  stacked: boolean;
  cards: Rect[];
  /** Height of the dark name bar inside a card. */
  header: number;
  titles: Fitted[];
  strip: Rect;
}

/** Work out sizes for a window. Pure, so every window size can be tested. */
export function layoutPlayCall(
  ui: Ui,
  titles: readonly string[],
  blurbs: readonly string[] = [],
): PlayCallLayout {
  const left = ui.safe.left + KNOB + 3;
  const right = ui.w - ui.safe.right - KNOB - 3;
  const stripH = stripHeight(ui);
  const stripY = ui.h - ui.safe.bottom - stripH - KNOB - 1;
  const top = ui.safe.top + BAR_H + 6 + LIFT + KNOB;
  const bottom = stripY - KNOB * 2 - 2;
  const third = Math.floor((right - left - GAP * 2) / 3);
  const stacked = ui.portrait && third < 128;
  const w = stacked ? snap(right - left) : Math.min(168, snap(third));
  const room = stacked ? Math.floor((bottom - top - GAP * 2) / 3) : bottom - top;
  const names: FontName[] = ui.fine === 'small' ? ['text', 'small'] : ['text'];
  const textRoom = w - RAIL * 2 - BADGE - 7;
  const fitted = titles.map((t) => {
    const one = fitText(t, textRoom, names, 1);
    return one.width <= textRoom ? one : fitText(t, textRoom, names.slice(-1), 3);
  });
  const tall = Math.max(0, ...fitted.map((f) => f.lines.length * (capHeight(f.font) + 2) - 2));
  const header = Math.max(BADGE + 1, tall + 5);
  const usual = Math.max(TILE * 8, Math.min(stacked || ui.fine === 'text' ? 120 : 112, snap(room)));
  // cards with a dirty trick grow until the whole sentence fits
  const sentence = blurbs.map(
    (b) => layoutTrick(ui, { x: 0, y: 0, w: w - RAIL * 2, h: 0 }, b).height,
  );
  const h = Math.max(
    usual,
    Math.min(snap(room), snapUp(Math.max(0, ...sentence) + RAIL * 3 + header)),
  );
  // fewer than three cards stand in the middle
  const total = titles.length * ((stacked ? h : w) + GAP) - GAP;
  const x0 = stacked ? Math.floor((left + right - w) / 2) : Math.floor((left + right - total) / 2);
  const cards = titles.map((_, i) =>
    stacked
      ? { x: x0, y: bottom - total + i * (h + GAP), w, h }
      : { x: x0 + i * (w + GAP), y: bottom - h, w, h },
  );
  return {
    stacked,
    cards,
    header,
    titles: fitted,
    strip: { x: left, y: stripY, w: right - left, h: stripH },
  };
}

/** The part of a card below its name bar, inside the frame. */
export const cardInside = (card: Rect, header: number): Rect => ({
  x: card.x + RAIL,
  y: card.y + RAIL * 2 + header,
  w: card.w - RAIL * 2,
  h: card.h - RAIL * 3 - header,
});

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
 * Card `i` comes up from behind the strip, whose upper edge is at row `edge`. After a call the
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

/** Warm light around the golden card. */
export function drawGlow(ui: Ui, b: Rect): void {
  const rings = [
    [3, 1, 0],
    [2, 1, 0],
    [1, 0, 0],
    [1, 0, 0],
  ] as const;
  rings.forEach((add, n) => {
    const d = KNOB + n;
    const [x, y, w, h] = [b.x - d - 1, b.y - d - 1, b.w + d * 2 + 2, b.h + d * 2 + 2];
    ui.s.tint(x + 1, y, w - 2, 1, add);
    ui.s.tint(x + 1, y + h - 1, w - 2, 1, add);
    ui.s.tint(x, y + 1, 1, h - 2, add);
    ui.s.tint(x + w - 1, y + 1, 1, h - 2, add);
  });
  ui.s.tint(b.x - KNOB, b.y - KNOB, b.w + KNOB * 2, b.h + KNOB * 2, [2, 1, 0]);
}

const chalkIds = new WeakMap<Chalk, number>();
let nextChalk = 1;
const chalkId = (c: Chalk | undefined): number => {
  if (!c) return 0;
  if (!chalkIds.has(c)) chalkIds.set(c, nextChalk++);
  return chalkIds.get(c)!;
};

/** One card. Once its diagram is finished the whole card is kept as a picture. */
function card(ui: Ui, st: PlayCallState, plan: PlayCallLayout, i: number, box: Rect): void {
  const it = st.cards[i]!;
  const gold = st.gold === i;
  const down = gold && st.called !== undefined;
  const drawn = ui.calm || !it.chalk ? 1 : Math.min(1, (st.since - 0.24 - i * 0.05) / 0.45);
  if (gold) drawGlow(ui, box);
  dropShadow(ui.s, box.x, box.y, box.w, box.h);
  const paint = (): Surface => {
    const s = new Surface(box.w + KNOB * 2, box.h + KNOB * 2);
    face({ ...ui, s }, it, plan, i, { x: KNOB, y: KNOB, w: box.w, h: box.h }, gold, down, drawn);
    return s;
  };
  const look = badgeFor(SLOTS[i]!, ui.hands);
  const ready = drawn >= 1 && (!it.trick || ui.art.get('tricks') !== null);
  const key = `card/${box.w}/${box.h}/${plan.header}/${ui.fine}/${i}/${look.shape}${look.label}${look.ring}/${it.title}/${it.tag}/${chalkId(it.chalk)}/${it.trick?.used}/${gold}/${down}`;
  ui.s.blit(ready ? cached(key, paint) : paint(), box.x - KNOB, box.y - KNOB);
}

function face(
  ui: Ui,
  it: PlayCard,
  plan: PlayCallLayout,
  i: number,
  box: Rect,
  gold: boolean,
  down: boolean,
  drawn: number,
): void {
  const { s } = ui;
  const metal = gold ? 'gold' : 'iron';
  const split = RAIL + plan.header;
  drawFrame(s, box.x, box.y, box.w, box.h, {
    metal,
    fill: it.chalk ? 'board' : 'pit',
    cross: [split],
    flat: true,
  });
  pit(s, box.x + RAIL, box.y + RAIL, box.w - RAIL * 2, plan.header);
  const look = badgeFor(SLOTS[i]!, ui.hands);
  const badgeX = box.x + RAIL + 2;
  drawBadge(s, look, badgeX, box.y + RAIL + Math.ceil((plan.header - BADGE) / 2), down);
  const name = plan.titles[i]!;
  const step = capHeight(name.font) + 2;
  const nameX = Math.floor((badgeX + badgeWidth(look) + box.x + box.w - RAIL) / 2);
  const nameY = box.y + RAIL + Math.floor((plan.header - (name.lines.length * step - 2)) / 2);
  name.lines.forEach((l, n) =>
    drawText(s, l, nameX, nameY + n * step, {
      font: name.font,
      align: 'center',
      style: it.trick?.used ? 'dim' : 'bone',
    }),
  );
  const inner = cardInside(box, plan.header);
  const plaqueH = capHeight(ui.fine) + 9;
  if (it.chalk) drawChalk(s, it.chalk, { ...inner, h: inner.h - (plaqueH - RAIL - 1) }, drawn);
  else if (it.trick) drawTrick(ui, it.trick, inner);
  if (!it.tag) return;
  const plaqueW = Math.min(snap(box.w - 40), snapUp(textWidth(ui.fine, it.tag) + 36));
  drawPlaque(
    s,
    box.x + Math.floor((box.w - plaqueW) / 2),
    box.y + box.h - plaqueH + 2,
    plaqueW,
    plaqueH,
    metal,
  );
  drawText(s, it.tag, box.x + Math.floor(box.w / 2), box.y + box.h - plaqueH + 6, {
    font: ui.fine,
    align: 'center',
  });
}

/** The strip offers only what there is: the other list on the left, the next page on the right. */
function strip(ui: Ui, st: PlayCallState, dy: number): Hot[] {
  const tricks = st.showing === 'tricks';
  const other = tricks || st.tricksLeft !== null;
  if (!other && !st.more) return [];
  const { s } = ui;
  const box = drawStrip(ui, 640, dy);
  const mid = box.y + Math.floor(box.h / 2);
  const dir = directionWidth(ui);
  const words = (long: boolean): [string, string] => [
    !other ? '' : tricks ? (long ? 'BACK TO PLAYS' : 'PLAYS') : long ? 'DIRTY TRICKS' : 'TRICKS',
    !st.more ? '' : long ? (tricks ? 'MORE TRICKS' : 'MORE PLAYS') : 'MORE',
  ];
  const count = tricks ? '' : ` ${st.tricksLeft}`;
  const size = ([a, b]: [string, string]): number =>
    (other ? BOMB.w + 6 + textWidth('text', a + count) + (dir ? dir + 5 : 0) : 0) +
    (b ? textWidth('text', `→ ${b}`) + (dir ? dir + 5 : 0) : 0) +
    36;
  const pair = size(words(true)) <= box.w ? words(true) : words(false);
  const hots: Hot[] = [];
  let x = box.x + RAIL + 5;
  if (other) {
    s.blit(BOMB, x, mid - 12);
    x += BOMB.w + 4;
    x += drawText(s, pair[0] + count, x, mid - 5) + 5;
    if (dir) x += drawDirection(ui, tricks ? 'up' : 'down', x, mid - 9);
    hots.push(
      ...hot(ui, tricks ? 'up' : 'down', { x: box.x, y: box.y, w: x - box.x, h: box.h }),
    );
  }
  let r = box.x + box.w - RAIL - 6;
  if (st.more) {
    if (dir) {
      r -= dir;
      drawDirection(ui, 'right', r, mid - 9);
      r -= 5;
    }
    r -= textWidth('text', pair[1]);
    drawText(s, pair[1], r, mid - 5);
    r -= 5 + textWidth('text', '→');
    drawText(s, '→', r, mid - 5, { style: 'gold' });
    hots.push(...hot(ui, 'right', { x: r - 4, y: box.y, w: box.x + box.w - r + 4, h: box.h }));
  }
  // the one rule about tricks, where it fits between the two ends
  const rule = 'EACH ONCE A HALF';
  if (tricks && st.cards.length && r - x >= textWidth(ui.fine, rule) + 24)
    drawText(s, rule, Math.floor((x + r) / 2), mid - Math.ceil(capHeight(ui.fine) / 2), {
      font: ui.fine,
      align: 'center',
      style: 'gold',
    });
  return hots;
}

/** An empty list says so, where the cards would be. */
function nothing(ui: Ui, st: PlayCallState, below: number): void {
  const words = emptyWords(st);
  const w = snapUp(textWidth('text', words) + RAIL * 2 + 16);
  const box = { x: Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2), y: below - 48, w, h: 32 };
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  drawText(ui.s, words, box.x + Math.floor(w / 2), box.y + 11, { align: 'center' });
}
export const emptyWords = (st: PlayCallState): string =>
  st.showing === 'tricks' ? 'NO DIRTY TRICKS' : 'NO PLAY TO CALL';

/** Seconds left to call a play, on a small plate that hangs from the score bar. */
function playClock(ui: Ui, seconds: number, dy: number): void {
  const text = `:${String(Math.max(0, Math.ceil(seconds))).padStart(2, '0')}`;
  const w = ledWidth(text) + 16;
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const y = ui.safe.top + BAR_H - 1 - dy;
  drawPlaque(ui.s, x, y, w, 19);
  drawLed(ui.s, text, x + 8, y + 4, seconds <= 5 ? LED_RED : undefined);
}

/**
 * Draw everything; returns what can be touched. The strip lies over the cards, so a thumb on it
 * never meets a card that is passing by.
 */
export function drawPlayCall(ui: Ui, st: PlayCallState): Hot[] {
  const plan = layoutPlayCall(
    ui,
    st.cards.map((c) => c.title.toUpperCase()),
    st.cards.flatMap((c) => (c.trick ? [c.trick.blurb] : [])),
  );
  const hots: Hot[] = [];
  const low = stripDrop(ui, plan, st);
  const edge = plan.strip.y + low;
  const order = st.cards
    .map((_, i) => i)
    .sort((a, b) => Number(st.gold === a) - Number(st.gold === b));
  if (st.playClock !== undefined && low < 24) playClock(ui, st.playClock, low);
  ui.s.clip({ x: 0, y: 0, w: ui.w, h: edge + Math.floor(plan.strip.h / 2) }, () => {
    for (const i of order) {
      const b = plan.cards[i]!;
      const up = { ...b, y: b.y - (st.gold === i && !plan.stacked ? LIFT : 0) };
      const at = { ...up, y: up.y + cardDrop(ui, up, i, st, edge) };
      if (at.y < edge + KNOB) card(ui, st, plan, i, at);
      hots.push(...hot(ui, SLOTS[i]!, at, { x: 0, y: 0, w: ui.w, h: edge }));
    }
  });
  if (!st.cards.length && !low) nothing(ui, st, plan.strip.y);
  if (edge < ui.h + KNOB) hots.push(...strip(ui, st, low));
  return st.called === undefined ? hots : [];
}
