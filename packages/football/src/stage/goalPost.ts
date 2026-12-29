/**
 * The goalpost behind the far end zone, drawn by code in every size. It is made of bones, with a skull
 * under the bar and old webs in its corners, and it lights up when a kick has gone through.
 */
import {
  FAR_STEPS,
  drawnFrame,
  makeKit,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import type { Posts } from './kick';

/** Gold, as everywhere, but somebody made it of bones. */
const KIT = makeKit([
  0x240000, 0x924900, 0xb66d00, 0xffb600, 0xffdb6d, 0x6d2424, 0x922424, 0xb64949, 0xff6d24,
  0x6d6d92,
]);
/** The same with light in every bone. */
const SHINING = makeKit([
  0x922400, 0xffb600, 0xffdb24, 0xffff6d, 0xffffdb, 0x922424, 0xdb4924, 0xff6d49, 0xffb649,
  0xffdb92,
]);
const [EDGE, DARK, SHADE, BONE, LIGHT, PAD_DARK, PAD, PAD_LIGHT, RIBBON, THREAD] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
] as const;

/** Sizes in pixels where the action rests: ground to crossbar, bar to top, half the bar. */
const RISE = 32;
const TOWER = 80;
const REACH = 34;
/** Yards from the near back line to the far goal. */
export const GOAL_W = 120.9;

/** The goal in yards, where the action rests at so many pixels a yard: a kick has to look right. */
export const postsAt = (scale: number): Posts => ({
  w: GOAL_W,
  bar: RISE / scale,
  top: (RISE + TOWER) / scale,
  half: REACH / scale,
});

const SKULL = [
  '..eeeeeeeee..',
  '.eLLLLBBBBSe.',
  'eLLLBBBBBBBSe',
  'eLBBBBBBBBBSe',
  'eLBeeeBeeeBSe',
  'eBeeeeBeeeeSe',
  'eBBeeBBBeeBSe',
  '.eBBBBeBBBSe.',
  '..eBBeeeBSe..',
  '..eBeBeBeSe..',
  '...eBeBeBe...',
  '....eeeee....',
];
const skull = drawnFrame(SKULL, { e: EDGE, L: LIGHT, B: BONE, S: SHADE });

type Point = readonly [x: number, y: number];

class Sheet {
  readonly pixels: Uint8Array;
  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.pixels = new Uint8Array(width * height);
  }

  box(x: number, y: number, width: number, height: number, colour: number): void {
    for (let row = Math.max(0, y); row < Math.min(this.height, y + height); row++) {
      for (let column = Math.max(0, x); column < Math.min(this.width, x + width); column++) {
        this.pixels[row * this.width + column] = colour;
      }
    }
  }

  /** A long bone, upright or lying: light from the top left, cracks here and there. */
  bone(x: number, y: number, length: number, thick: number, lying: boolean): void {
    const put = (along: number, across: number, colour: number, long = 1): void =>
      lying
        ? this.box(x + along, y + across, long, 1, colour)
        : this.box(x + across, y + along, 1, long, colour);
    put(0, -1, EDGE, length);
    put(0, thick, EDGE, length);
    for (let i = 0; i < thick; i++) {
      put(0, i, i === 0 ? LIGHT : i === thick - 1 ? SHADE : BONE, length);
    }
    for (let at = 7; at < length - 4; at += 11) put(at, (at >> 1) % thick, DARK, 2);
  }

  /** The knob at the end of a bone. */
  knob(x: number, y: number, reach: number): void {
    this.box(x - reach, y - reach + 1, reach * 2 + 1, reach * 2 - 1, EDGE);
    this.box(x - reach + 1, y - reach, reach * 2 - 1, reach * 2 + 1, EDGE);
    this.box(x - reach + 1, y - reach + 1, reach * 2 - 1, reach * 2 - 1, BONE);
    this.box(x - reach + 1, y - reach + 1, reach, 1, LIGHT);
  }

  /** A thread of the web from one point to another. */
  thread([x0, y0]: Point, [x1, y1]: Point): void {
    const steps = Math.max(1, Math.round(Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0))));
    for (let i = 0; i <= steps; i++) {
      const [x, y] = [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * i) / steps];
      this.box(Math.round(x), Math.round(y), 1, 1, THREAD);
    }
  }

  stamp(frame: SpriteFrame, x: number, y: number): void {
    frame.pixels.forEach((colour, at) => {
      if (colour) this.box(x + (at % frame.width), y + Math.floor(at / frame.width), 1, 1, colour);
    });
  }
}

