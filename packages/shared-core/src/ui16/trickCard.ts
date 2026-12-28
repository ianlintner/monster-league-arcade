/** The inside of a dirty trick's card: a picture and the whole sentence about it. */
import { capHeight, drawText, textWidth, wrapEven, type StyleName } from './font';
import { drawPlaque } from './frame';
import type { Rect } from './surface';
import type { Ui } from './ui';

/** Size of one picture in the sheet of tricks. */
export const TRICK_PIC = 40;
const STAMPS: Readonly<Record<string, StyleName>> = { SET: 'gold', 'NO!': 'blood' };

/** Free to call; set for the coming play, where a second press takes it back; or used up. */
export type TrickState = 'free' | 'set' | 'used';

export interface TrickFace {
  /** Number of the picture in the sheet. */
  icon: number;
  /** What it does, in one sentence. */
  blurb: string;
  state: TrickState;
  /** Why the game has just refused it; stands in for the sentence as long as it is there. */
  refused?: string;
}

/** The word stamped on a trick; none while it is free. */
export const stampOf = ({ state, refused }: TrickFace): string =>
  refused ? 'NO!' : state === 'free' ? '' : state.toUpperCase();
/** The sentence on its card. */
export const tellOf = ({ blurb, refused }: TrickFace): string => refused ?? blurb;

export interface TrickLayout {
  /** Null where the sentence needs all the room. */
  picture: Rect | null;
  text: Rect;
  lines: string[];
  lineH: number;
  /** Rows that picture and text need together. */
  height: number;
  /** Picture on the left and text on the right, or text below the picture. */
  wide: boolean;
}

/** Where the picture and the whole sentence about a dirty trick go inside a card. */
export function layoutTrick(ui: Ui, box: Rect, blurb: string, pictured = true): TrickLayout {
  const wide = pictured && box.w >= 180;
  const pic = pictured ? TRICK_PIC : 0;
  const lineH = capHeight(ui.fine) + (wide ? 4 : 2);
  const w = wide ? box.w - pic - 24 : box.w - 8;
  const lines = blurb ? wrapEven(ui.fine, blurb.replace(/\.$/, '').toUpperCase(), w) : [];
  const h = blurb ? lines.length * lineH - (lineH - capHeight(ui.fine)) : 0;
  const height = wide ? Math.max(pic, h) : pic + (pictured && blurb ? 3 : 0) + h;
  const y = box.y + Math.max(0, Math.floor((box.h - (wide ? pic : height)) / 2));
  const x = wide ? box.x + 8 : box.x + Math.floor((box.w - pic) / 2);
  return {
    picture: pictured ? { x, y, w: pic, h: pic } : null,
    text: wide
      ? { x: x + pic + 9, y: box.y + Math.floor((box.h - h) / 2), w, h }
      : { x: box.x + 4, y: y + height - h, w, h },
    lines,
    lineH,
    height,
    wide,
  };
}

/**
 * The picture and the whole sentence, side by side on wide cards; `pictured` false for text only,
 * `told` false for the picture only.
 */
export function drawTrick(
  ui: Ui,
  face: TrickFace,
  box: Rect,
  { pictured, told }: { pictured: boolean; told: boolean },
): void {
  const sheet = ui.art.get('tricks');
  const { icon } = face;
  const tell = told ? tellOf(face) : '';
  const { picture, text, lines, lineH, wide } = layoutTrick(ui, box, tell, pictured);
  if (sheet && picture) {
    ui.s.blit(sheet, picture.x, picture.y, {
      part: { x: icon * TRICK_PIC, y: 0, w: TRICK_PIC, h: TRICK_PIC },
    });
    ui.s.note('picture', picture.x, picture.y, TRICK_PIC, TRICK_PIC);
  }
  const tx = wide ? text.x : box.x + Math.floor(box.w / 2);
  lines.forEach((l, n) =>
    drawText(ui.s, l, tx, text.y + n * lineH, { font: ui.fine, align: wide ? 'left' : 'center' }),
  );
  const stamp = stampOf(face);
  if (stamp === 'USED') ui.s.shade(box.x, box.y, box.w, box.h, 3);
  if (!picture || !stamp) return;
  const font = ui.plain;
  const w = textWidth(font, stamp) + 14;
  const h = capHeight(font) + 9;
  const mid = picture.x + TRICK_PIC / 2;
  const top = picture.y + 11;
  drawPlaque(ui.s, mid - Math.floor(w / 2), top, w, h, stamp === 'SET' ? 'gold' : 'iron');
  drawText(ui.s, stamp, mid, top + 5, { font, align: 'center', style: STAMPS[stamp] });
}
