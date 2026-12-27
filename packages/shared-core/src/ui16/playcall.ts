/**
 * The play call: three cards on A, B and C with chalk diagrams, and one slim strip for dirty tricks
 * and more plays. Side by side on wide screens, stacked on upright phones, always fully inside the
 * window.
 */
import { drawBadge, badgeWidth, BADGE } from './badge';
import { drawChalk, type Chalk } from './chalk';
import { GOLD } from './colors';
import { badgeFor } from './device';
import {
  LED_RED,
  capHeight,
  drawLed,
  drawText,
  fitText,
  ledWidth,
  textWidth,
  wrap,
  type Fitted,
  type FontName,
} from './font';
import { KNOB, RAIL, TILE, cached, drawFrame, drawPlaque, dropShadow, pit, snap, snapUp } from './frame';
import { BOMB } from './icons';
import { directionWidth, drawDirection, drawStrip, stripHeight } from './prompt';
import { BAR_H } from './scorebar';
import { Surface, type Rect } from './surface';
import { hot, type Hot, type Ui } from './ui';

export interface PlayCard {
  title: string;
  /** RUN, SHORT, DEEP ... Empty for no tag. */
  tag: string;
  chalk?: Chalk;
  /** A dirty trick instead of a play: picture number, what it does, already used this half. */
  trick?: { icon: number; blurb: string; used: boolean };
}

