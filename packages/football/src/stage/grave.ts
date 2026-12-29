/**
 * The open grave: a black pit with earth thrown up around it and a bone hand that gropes for
 * ankles. Whoever steps into it is gone, so the pit is drawn exactly as wide as it is deadly.
 */
import {
  FAR_STEPS,
  makeKit,
  randomSource,
  type Kit,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';

/** Colour numbers of the drawing. */
export const GRAVE = {
  EDGE: 1,
  SHADE: 2,
  EARTH: 3,
  LIGHT: 4,
  /** From here on everything is inside the pit. */
  PIT: 5,
  WALL: 6,
  WALL_LIT: 7,
  BONE_EDGE: 8,
  BONE_SHADE: 9,
  BONE: 10,
  BONE_LIGHT: 11,
} as const;

/** Earth like the bare patches of the turf, so it looks dug right here. */
export const GRAVE_KIT: Kit = makeKit([
  0x240000, 0x492424, 0x6d4924, 0x926d49, 0x000000, 0x490024, 0x492424, 0x240024, 0x926d92,
  0xdbdbb6, 0xffffdb,
]);

/** Half of the deadly ground, in pixels of the largest drawing: 1.8 yards. */
export const GRAVE_REACH = { x: 18, y: 15 } as const;
/** How far the earth may reach out from the pit. */
const RIM = 17;

/** The hand, open: `o` edge, `s` shade, `b` bone, `h` lit. Closed, it lacks the rows `BENT`. */
const LARGE_HAND = [
  '     oo        ',
  ' oo ohbo oo    ',
  'ohboohboohbo   ',
  'ohboohboohbo   ',
  'oosoososoosoo  ',
  'ohboohboohbo   ',
  'ohboohboohbo   ',
  ' osoososoos oo ',
  ' ohbohbohbohbo ',
  ' ohbohbohbohbo ',
  '  ohbhbbhbohso ',
  '  oohbbbbbbso  ',
  '   oohbbbsoo   ',
  '    oosssoo    ',
  '    ohbohbo    ',
  '    ohbohso    ',
  '    ohbohso    ',
  '    ohbohso    ',
  '    ohbohso    ',
  '    ohbohso    ',
  '    ohbohso    ',
];
const SMALL_HAND = [
  '   o      ',
  ' oohoo    ',
  'ohohoho   ',
  'ohohoho   ',
  'osososo   ',
  'ohohoho o ',
  ' ohohohoho',
  ' ohbhbhbso',
  '  ohbbbso ',
  '   ossso  ',
  '   hohso  ',
  '   hohso  ',
  '   hohso  ',
  '   hohso  ',
  '   hohso  ',
];
const BENT = [2, 3, 5];
const LETTERS: Readonly<Record<string, number>> = {
  o: GRAVE.BONE_EDGE,
  s: GRAVE.BONE_SHADE,
  b: GRAVE.BONE,
  h: GRAVE.BONE_LIGHT,
};

/** How far out a spot is: 1 on the edge of the pit, a rectangle with slightly round corners. */
const outness = (x: number, y: number): number => (x ** 8 + y ** 8) ** (1 / 8);

/** A lump of earth: where its middle is and how large it is. */
interface Clod {
  readonly x: number;
  readonly y: number;
  readonly half: number;
}

/** Lumps all around the pit: one row in front, a heap at the back left, a few that rolled away. */
function clodsAround(size: number): Clod[] {
  const random = randomSource(23);
  const [reachX, reachY] = [GRAVE_REACH.x * size, GRAVE_REACH.y * size];
  const clods: Clod[] = [];
  const steps = 44;
  for (let i = 0; i < steps; i++) {
    const turn = (i / steps) * Math.PI * 2;
    const [dx, dy] = [Math.cos(turn), Math.sin(turn)];
    const edge = 1 / outness(dx / reachX, dy / reachY);
    const heap = Math.max(0, Math.cos(turn + 2.5)) ** 2;
    const rows = 1 + Math.round(heap * 3);
    for (let row = 0; row < rows; row++) {
      const half = Math.max(1.3, (1.5 + random() * 1.1 + heap * 1.2 - row * 0.15) * size);
      const far = edge + half * 0.55 + (row * 3.1 + random() * 1.4) * size;
      clods.push({ x: dx * far, y: dy * far, half });
    }
    if (random() > 0.72) {
      const far = edge + (rows * 3.1 + 3 + random() * 3) * size;
      clods.push({ x: dx * far, y: dy * far, half: 0.9 });
    }
  }
  // Those further away first, so nearer ones lie in front of them.
  return clods.sort((one, other) => one.y - other.y);
}

function drawGrave(size: number, closed: boolean): SpriteFrame {
  const [reachX, reachY] = [GRAVE_REACH.x * size, GRAVE_REACH.y * size];
  const [footX, footY] = [Math.ceil(reachX + RIM * size), Math.ceil(reachY + RIM * size)];
  const [width, height] = [footX * 2 + 1, footY * 2 + 1];
  const pixels = new Uint8Array(width * height);
  const put = (x: number, y: number, tone: number): void => {
    const [column, row] = [Math.round(footX + x), Math.round(footY + y)];
    if (column < 0 || row < 0 || column >= width || row >= height) return;
    pixels[row * width + column] = tone;
  };
  for (let y = Math.ceil(-reachY); y <= reachY; y++) {
    for (let x = Math.ceil(-reachX); x <= reachX; x++) {
      if (outness(x / reachX, y / reachY) > 1) continue;
      // Light reaches the upper part of the far wall and a little of the right one.
      const deep = (y + reachY) / size + Math.abs(x + 3) * 0.12 + (x % 5 === 0 ? 1.2 : 0);
      const aside = (reachX - x) / size;
      const lit = deep < 4 ? GRAVE.WALL_LIT : deep < 9 || aside < 2.5 ? GRAVE.WALL : GRAVE.PIT;
      put(x, y, lit);
    }
  }
  drawHand(pixels, width, { footX, footY, reachX, reachY }, size, closed);
  for (const { x, y, half } of clodsAround(size)) {
    const reach = Math.ceil(half) + 1;
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const far = Math.hypot(dx, dy * 1.2);
        if (far > half + 0.6) continue;
        const slope = -(dx + dy) / half;
        const tone = slope > 0.5 ? GRAVE.LIGHT : slope < -0.55 ? GRAVE.SHADE : GRAVE.EARTH;
        put(
          Math.round(x) + dx,
          Math.round(y) + dy,
          far > half - 0.4 && slope < 0 ? GRAVE.EDGE : tone,
        );
      }
    }
  }
  return { width, height, footX, footY, pixels };
}

interface Pit {
  readonly footX: number;
  readonly footY: number;
  readonly reachX: number;
  readonly reachY: number;
}

/** The hand comes up behind the front lip, a little left of the middle. */
function drawHand(
  pixels: Uint8Array,
  width: number,
  { footX, footY, reachX, reachY }: Pit,
  size: number,
  closed: boolean,
): void {
  // far away a hand would be a few loose dots
  if (size < 0.6) return;
  const hand = size > 0.8 ? LARGE_HAND : SMALL_HAND;
  const drawing = hand.filter((_, row) => !closed || !BENT.includes(row));
  const left = footX - Math.round(reachX * 0.58);
  const top = footY + Math.ceil(reachY) + 1 - drawing.length;
  drawing.forEach((line, row) => {
    for (let column = 0; column < line.length; column++) {
      const tone = LETTERS[line[column]!];
      if (tone) pixels[(top + row) * width + left + column] = tone;
    }
  });
}

/** The drawings: first with the hand open, then closed, each for every size. */
export const GRAVES: readonly (readonly SpriteFrame[])[] = [false, true].map((closed) =>
  FAR_STEPS.map((size) => drawGrave(size, closed)),
);
