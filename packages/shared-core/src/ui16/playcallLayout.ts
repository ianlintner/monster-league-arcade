/** Where everything of the play call goes, for any window docs/ui16.md speaks of. */
import { badgeSize } from './badge';
import { capHeight, fitText, textWidth, type Fitted, type FontName } from './font';
import { KNOB, RAIL, snap, snapUp } from './frame';
import { stripBox } from './prompt';
import { BAR_H } from './scorebar';
import type { Rect } from './surface';
import { layoutTrick } from './trickCard';
import type { Ui } from './ui';

export const GAP = KNOB * 2 + 2;
/** How far the golden card stands out where the cards are side by side. */
export const LIFT = 6;
/** Rows of the plate with the seconds left to choose; it hangs from the score bar. */
export const clockHeight = (ui: Ui): number => ui.led + 8;
/** The longest word in the playbook; every card has room for it. */
const LONGEST = 'LINEBACKER';

/** What a card is about, as far as it matters for the layout. */
export interface CardText {
  title: string;
  tag?: string;
  /** The sentence about a dirty trick. */
  blurb?: string;
}

export interface PlayCallLayout {
  /** One above the other, not side by side. */
  stacked: boolean;
  /**
   * `board`: the name on a bar, the picture below. `row`, in low windows: the name on the left and
   * the picture on the right. `name`, in the lowest ones: no picture.
   */
  form: 'board' | 'row' | 'name';
  cards: Rect[];
  /** Height of the dark name bar in the `board` form. */
  header: number;
  titles: Fitted[];
  /** Room for the name, and for the drawing or the sentence; measured from a card's corner. */
  name: Rect;
  view: Rect | null;
  /** False where the sentence about a dirty trick needs the room of its picture. */
  pictured: boolean;
  /** False where it has no room at all: then the picture stays, and the hidden text tells it. */
  told: boolean;
  strip: Rect;
}

const BOARD_MIN = 96;
const ROW_MIN = 48;

/** Height of the plate with the word about a play; it hangs over the lower rail of a card. */
export const tagHeight = (ui: Ui): number => capHeight(ui.fine) + 9;

/** The part of a card that its tag leaves to the chalk drawing; null in the `name` form. */
export function boardOf(
  ui: Ui,
  { form, view }: Pick<PlayCallLayout, 'form' | 'view'>,
): Rect | null {
  return view && form === 'board' ? { ...view, h: view.h - (tagHeight(ui) - RAIL - 1) } : view;
}

/** Pure, so every window size can be tested. */
export function layoutPlayCall(ui: Ui, texts: readonly CardText[]): PlayCallLayout {
  const left = ui.safe.left + KNOB + 3;
  const right = ui.w - ui.safe.right - KNOB - 3;
  const strip = stripBox(ui);
  const bottom = strip.y - KNOB * 2 - 2;
  const third = Math.floor((right - left - GAP * 2) / 3);
  const stacked = snap(third) < RAIL * 2 + badgeSize(ui) + 7 + textWidth(ui.fine, LONGEST);
  const top = ui.safe.top + BAR_H + clockHeight(ui) + (stacked ? 0 : LIFT);
  const w = stacked ? snap(right - left) : Math.min(168, snap(third));
  const room = snap(stacked ? Math.floor((bottom - top - GAP * 2) / 3) : bottom - top);
  const inside = { stacked, w, room };
  const plan = !stacked || room >= BOARD_MIN ? boards(ui, texts, inside) : rows(ui, texts, w, room);
  // fewer than three cards stand in the middle
  const { h } = plan;
  const total = texts.length * ((stacked ? h : w) + GAP) - GAP;
  const x = Math.floor((left + right - (stacked ? w : total)) / 2);
  const cards = texts.map((_, i) =>
    stacked
      ? { x, y: bottom - total + i * (h + GAP), w, h }
      : { x: x + i * (w + GAP), y: bottom - h, w, h },
  );
  return { stacked, cards, strip, ...plan };
}

