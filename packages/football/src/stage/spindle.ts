/**
 * The football in the air, drawn by code for every way it can point: a fat spindle with white bands and
 * laces that turn around it. It is as long as it is, however far away it flies, because everybody
 * looks for it.
 */
import { rimmed, type SpriteFrame } from '@monster-league/shared-core/stage';

/** Outline, dark leather, leather, lit leather, and white for bands, laces and rim. */
export const LEATHER = { o: 1, d: 2, b: 3, h: 4, w: 5 } as const;

/** Half its length and half its width in pixels, near to far. */
const SIZES = [
  [8.4, 5.2],
  [7.4, 4.6],
  [6.4, 4],
  [5.4, 3.4],
] as const;
/** So many ways to point in half a turn; the other half looks the same. */
const WAYS = 8;
/** Pictures of one turn around itself. */
const ROLLS = 4;
/** Where the bands are, in halves of its length, and how far the laces reach. */
const BAND = [0.52, 0.74] as const;
const LACES = 0.36;

function draw(size: number, way: number, roll: number): SpriteFrame {
  const [long, wide] = SIZES[size]!;
  const angle = (way / WAYS) * Math.PI;
  const [cos, sin] = [Math.cos(angle), Math.sin(angle)];
  const reach = Math.ceil(long) + 1;
  const width = reach * 2 + 1;
  const pixels = new Uint8Array(width * width);
  /** Along and across, each in halves of the ball. */
  const at = (x: number, y: number, more: number): readonly [number, number] => [
    (x * cos + y * sin) / (long + more),
    (y * cos - x * sin) / (wide + more),
  ];
  const inside = ([along, across]: readonly [number, number]): boolean =>
    Math.abs(along) < 1 && Math.abs(across) <= (1 - along * along) ** 0.68;
  const turn = (roll / ROLLS) * Math.PI * 2;
  for (let y = -reach; y <= reach; y++) {
    for (let x = -reach; x <= reach; x++) {
      if (!inside(at(x, y, 1))) continue;
      const spot = at(x, y, 0);
      const [along, across] = spot;
      const light = -(x * 0.45 + y * 0.9) / wide;
      let colour: number = light > 0.36 ? LEATHER.h : light < -0.4 ? LEATHER.d : LEATHER.b;
      const band = Math.abs(along) > BAND[0] && Math.abs(along) < BAND[1];
      // the laces are on the far side for a quarter of the time
      const lace = Math.abs(across - Math.sin(turn) * 0.62) * wide < 0.75;
      if (band || (lace && roll !== 3 && Math.abs(along) < LACES)) colour = LEATHER.w;
      if (!inside(spot)) colour = LEATHER.o;
      pixels[(y + reach) * width + x + reach] = colour;
    }
  }
  const frame = { width, height: width, footX: reach, footY: reach + Math.round(wide), pixels };
  return rimmed(frame, LEATHER.w);
}

const frames = new Map<number, SpriteFrame>();

/** The ball as it points `turn` radians clockwise from the right, `time` seconds into its spin. */
export function spindle(size: number, turn: number, time: number): SpriteFrame {
  const step = Math.max(0, Math.min(SIZES.length - 1, size));
  const way = ((Math.round((turn / Math.PI) * WAYS) % WAYS) + WAYS) % WAYS;
  const roll = Math.floor(time * 16) % ROLLS;
  const key = (step * WAYS + way) * ROLLS + roll;
  let frame = frames.get(key);
  if (!frame) frames.set(key, (frame = draw(step, way, roll)));
  return frame;
}