export interface PlayCallState {
  cards: readonly [PlayCard, PlayCard, PlayCard];
  /** The card in gold: the coach's tip, or the card that was just called. */
  gold: 0 | 1 | 2 | null;
  showing: 'plays' | 'tricks';
  tricksLeft: number;
  /** Seconds left to call the play. */
  playClock?: number;
  /** The card the coach would call; named in the strip when there is room. */
  coach?: 0 | 1 | 2 | null;
  /** Seconds since the cards came up. */
  since: number;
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
export function layoutPlayCall(ui: Ui, titles: readonly string[]): PlayCallLayout {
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
  const h = Math.max(TILE * 8, Math.min(stacked || ui.fine === 'text' ? 120 : 112, snap(room)));
  const names: FontName[] = ui.fine === 'small' ? ['text', 'small'] : ['text'];
  const textRoom = w - RAIL * 2 - BADGE - 12;
  const fitted = titles.map((t) => {
    const one = fitText(t, textRoom, names, 1);
    return one.width <= textRoom ? one : fitText(t, textRoom, names.slice(-1), 3);
  });
  const tall = Math.max(...fitted.map((f) => f.lines.length * (capHeight(f.font) + 2) - 2));
  const header = Math.max(BADGE + 1, tall + 5);
  const total = stacked ? h * 3 + GAP * 2 : w * 3 + GAP * 2;
  const x0 = stacked ? Math.floor((left + right - w) / 2) : Math.floor((left + right - total) / 2);
  const cards = SLOTS.map((_, i) =>
    stacked
      ? { x: x0, y: bottom - total + i * (h + GAP), w, h }
      : { x: x0 + i * (w + GAP), y: bottom - h, w, h },
  );
  return { stacked, cards, header, titles: fitted, strip: { x: left, y: stripY, w: right - left, h: stripH } };
}

const easeOut = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

/** How far below its place a card is, in pixels, `since` seconds after the cards came up. */
export function cardDrop(ui: Ui, box: Rect, slot: number, since: number, called?: number, gold?: number | null): number {
  const travel = ui.h - box.y + KNOB;
  if (called !== undefined) {
    const wait = slot === gold ? 0.22 : 0.02 * slot;
    if (ui.calm) return called > wait ? travel : 0;
    return Math.round(travel * Math.max(0, Math.min(1, (called - wait) / 0.16)) ** 2);
  }
  if (ui.calm) return 0;
  return Math.round(travel * (1 - easeOut((since - slot * 0.05) / 0.24)));
}

/** Warm light around the golden card. */
export function drawGlow(ui: Ui, b: Rect): void {
  const rings = [[3, 1, 0], [2, 1, 0], [1, 0, 0], [1, 0, 0]] as const;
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
  const drawn = ui.calm || !it.chalk ? 1 : Math.min(1, (st.since - 0.2 - i * 0.05) / 0.45);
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

function face(ui: Ui, it: PlayCard, plan: PlayCallLayout, i: number, box: Rect, gold: boolean, down: boolean, drawn: number): void {
  const { s } = ui;
  const metal = gold ? 'gold' : 'iron';
  const split = RAIL + plan.header;
  drawFrame(s, box.x, box.y, box.w, box.h, { metal, fill: it.chalk ? 'board' : 'pit', cross: [split], flat: true });
  pit(s, box.x + RAIL, box.y + RAIL, box.w - RAIL * 2, plan.header);
  const look = badgeFor(SLOTS[i]!, ui.hands);
  const badgeX = box.x + RAIL + 2;
  drawBadge(s, look, badgeX, box.y + RAIL + Math.ceil((plan.header - BADGE) / 2), down);
  const name = plan.titles[i]!;
  const step = capHeight(name.font) + 2;
  const nameX = Math.floor((badgeX + badgeWidth(look) + box.x + box.w - RAIL) / 2);
  const nameY = box.y + RAIL + Math.floor((plan.header - (name.lines.length * step - 2)) / 2);
  name.lines.forEach((l, n) =>
    drawText(s, l, nameX, nameY + n * step, { font: name.font, align: 'center', style: it.trick?.used ? 'dim' : 'bone' }),
  );
  const inner = {
    x: box.x + RAIL,
    y: box.y + split + RAIL,
    w: box.w - RAIL * 2,
    h: box.h - split - RAIL * 2,
  };
  const plaqueH = capHeight(ui.fine) + 9;
  if (it.chalk) drawChalk(s, it.chalk, { ...inner, h: inner.h - (plaqueH - RAIL - 1) }, drawn);
  else if (it.trick) trick(ui, it, inner);
  if (!it.tag) return;
  const plaqueW = Math.min(snap(box.w - 40), snapUp(textWidth(ui.fine, it.tag) + 36));
  drawPlaque(s, box.x + Math.floor((box.w - plaqueW) / 2), box.y + box.h - plaqueH + 2, plaqueW, plaqueH, metal);
  drawText(s, it.tag, box.x + Math.floor(box.w / 2), box.y + box.h - plaqueH + 6, { font: ui.fine, align: 'center' });
}

/** A dirty trick: its picture and the whole sentence about it, side by side on wide cards. */
function trick(ui: Ui, it: PlayCard, box: Rect): void {
  const sheet = ui.art.get('tricks');
  const { icon, blurb, used } = it.trick!;
  const wide = box.w >= 180;
  const size = 40;
  const lineH = capHeight(ui.fine) + (wide ? 4 : 2);
  const textW = wide ? box.w - size - 24 : box.w - 8;
  const lines = wrap(ui.fine, blurb.replace(/\.$/, '').toUpperCase(), textW);
  const textH = lines.length * lineH - 2;
  const blockH = wide ? size : size + 3 + textH;
  const y = box.y + Math.max(0, Math.floor((box.h - blockH) / 2));
  const x = wide ? box.x + 8 : box.x + Math.floor((box.w - size) / 2);
  if (sheet) ui.s.blit(sheet, x, y, { part: { x: icon * size, y: 0, w: size, h: size } });
  const tx = wide ? x + size + 9 : box.x + Math.floor(box.w / 2);
  const ty = wide ? box.y + Math.floor((box.h - textH) / 2) : y + size + 3;
  lines.forEach((l, n) => drawText(ui.s, l, tx, ty + n * lineH, { font: ui.fine, align: wide ? 'left' : 'center' }));
  if (!used) return;
  ui.s.shade(box.x, box.y, box.w, box.h, 3);
  const w = textWidth('text', 'USED') + 20;
  const at = x + size / 2;
  drawPlaque(ui.s, at - Math.floor(w / 2), y + 11, w, 19);
  drawText(ui.s, 'USED', at, y + 16, { align: 'center' });
}

function strip(ui: Ui, st: PlayCallState, dy: number): Hot[] {
  const { s } = ui;
  const box = drawStrip(ui, 640, dy);
  const mid = box.y + Math.floor(box.h / 2);
  const tricks = st.showing === 'tricks';
  const dir = directionWidth(ui);
  const words = (long: boolean): [string, string] => [
    tricks ? (long ? 'BACK TO PLAYS' : 'PLAYS') : long ? 'DIRTY TRICKS' : 'TRICKS',
    long ? (tricks ? 'MORE TRICKS' : 'MORE PLAYS') : 'MORE',
  ];
  const count = tricks ? '' : ` ${st.tricksLeft}`;
  const size = ([a, b]: [string, string]): number =>
    BOMB.w + 6 + textWidth('text', a + count) + textWidth('text', `→ ${b}`) + (dir ? dir * 2 + 10 : 0) + 36;
  const pair = size(words(true)) <= box.w ? words(true) : words(false);
  let x = box.x + RAIL + 5;
  s.blit(BOMB, x, mid - 12);
  x += BOMB.w + 4;
  x += drawText(s, pair[0] + count, x, mid - 5) + 5;
  if (dir) x += drawDirection(ui, tricks ? 'up' : 'down', x, mid - 9);
  const leftEnd = x;
  let r = box.x + box.w - RAIL - 6;
  if (dir) {
    r -= dir;
    drawDirection(ui, 'right', r, mid - 9);
    r -= 5;
  }
  r -= textWidth('text', pair[1]);
  drawText(s, pair[1], r, mid - 5);
  r -= 5 + textWidth('text', '→');
  drawText(s, '→', r, mid - 5, { style: 'gold' });
  middle(ui, st, leftEnd + 8, r - 8, mid);
  return [
    hot(ui, tricks ? 'up' : 'down', { x: box.x, y: box.y, w: leftEnd - box.x, h: box.h }),
    hot(ui, 'right', { x: r - 4, y: box.y, w: box.x + box.w - r + 4, h: box.h }),
  ];
}

/** The coach's tip, or the rule for tricks, only where it fits between the two ends. */
function middle(ui: Ui, st: PlayCallState, x0: number, x1: number, mid: number): void {
  if (ui.fine !== 'small') return;
  const look = st.showing === 'plays' && st.coach !== undefined && st.coach !== null ? badgeFor(SLOTS[st.coach]!, ui.hands) : null;
  if (st.showing === 'plays' && !look) return;
  const words = look ? 'COACH LIKES' : 'EACH ONCE A HALF';
  const w = textWidth('small', words) + (look ? 6 + badgeWidth(look) : 0);
  if (x1 - x0 < w + 8) return;
  const x = Math.floor((x0 + x1 - w) / 2);
  drawText(ui.s, words, x, mid - 4, { font: 'small', style: { face: [GOLD[2]!, GOLD[2]!, GOLD[3]!] } });
  if (look) drawBadge(ui.s, look, x + w - badgeWidth(look), mid - 9);
}

/** Seconds left to call a play, on a small plate that hangs from the score bar. */
function playClock(ui: Ui, seconds: number, dy: number): void {
  const text = `:${String(Math.max(0, Math.ceil(seconds))).padStart(2, '0')}`;
  const w = ledWidth(text) + 16;
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const y = ui.safe.top + BAR_H - 1 - dy;
  drawPlaque(ui.s, x, y, w, 19);
  drawLed(ui.s, text, x + 8, y + 4, seconds <= 5 ? LED_RED : undefined);
}

/** Draw everything; returns what can be touched. */
export function drawPlayCall(ui: Ui, st: PlayCallState): Hot[] {
  const plan = layoutPlayCall(ui, st.cards.map((c) => c.title.toUpperCase()));
  const hots: Hot[] = [];
  const place = (i: number): Rect => {
    const b = plan.cards[i]!;
    const lift = st.gold === i && !plan.stacked ? LIFT : 0;
    return { ...b, y: b.y - lift + cardDrop(ui, b, i, st.since, st.called, st.gold) };
  };
  const order = [0, 1, 2].sort((a, b) => Number(st.gold === a) - Number(st.gold === b));
  const stripDrop = cardDrop(ui, plan.strip, 3, st.since, st.called, null);
  if (st.playClock !== undefined && stripDrop < 24) playClock(ui, st.playClock, stripDrop);
  if (stripDrop < plan.strip.h + 8) hots.push(...strip(ui, st, stripDrop));
  for (const i of order) {
    const b = place(i);
    if (b.y < ui.h) card(ui, st, plan, i, b);
    hots.push(hot(ui, SLOTS[i]!, b));
  }
  return st.called === undefined ? hots : [];
}
