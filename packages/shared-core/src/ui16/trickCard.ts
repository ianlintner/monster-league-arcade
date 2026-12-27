/** The inside of a dirty trick's card: a picture and the whole sentence about it. */
import { capHeight, drawText, textWidth, wrapEven } from './font';
import { drawPlaque } from './frame';
import type { Rect } from './surface';
import type { Ui } from './ui';

/** Size of one picture in the sheet of tricks. */
const TRICK_PIC = 40;

export interface TrickFace {
  /** Number of the picture in the sheet. */
  icon: number;
  /** What it does, in one sentence. */
  blurb: string;
  /** Already used in this half. */
  used: boolean;
}

export interface TrickLayout {
  picture: Rect;
  text: Rect;
  lines: string[];
  lineH: number;
  /** Rows that picture and text need together. */
  height: number;
  /** Picture on the left and text on the right, or text below the picture. */
  wide: boolean;
}

/** Where the picture and the whole sentence about a dirty trick go inside a card. */
export function layoutTrick(ui: Ui, box: Rect, blurb: string): TrickLayout {
  const wide = box.w >= 180;
  const lineH = capHeight(ui.fine) + (wide ? 4 : 2);
  const w = wide ? box.w - TRICK_PIC - 24 : box.w - 8;
  const lines = wrapEven(ui.fine, blurb.replace(/\.$/, '').toUpperCase(), w);
  const h = lines.length * lineH - (lineH - capHeight(ui.fine));
  const height = wide ? Math.max(TRICK_PIC, h) : TRICK_PIC + 3 + h;
  const y = box.y + Math.max(0, Math.floor((box.h - (wide ? TRICK_PIC : height)) / 2));
  const x = wide ? box.x + 8 : box.x + Math.floor((box.w - TRICK_PIC) / 2);
  return {
    picture: { x, y, w: TRICK_PIC, h: TRICK_PIC },
    text: wide
      ? { x: x + TRICK_PIC + 9, y: box.y + Math.floor((box.h - h) / 2), w, h }
      : { x: box.x + 4, y: y + TRICK_PIC + 3, w, h },
    lines,
    lineH,
    height,
    wide,
  };
}

/** The picture and the whole sentence, side by side on wide cards. */
export function drawTrick(ui: Ui, face: TrickFace, box: Rect): void {
  const sheet = ui.art.get('tricks');
  const { icon, blurb, used } = face;
  const { picture, text, lines, lineH, wide } = layoutTrick(ui, box, blurb);
  if (sheet)
    ui.s.blit(sheet, picture.x, picture.y, {
      part: { x: icon * TRICK_PIC, y: 0, w: TRICK_PIC, h: TRICK_PIC },
    });
  const tx = wide ? text.x : box.x + Math.floor(box.w / 2);
  lines.forEach((l, n) =>
    drawText(ui.s, l, tx, text.y + n * lineH, { font: ui.fine, align: wide ? 'left' : 'center' }),
  );
  if (!used) return;
  ui.s.shade(box.x, box.y, box.w, box.h, 3);
  const w = textWidth('text', 'USED') + 20;
  const at = picture.x + TRICK_PIC / 2;
  drawPlaque(ui.s, at - Math.floor(w / 2), picture.y + 11, w, 19);
  drawText(ui.s, 'USED', at, picture.y + 16, { align: 'center' });
}