/** An old web in the corner of post and bar: threads from bone to bone, and those that hang between. */
function spin(sheet: Sheet, x: number, y: number, inward: number, reach: number): void {
  const at = (along: number, up: number): Point => [x + inward * along * reach, y - up * reach];
  sheet.thread(at(0, 0), at(0.62, 0.62));
  for (const far of [0.45, 0.75, 1]) {
    // every piece hangs a little into the corner
    const sag = at(far * 0.52, far * 0.52);
    sheet.thread(at(far, 0), sag);
    sheet.thread(sag, at(0, far));
  }
}

function drawPost(size: number): SpriteFrame {
  const of = (length: number): number => Math.round(length * size);
  const [rise, tower, reach] = [of(RISE), of(TOWER), of(REACH)];
  const near = size > 0.6;
  const thick = size > 0.8 ? 4 : near ? 3 : size > 0.45 ? 2 : 1;
  const knob = near ? 3 : 1;
  const sheet = new Sheet(reach * 2 + 22, rise + tower + 8);
  const middle = sheet.width >> 1;
  const foot = sheet.height - 1;
  const bar = foot - rise;
  // A padded foot, so nobody gets hurt who runs into it. As if.
  sheet.bone(middle - (thick >> 1), bar, rise, thick, false);
  const [wide, tall] = [of(13), of(25)];
  sheet.box(middle - (wide >> 1), foot - tall, wide, tall + 1, EDGE);
  sheet.box(middle - (wide >> 1) + 1, foot - tall + 1, wide - 2, tall - 1, PAD);
  sheet.box(middle - (wide >> 1) + 1, foot - tall + 1, 2, tall - 1, PAD_LIGHT);
  sheet.box(middle + (wide >> 1) - 2, foot - tall + 1, 2, tall - 1, PAD_DARK);
  for (const side of [-1, 1]) {
    const x = middle + side * reach;
    sheet.bone(x - (thick >> 1), bar - tower, tower, thick, false);
    sheet.knob(x, bar - tower, knob);
    // Ribbons show the kicker the wind; from far away only the posts matter.
    if (!near) continue;
    sheet.box(x + 4, bar - tower - 1, of(8), 2, RIBBON);
    sheet.box(x + 5, bar - tower + 1, of(5), 1, PAD);
  }
  if (near) for (const side of [-1, 1]) spin(sheet, middle + side * reach, bar, -side, of(15));
  sheet.bone(middle - reach, bar - (thick >> 1), reach * 2, thick, true);
  for (const side of [-1, 1]) sheet.knob(middle + side * reach, bar, knob);
  // the skull sits below the bar, where no ball passes
  if (near) sheet.stamp(skull, middle - (skull.width >> 1), bar + thick - 1);
  return {
    width: sheet.width,
    height: sheet.height,
    footX: middle,
    footY: foot,
    pixels: sheet.pixels,
  };
}

/** The goalpost, standing on the back line at `w`. It shines for as long as `shines` says so. */
export function goalPost(w: number, shines: () => boolean = () => false): Upright {
  const drawings = FAR_STEPS.map((size) => ({ frame: drawPost(size), flip: false }));
  return {
    u: 0,
    w,
    get kit() {
      return shines() ? SHINING : KIT;
    },
    shadow: 'spot',
    spotReach: 0.1,
    bright: true,
    drawing: (size) => drawings[size]!,
  };
}
