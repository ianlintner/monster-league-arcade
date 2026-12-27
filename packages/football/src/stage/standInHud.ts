/**
 * A plain score line and button prompts inside the picture. They stand in until the real interface
 * is plugged in; everything is on the game's pixel grid and nothing covers the action.
 */
import {
  TEXT_HEIGHT,
  colourTable,
  drawText,
  textWidth,
  toPicture,
  type Picture,
  type PictureInsets,
} from '@monster-league/shared-core/stage';

/** A button and what it does; an empty button is plain text. */
export interface Prompt {
  readonly button: string;
  readonly text: string;
}

export interface HudLines {
  readonly score: string;
  /** What just happened, for example "TOUCHDOWN!". */
  readonly headline: string;
  readonly prompts: readonly Prompt[];
  /** Kick meter: where the pointer is and where the kick is good, 0 to 1. */
  readonly meter: { readonly at: number; readonly from: number; readonly to: number } | null;
}

const BONE = toPicture(0xffffdb);
const GOLD = toPicture(0xffdb49);
const DARK = toPicture(0x240024);
const GREEN = toPicture(0x49b624);
const SHADE = colourTable((r, g, b) => [r * 0.3, g * 0.22, b * 0.35 + 0.4]);

/** Rows the score line takes at the top of the picture. */
export const SCORE_HEIGHT = 13;
const ROW = TEXT_HEIGHT + 5;

const plain = (text: string): string => text.toUpperCase().replace(/[—–]/g, '-').replace(/·/g, '-');

export function drawStandInHud(picture: Picture, lines: HudLines, insets: PictureInsets): void {
  const { width, height } = picture;
  picture.tint(0, 0, width, SCORE_HEIGHT, SHADE);
  picture.box(0, SCORE_HEIGHT, width, 1, DARK);
  centred(picture, plain(lines.score), 3, BONE);

  if (lines.headline) {
    const text = plain(lines.headline);
    const wide = Math.min(width, textWidth(text) + 16);
    const y = SCORE_HEIGHT + 8;
    picture.tint((width - wide) >> 1, y, wide, ROW, SHADE);
    centred(picture, text, y + 3, GOLD);
  }

  const rows = wrap(lines.prompts, width - 12);
  let y = height - insets.bottom - rows.length * ROW - 4;
  if (lines.meter) drawMeter(picture, lines.meter, y - 14);
  for (const row of rows) {
    let x = (width - rowWidth(row)) >> 1;
    picture.tint(x - 4, y, rowWidth(row) + 8, ROW, SHADE);
    for (const { button, text } of row) {
      if (button) {
        const tag = textWidth(button) + 5;
        picture.box(x, y + 1, tag, TEXT_HEIGHT + 3, GOLD);
        drawText(picture, button, x + 3, y + 3, DARK);
        x += tag + 3;
      }
      drawText(picture, plain(text), x, y + 3, BONE, DARK);
      x += textWidth(text) + GAP;
    }
    y += ROW;
  }
}

const GAP = 11;

const promptWidth = ({ button, text }: Prompt): number =>
  (button ? textWidth(button) + 8 : 0) + textWidth(text);

const rowWidth = (row: readonly Prompt[]): number =>
  row.reduce((sum, prompt) => sum + promptWidth(prompt) + GAP, -GAP);

/** Break prompts into rows that fit. */
function wrap(prompts: readonly Prompt[], width: number): Prompt[][] {
  const rows: Prompt[][] = [];
  for (const prompt of prompts) {
    const last = rows.at(-1);
    if (last && rowWidth([...last, prompt]) <= width) last.push(prompt);
    else rows.push([prompt]);
  }
  return rows;
}

function centred(picture: Picture, text: string, y: number, colour: number): void {
  drawText(picture, text, (picture.width - textWidth(text)) >> 1, y, colour, DARK);
}

function drawMeter(picture: Picture, meter: NonNullable<HudLines['meter']>, y: number): void {
  const wide = 120;
  const x = (picture.width - wide) >> 1;
  picture.box(x - 2, y - 2, wide + 4, 11, DARK);
  picture.box(x, y, wide, 7, toPicture(0x492449));
  picture.box(
    x + Math.round(wide * meter.from),
    y,
    Math.round(wide * (meter.to - meter.from)),
    7,
    GREEN,
  );
  picture.box(x + Math.round((wide - 3) * meter.at), y - 1, 3, 9, BONE);
}
