/**
 * The ball in a character's right hand, for `lineup.mjs`: where it goes, read from the nine numbers
 * of the picture that is drawn of him, which is the one of his own size.
 */
const NUMBERS = 9;
/** What the last number says: 0 behind him, 1 before him, 2 he has it in his picture already. */
const BEHIND = 0;
const DRAWN = 2;

/** `x`, `y` from the foot point in pixels of that size; nothing when the picture has the ball. */
export function ballInHand(note, { move, facing, number, sizeStep }) {
  const count = note.moves[move].ms.length;
  const at = (facing * count + (number % count)) * NUMBERS;
  const [x, y, how] = note.sizes[sizeStep].frames[move].slice(at + 6, at + NUMBERS);
  return how === DRAWN ? null : { x, y, behind: how === BEHIND };
}

/**
 * The ball on the field for a man at `u`, `w`, where `scale` pixels are a yard. It comes after all
 * that stands, unless it goes behind him: then it is drawn like a body that is a little farther.
 */
export function ballPlace({ x, y, behind }, { u, w }, scale, grip) {
  return {
    u: u + x / scale,
    w: behind ? w + 0.01 : w - 0.01,
    lift: (-y - grip) / scale,
    how: 'lying',
    onTop: !behind,
  };
}