type Inside = Omit<PlayCallLayout, 'stacked' | 'cards' | 'strip'> & { h: number };

/** One line, in smaller letters if it must be, or up to `lines` lines of the small print. */
function fitName(ui: Ui, text: string, width: number, lines: number): Fitted {
  const fonts: FontName[] = ui.fine === ui.plain ? [ui.plain] : [ui.plain, ui.fine];
  const one = fitText(text, width, fonts, 1);
  return one.width <= width ? one : fitText(text, width, [ui.fine], lines);
}
const tallest = (names: readonly Fitted[]): number =>
  Math.max(0, ...names.map((f) => f.lines.length * (capHeight(f.font) + 2) - 2));

function boards(
  ui: Ui,
  texts: readonly CardText[],
  { stacked, w, room }: { stacked: boolean; w: number; room: number },
): Inside {
  const badge = badgeSize(ui);
  const nameW = w - RAIL * 2 - badge - 7;
  const titles = texts.map((t) => fitName(ui, t.title, nameW, 3));
  const header = Math.max(badge + 1, tallest(titles) + 5);
  const usual = Math.min(stacked || ui.fine !== 'small' ? 120 : 112, room);
  // cards with a dirty trick grow until the whole sentence fits
  const sentences = texts.map((t) =>
    t.blurb ? layoutTrick(ui, { x: 0, y: 0, w: w - RAIL * 2, h: 0 }, t.blurb).height : 0,
  );
  const h = Math.max(usual, Math.min(room, snapUp(Math.max(0, ...sentences) + RAIL * 3 + header)));
  const view = { x: RAIL, y: RAIL * 2 + header, w: w - RAIL * 2, h: h - RAIL * 3 - header };
  const whole = sentences.every((rows) => rows <= view.h);
  const board = boardOf(ui, { form: 'board', view })!;
  const fits = (blurb = ''): boolean => layoutTrick(ui, board, blurb, false).height <= board.h;
  const told = whole || texts.every((t) => fits(t.blurb));
  return {
    form: 'board',
    h,
    header,
    titles,
    name: { x: RAIL + badge + 5, y: RAIL, w: nameW, h: header },
    view,
    pictured: whole || !told,
    told,
  };
}

/** Low windows: as much of a card as fits beside its name. */
function rows(ui: Ui, texts: readonly CardText[], w: number, h: number): Inside {
  const badge = badgeSize(ui);
  const x = RAIL + badge + 5;
  const inner = h - RAIL * 2;
  const tagged = Math.max(0, ...texts.map((t) => (t.tag ? capHeight(ui.fine) + 3 : 0)));
  const least = textWidth(ui.fine, LONGEST);
  const nameW = Math.max(least, Math.min(120, Math.floor((w - RAIL * 2) * 0.44) - badge));
  const viewX = x + nameW + 5;
  const view = { x: viewX, y: RAIL, w: w - RAIL - viewX, h: inner };
  const titles = texts.map((t) => fitName(ui, t.title, nameW, 3));
  const told = texts.every(
    (t) => !t.blurb || layoutTrick(ui, view, t.blurb, false).height <= view.h - 4,
  );
  if (h >= ROW_MIN && told && tallest(titles) + tagged <= inner - 2)
    return {
      form: 'row',
      h,
      header: 0,
      titles,
      view,
      name: { x, y: RAIL, w: nameW, h: inner },
      pictured: false,
      told,
    };
  const full = w - x - RAIL - 5;
  const beside = (t: CardText): number => full - (t.tag ? textWidth(ui.fine, t.tag) + 8 : 0);
  return {
    form: 'name',
    h: Math.min(h, 40),
    header: 0,
    titles: texts.map((t) => fitName(ui, t.title, beside(t), 2)),
    view: null,
    pictured: false,
    told: false,
    name: { x, y: RAIL, w: full, h: Math.min(h, 40) - RAIL * 2 },
  };
}
