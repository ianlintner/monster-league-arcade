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
 * What the stage draws for a man and the ball in his hand, in the order it has to get them.
 *
 * The ball stands on the very point of the field he stands on, so that the stage rounds both the
 * same way; only its drawing is moved, to put its middle `x`, `y` pixels from his foot point.
 * Behind him it comes first and he covers it; before him it comes after all that stands. `grip` is
 * the height of its middle above its lowest row.
 */
export function withBall(man, hand, ball, grip) {
  if (!hand) return [man];
  const drawing = (size) => {
    const { frame, flip } = ball.drawing(size);
    const moved = { ...frame, footX: frame.footX - hand.x, footY: frame.footY - grip - hand.y };
    return { frame: moved, flip };
  };
  const held = {
    ...ball,
    u: man.u,
    w: man.w,
    lift: 0,
    shadow: 'none',
    onTop: !hand.behind,
    drawing,
  };
  return hand.behind ? [held, man] : [man, held];
}
