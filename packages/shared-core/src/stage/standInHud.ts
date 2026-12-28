/**
 * A plain score line and button prompts inside the picture. They stand in until the real interface
 * is plugged in; everything is on the game's pixel grid and nothing covers the action.
 */
import { BLOCK_HEIGHT, BLOCK_LETTERS, BLOCK_WIDTH } from './blockLetters';
import { colourTable, toPicture } from './colour9';
import type { Patch, PictureInsets } from './followCamera';
import type { Picture } from './picture';
import { TEXT_HEIGHT, drawText, textWidth } from './smallText';
import type { Cover } from './stageScreen';

/** A button and what it does; an empty button is plain text. */
export interface Prompt {
  readonly button: string;
  readonly text: string;
}

export interface HudLines {
  /** Side by side at the top: both teams with their score, the clock, and what else counts. */
  readonly score: readonly string[];
  /** What just happened, for example "TOUCHDOWN!". */
  readonly headline: string;
  /** A line below it that says more. */
  readonly detail?: string;
  readonly prompts: readonly Prompt[];
  /** Kick meter: where the pointer is and where the kick is good, 0 to 1. */
  readonly meter: { readonly at: number; readonly from: number; readonly to: number } | null;
}

const BONE = toPicture(0xffffdb);
const GOLD = toPicture(0xffdb49);
const DARK = toPicture(0x240024);
const GREEN = toPicture(0x49b624);
const SHADE = colourTable((r, g, b) => [r * 0.3, g * 0.22, b * 0.35 + 0.4]);

const ROW = TEXT_HEIGHT + 5;
/** Rows the score line takes at the top of the picture. */
export const SCORE_HEIGHT = 13;
/** The widest prompts of a running play: two players on one keyboard, one with the puck. */
const WIDEST_PROMPTS = 260;

/** Pixels between the thumbs, or from side to side where they only cover the lower edge. */
const roomBetween = (width: number, left?: Patch, right?: Patch): number =>
  Math.max(80, width - (left?.width ?? 0) - (right?.width ?? 0) - 12);

/** Height that is kept for prompts: a second row where the room is too narrow for one. */
const promptsHeight = (room: number): number => Math.ceil(WIDEST_PROMPTS / room) * ROW + 4;

/** What the stand-in covers of a picture so wide, on top of what touch controls cover already. */
export const standInInsets = ({ bottom, left, right }: Cover, width: number): PictureInsets => ({
  top: SCORE_HEIGHT,
  right: 0,
  bottom: bottom + promptsHeight(roomBetween(width, left, right)),
  left: 0,
  ...(left ? { lowerLeft: left } : {}),
  ...(right ? { lowerRight: right } : {}),
});

const plain = (text: string): string => text.toUpperCase().replace(/[—–]/g, '-').replace(/·/g, '-');

export function drawStandInHud(picture: Picture, lines: HudLines, insets: PictureInsets): void {
  const { width, height } = picture;
  picture.tint(0, 0, width, SCORE_HEIGHT, SHADE);
  picture.box(0, SCORE_HEIGHT, width, 1, DARK);
  drawScore(picture, lines.score.map(plain));

  if (lines.headline) drawHeadline(picture, plain(lines.headline), plain(lines.detail ?? ''));

  // Between the thumbs, when they only cover the corners.
  const { lowerLeft, lowerRight } = insets;
  const from = lowerLeft?.width ?? 0;
  const to = width - (lowerRight?.width ?? 0);
  const room = roomBetween(width, lowerLeft, lowerRight);
  const rows = wrap(lines.prompts, room);
  let y = height - insets.bottom + promptsHeight(room) - rows.length * ROW - 4;
  if (lines.meter) drawMeter(picture, lines.meter, y - 14);
  for (const row of rows) {
    let x = (from + to - rowWidth(row)) >> 1;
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

/** Pixels between two parts of the score line where there is room, and at least. */
const SCORE_GAP = { wide: 19, least: 4 } as const;

function drawScore(picture: Picture, parts: readonly string[]): void {
  const gaps = Math.max(1, parts.length - 1);
  const letters = parts.reduce((sum, part) => sum + textWidth(part), 0);
  const room = Math.floor((picture.width - 2 - letters) / gaps);
  const gap = Math.max(SCORE_GAP.least, Math.min(SCORE_GAP.wide, room));
  let x = (picture.width - letters - gap * gaps) >> 1;
  for (const part of parts) {
    drawText(picture, part, x, 3, BONE, DARK);
    x += textWidth(part) + gap;
  }
}

/** One or two short words in block letters, anything longer as a line of text. */
function drawHeadline(picture: Picture, text: string, detail: string): void {
  const { width } = picture;
  const bold = text.length <= 14 && [...text].every((c) => c === ' ' || BLOCK_LETTERS.has(c));
  const room = width - 8;
  const lines = [
    ...(bold ? [] : broken(text, room).map((line) => [line, GOLD] as const)),
    ...(detail ? broken(detail, room).map((line) => [line, BONE] as const) : []),
  ];
  const long = bold ? text.length * (BLOCK_WIDTH + 2) - 2 : 0;
  const wide = Math.min(width, Math.max(long, ...lines.map(([line]) => textWidth(line))) + 20);
  const above = bold ? BLOCK_HEIGHT * 2 + LEADING : 0;
  const top = SCORE_HEIGHT + 8;
  const tall = 3 + above + lines.length * (TEXT_HEIGHT + LEADING);
  picture.tint((width - wide) >> 1, top, wide, tall, SHADE);
  if (bold) drawBlockText(picture, text, (width - long) >> 1, top + 3, GOLD, DARK);
  lines.forEach(([line, colour], i) =>
    centred(picture, line, top + 3 + above + i * (TEXT_HEIGHT + LEADING), colour),
  );
}

/** Pixels between two lines of a message. */
const LEADING = 4;

/** Break a text between words into lines that fit. */
function broken(text: string, width: number): string[] {
  const lines: string[] = [];
  for (const word of text.split(' ')) {
    const last = lines.at(-1);
    const longer = `${last ?? ''} ${word}`;
    if (last !== undefined && textWidth(longer) <= width) lines[lines.length - 1] = longer;
    else lines.push(word);
  }
  return lines;
}

/** Block letters, every cell one pixel wide and two tall, with a dark edge to the lower right. */
function drawBlockText(
  picture: Picture,
  text: string,
  x: number,
  y: number,
  colour: number,
  shadow: number,
): void {
  for (const [offset, ink] of [
    [1, shadow],
    [0, colour],
  ] as const) {
    [...text].forEach((letter, i) => {
      const left = x + i * (BLOCK_WIDTH + 2) + offset;
      BLOCK_LETTERS.get(letter)?.forEach((runs, row) => {
        for (const { from, to } of runs) {
          picture.box(left + from, y + row * 2 + offset, to - from, 2, ink);
        }
      });
    });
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
