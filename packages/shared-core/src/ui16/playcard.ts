/** One card of the play call: its button, its name, and the chalk drawing or the dirty trick. */
import { badgeSize, badgeWidth, drawBadge } from './badge';
import type { Chalk } from './chalk';
import { drawChalk } from './chalkDraw';
import { BLACK } from './colors';
import { badgeFor } from './device';
import { capHeight, drawText, textWidth } from './font';
import {
  KNOB,
  RAIL,
  board,
  cached,
  drawFrame,
  drawPlaque,
  dropShadow,
  pit,
  snap,
  snapUp,
} from './frame';
import type { PlayCallState } from './playcall';
import { boardOf, tagHeight, type PlayCallLayout } from './playcallLayout';
import { Surface, type Rect } from './surface';
import { drawTrick, stampOf, tellOf, type TrickFace } from './trickCard';
import type { Ui } from './ui';

export interface PlayCard {
  title: string;
  /** RUN, SHORT, DEEP ... Empty for no tag. */
  tag: string;
  chalk?: Chalk;
  /** A dirty trick instead of a play. */
  trick?: TrickFace;
}

const SLOTS = ['A', 'B', 'C'] as const;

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

/** Draw card `i` at `box`. Once its diagram is finished the whole card is kept as a picture. */
export function drawCard(
  ui: Ui,
  st: PlayCallState,
  plan: PlayCallLayout,
  i: number,
  box: Rect,
): void {
  const it = st.cards[i]!;
  const gold = st.gold === i;
  const down = gold && st.called !== undefined;
  const drawn = ui.calm || !it.chalk ? 1 : Math.min(1, (st.since - 0.24 - i * 0.05) / 0.45);
  if (gold) drawGlow(ui, box);
  dropShadow(ui.s, box.x, box.y, box.w, box.h);
  const paint = (): Surface => {
    const s = new Surface(box.w + KNOB * 2, box.h + KNOB * 2);
    if (ui.s.notes) s.notes = [];
    face({ ...ui, s }, it, plan, i, gold, down, drawn);
    return s;
  };
  const look = badgeFor(SLOTS[i]!, ui.hands);
  const ready = drawn >= 1 && (!it.trick || ui.art.get('tricks') !== null);
  const { device, brand } = ui.hands;
  const size = `${device}/${brand}/${box.w}/${box.h}/${plan.form}/${plan.header}/${plan.name.w}/${plan.pictured}/${plan.told}/${ui.fine}/${ui.plain}`;
  const trick = it.trick && `${it.trick.icon}${stampOf(it.trick)}${tellOf(it.trick)}`;
  const key = `card/${size}/${i}/${look.shape}${look.label}${look.ring}/${it.title}/${it.tag}/${chalkId(it.chalk)}/${trick}/${gold}/${down}`;
  ui.s.blit(ready && !ui.s.notes ? cached(key, paint) : paint(), box.x - KNOB, box.y - KNOB);
}

/** The whole card, drawn on its own small picture with a margin for the joints of the frame. */
function face(
  ui: Ui,
  it: PlayCard,
  plan: PlayCallLayout,
  i: number,
  gold: boolean,
  down: boolean,
  drawn: number,
): void {
  const { s } = ui;
  const box = { x: KNOB, y: KNOB, w: s.w - KNOB * 2, h: s.h - KNOB * 2 };
  const metal = gold ? 'gold' : 'iron';
  const onBoard = plan.form === 'board';
  const at = (r: Rect): Rect => ({ ...r, x: box.x + r.x, y: box.y + r.y });
  const [name, view] = [at(plan.name), plan.view && at(plan.view)];
  drawFrame(s, box.x, box.y, box.w, box.h, {
    metal,
    fill: onBoard && it.chalk ? 'board' : 'pit',
    cross: onBoard ? [RAIL + plan.header] : [],
    flat: true,
  });
  if (onBoard) pit(s, box.x + RAIL, box.y + RAIL, box.w - RAIL * 2, plan.header);
  else if (view && it.chalk) board(s, view.x, view.y, view.w, view.h);
  if (!onBoard && view) s.rect(view.x - 1, view.y, 1, view.h, BLACK);
  const look = badgeFor(SLOTS[i]!, ui.hands);
  const badgeX = box.x + RAIL + 2;
  drawBadge(ui, look, badgeX, name.y + Math.ceil((name.h - badgeSize(ui)) / 2), down);

  const title = plan.titles[i]!;
  const step = capHeight(title.font) + 2;
  const style = it.trick?.state === 'used' ? 'dim' : 'bone';
  // the word about a trick is stamped on its picture; without one it takes the tag's place
  const tag = it.tag || (it.trick && !plan.pictured ? stampOf(it.trick) : '');
  const below = plan.form === 'row' && tag ? capHeight(ui.fine) + 3 : 0;
  const high = title.lines.length * step - 2;
  const y = name.y + Math.floor((name.h - high - below) / 2);
  const x = onBoard
    ? Math.floor((badgeX + badgeWidth(ui, look) + box.x + box.w - RAIL) / 2)
    : name.x;
  title.lines.forEach((l, n) =>
    drawText(s, l, x, y + n * step, {
      font: title.font,
      align: onBoard ? 'center' : 'left',
      style,
    }),
  );

  // a word on the lower rail takes a few rows; the one about a trick is stamped on its picture
  const drawing = boardOf(ui, plan);
  if (it.chalk && drawing) drawChalk(s, it.chalk, at(drawing), drawn, ui.hands);
  else if (it.trick && view && drawing)
    drawTrick(ui, it.trick, plan.pictured ? view : at(drawing), plan);
  if (!tag) return;
  if (onBoard) {
    tagPlate(ui, tag, box, tagHeight(ui), metal);
    return;
  }
  const font = ui.fine;
  if (view) drawText(s, tag, x, y + high + 3, { font, style: 'gold' });
  else
    drawText(s, tag, box.x + box.w - RAIL - 5, name.y + ((name.h - capHeight(font)) >> 1), {
      font,
      align: 'right',
      style: 'gold',
    });
}

/** The word on a small plate that hangs over the lower rail of a card. */
function tagPlate(ui: Ui, tag: string, box: Rect, h: number, metal: 'gold' | 'iron'): void {
  const letters = textWidth(ui.fine, tag);
  // with air on both sides where the card is wide enough for it
  const w = Math.max(snapUp(letters + 10), Math.min(snap(box.w - 40), snapUp(letters + 36)));
  drawPlaque(ui.s, box.x + Math.floor((box.w - w) / 2), box.y + box.h - h + 2, w, h, metal);
  drawText(ui.s, tag, box.x + Math.floor(box.w / 2), box.y + box.h - h + 6, {
    font: ui.fine,
    align: 'center',
  });
}
