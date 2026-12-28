/**
 * The two nets, drawn by code in the four sizes: the far one from the front, our own from behind.
 * The posts stand exactly where the engine has them; the netting lets everything show through.
 */
import {
  SIZE_STEPS,
  makeKit,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import { RINK } from '../sim/types';
import { FAR_GOAL, NEAR_GOAL } from './rinkShape';

const KIT = makeKit([0x240024, 0xb60024, 0xff4949, 0xffb6b6, 0xffffff, 0xb6b6db, 0x49496d]);
const [EDGE, RED, BRIGHT, GLOSS, CORD, CORD_DIM, DARK] = [1, 2, 3, 4, 5, 6, 7] as const;

/** Pixels per foot where the action rests, and the size of the net in feet. */
const SCALE = 5.45;
const DEPTH_SCALE = 2.45;
const HEIGHT = 4.9;
const DEEP = 3.2;

class Canvas {
  readonly pixels: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.pixels = new Uint8Array(width * height);
  }

  set(x: number, y: number, colour: number): void {
    if (x >= 0 && y >= 0 && x < this.width && y < this.height) {
      this.pixels[y * this.width + x] = colour;
    }
  }

  /** A tube with a dark edge around it and light on its upper left. */
  tube(x: number, y: number, width: number, height: number): void {
    for (let row = -1; row <= height; row++) {
      for (let column = -1; column <= width; column++) {
        const rim = row < 0 || column < 0 || row === height || column === width;
        const upright = height > width;
        const first = upright ? column === 0 : row === 0;
        const spark = first && (upright ? row % 7 === 2 : column % 9 === 3);
        this.set(x + column, y + row, rim ? EDGE : spark ? GLOSS : first ? BRIGHT : RED);
      }
    }
  }

  /** Netting between two lines, `left` and `right` edge given for every row. */
  net(top: number, bottom: number, edges: (row: number) => [number, number], colour: number): void {
    for (let y = top; y <= bottom; y++) {
      const [left, right] = edges(y);
      for (let x = Math.round(left); x <= Math.round(right); x++) {
        if ((x + y) % 6 === 0 || (x - y + 600) % 6 === 0) this.set(x, y, colour);
      }
    }
  }
}

/** The far net from the front: mouth toward the camera. */
function frontNet(size: number): SpriteFrame {
  const scale = SCALE * size;
  const half = Math.round((RINK.netHalfWidth + 0.35) * scale);
  const tall = Math.round(HEIGHT * scale);
  const back = Math.max(3, Math.round(DEEP * DEPTH_SCALE * size));
  const inset = Math.round(half * 0.16);
  const post = size > 0.8 ? 2 : 1;
  const canvas = new Canvas(half * 2 + post * 2 + 6, tall + 4);
  const middle = canvas.width >> 1;
  const foot = canvas.height - 2;
  // The dark inside first, then the cords over it.
  for (let y = foot - tall + 2; y < foot; y++) {
    for (let x = middle - half; x <= middle + half; x++) {
      if (y < foot - back) canvas.set(x, y, (x + y) % 2 === 0 ? DARK : EDGE);
    }
  }
  canvas.net(
    foot - tall + 2,
    foot - back,
    () => [middle - half + inset, middle + half - inset],
    CORD,
  );
  for (let y = foot - back; y < foot; y++) {
    const t = (y - foot + back) / back;
    for (const side of [-1, 1]) {
      const x = Math.round(middle + side * (half - inset * (1 - t)));
      canvas.set(x, y, CORD_DIM);
      if (y % 2 === 0) canvas.set(x - side * 2, y, CORD_DIM);
    }
  }
  for (let x = middle - half + inset; x <= middle + half - inset; x++) {
    canvas.set(x, foot - back, CORD_DIM);
  }
  canvas.tube(middle - half - post, foot - tall, post, tall);
  canvas.tube(middle + half, foot - tall, post, tall);
  canvas.tube(middle - half - post, foot - tall - 1, half * 2 + post * 2, post);
  return frame(canvas, middle, foot);
}

/** Our own net from behind: the netting slopes toward the camera, the red frame stands beyond. */
function backNet(size: number): SpriteFrame {
  const scale = SCALE * size;
  const half = Math.round((RINK.netHalfWidth + 0.35) * scale);
  const tall = Math.round(HEIGHT * scale);
  const back = Math.max(4, Math.round(DEEP * DEPTH_SCALE * size * 1.1));
  const inset = Math.round(half * 0.12);
  const post = size > 0.8 ? 2 : 1;
  const canvas = new Canvas(half * 2 + post * 2 + 6, tall + back + 5);
  const middle = canvas.width >> 1;
  const foot = canvas.height - 2;
  const crossbar = foot - back - tall;
  canvas.tube(middle - half - post, crossbar, post, tall);
  canvas.tube(middle + half, crossbar, post, tall);
  const edges = (y: number): [number, number] => {
    const t = Math.min(1, (y - crossbar) / (foot - crossbar));
    const reach = half - inset * t;
    return [middle - reach, middle + reach];
  };
  canvas.net(crossbar + 2, foot - 1, edges, CORD);
  // The shelf on top of the net and the bar on the ice.
  const shelf = crossbar + Math.round(back * 0.55);
  for (let x = middle - half; x <= middle + half; x++) canvas.set(x, shelf, CORD_DIM);
  for (let y = shelf; y < foot; y++) {
    const [left, right] = edges(y);
    canvas.set(Math.round(left), y, CORD_DIM);
    canvas.set(Math.round(right), y, CORD_DIM);
  }
  canvas.tube(middle - half - post, crossbar - 1, half * 2 + post * 2, post);
  canvas.tube(middle - half + inset, foot - 1, (half - inset) * 2, 1);
  return frame(canvas, middle, foot);
}

const frame = (canvas: Canvas, footX: number, footY: number): SpriteFrame => ({
  width: canvas.width,
  height: canvas.height,
  footX,
  footY,
  pixels: canvas.pixels,
});

function net(w: number, draw: (size: number) => SpriteFrame): Upright {
  const drawings = SIZE_STEPS.map((size) => ({ frame: draw(size), flip: false }));
  return { u: 0, w, kit: KIT, bright: true, shadow: 'none', drawing: (size) => drawings[size]! };
}

/** Both nets, standing on their goal lines. Ours is drawn from its back edge. */
export const goals = (): Upright[] => [
  net(FAR_GOAL + 0.4, frontNet),
  net(NEAR_GOAL - DEEP, backNet),
];
