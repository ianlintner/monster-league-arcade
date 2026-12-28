/**
 * Sticks, gloves and goalie pads, drawn by code next to a body whose foot is on pixel `x`, `y`.
 *
 * Today's characters have none. These go when the new characters bring their own.
 */
import { SIZE_STEPS, toPicture, type Picture } from '@monster-league/shared-core/stage';

const EDGE = toPicture(0x240024);
const WOOD = toPicture(0xdb9249);
const WOOD_DARK = toPicture(0x924924);
const TAPE = toPicture(0xffffdb);
const PAD = {
  shade: toPicture(0xb6926d),
  face: toPicture(0xdbdbb6),
  light: toPicture(0xffffdb),
} as const;

export interface Pixel {
  readonly x: number;
  readonly y: number;
}

/** A stick from the upper hand to the heel of the blade on the ice. */
export interface StickLine {
  readonly hand: Pixel;
  readonly heel: Pixel;
  /** Goalies have a wide paddle and a longer blade. */
  readonly goalie: boolean;
}

/** The stick alone: a shaft with light on its left side, and a taped blade flat on the ice. */
export function drawStick(picture: Picture, { hand, heel, goalie }: StickLine, size: number): void {
  const step = SIZE_STEPS[size]!;
  const long = Math.round((goalie ? 10 : 7) * step);
  const tall = goalie ? 3 : 2;
  const left = heel.x >= hand.x ? heel.x - 1 : heel.x - long + 1;
  const by = (at: Pixel, x: number, y: number): Pixel => ({ x: at.x + x, y: at.y + y });
  picture.stroke(by(hand, -1, -1), by(heel, -1, -1), EDGE, 4);
  picture.box(left - 1, heel.y - tall, long + 2, tall + 2, EDGE);
  picture.stroke(by(hand, 1, 0), by(heel, 1, 0), WOOD_DARK);
  picture.stroke(hand, heel, WOOD);
  if (goalie) {
    // The lower half of a goalie's stick is a broad paddle.
    const middle = { x: (hand.x + heel.x) >> 1, y: (hand.y + heel.y) >> 1 };
    picture.stroke(by(middle, -1, 0), by(heel, -1, 0), WOOD, 3);
  }
  picture.box(left, heel.y - tall + 1, long, tall, TAPE);
}

/** Two padded gloves on the shaft: one at its end, one a good way down. */
export function drawGloves(
  picture: Picture,
  { hand, heel }: StickLine,
  size: number,
  colour: number,
): void {
  const wide = size < 2 ? 5 : 4;
  for (const share of [0, 0.42]) {
    const x = Math.round(hand.x + (heel.x - hand.x) * share) - (wide >> 1);
    const y = Math.round(hand.y + (heel.y - hand.y) * share) - 2;
    pillow(picture, x, y, wide + 1, wide, { face: colour, light: PAD.light, shade: colour });
  }
}

/** A stuffed shape with rounded corners, light on its left and shade on its right. */
function pillow(
  picture: Picture,
  left: number,
  top: number,
  width: number,
  height: number,
  { face, light, shade }: { face: number; light: number; shade: number } = PAD,
): void {
  picture.box(left + 1, top, width - 2, height, EDGE);
  picture.box(left, top + 1, width, height - 2, EDGE);
  picture.box(left + 1, top + 1, width - 2, height - 2, face);
  picture.box(left + 1, top + 1, 1, Math.max(1, (height - 2) >> 1), light);
  picture.box(left + width - 2, top + 2, 1, height - 3, shade);
}

/** Two big leg pads, a hand's breadth apart, with seams across. */
export function drawPads(picture: Picture, x: number, y: number, size: number): void {
  const step = SIZE_STEPS[size]!;
  const wide = Math.max(6, Math.round(9 * step));
  const tall = Math.round(17 * step);
  for (const left of [x - wide - 2, x + 2]) {
    pillow(picture, left, y - tall + 2, wide, tall);
    for (let row = y - tall + 6; row < y; row += 4) {
      picture.box(left + 1, row, wide - 2, 1, PAD.shade);
    }
    // The knee sticks out a little.
    picture.box(left + 1, y - tall + 2, wide - 2, 1, EDGE);
    picture.box(left + 2, y - tall + 3, wide - 4, 1, PAD.light);
  }
}

/** The goalie's hands: a square blocker that holds the stick, and a round catching glove. */
export function drawGoalieHands(
  picture: Picture,
  blocker: Pixel,
  catcher: Pixel,
  size: number,
  colour: number,
): void {
  const reach = Math.max(6, Math.round(8 * SIZE_STEPS[size]!));
  pillow(picture, blocker.x - (reach >> 1), blocker.y - (reach >> 1), reach, reach + 2);
  const [left, top] = [catcher.x - (reach >> 1), catcher.y - (reach >> 1)];
  picture.box(left + 2, top - 1, reach - 4, reach + 2, EDGE);
  picture.box(left, top + 1, reach, reach - 2, EDGE);
  picture.box(left + 1, top, reach - 2, reach, EDGE);
  picture.box(left + 1, top + 1, reach - 2, reach - 2, colour);
  picture.box(left + 2, top + 1, reach - 4, 1, PAD.light);
  picture.box(left + 2, top + (reach >> 1), reach - 4, 1, EDGE);
}
