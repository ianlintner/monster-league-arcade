/** The goalpost behind the far end zone, made of bones and drawn by code in the four sizes. */
import {
  SIZE_STEPS,
  drawnFrame,
  makeKit,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';

const KIT = makeKit([
  0x240024, 0x6d4949, 0xb69292, 0xdbdbb6, 0xffffdb, 0x6d2424, 0x922424, 0xb64949, 0xff6d24,
]);
const [EDGE, DARK, SHADE, BONE, LIGHT, PAD_DARK, PAD, PAD_LIGHT, RIBBON] = [
  1, 2, 3, 4, 5, 6, 7, 8, 9,
] as const;

/** Sizes in pixels where the action rests: ground to crossbar, bar to top, half the bar. */
const RISE = 40;
const TOWER = 56;
const REACH = 38;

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

  stamp(frame: SpriteFrame, x: number, y: number): void {
    frame.pixels.forEach((colour, at) => {
      if (colour) this.box(x + (at % frame.width), y + Math.floor(at / frame.width), 1, 1, colour);
    });
  }
}

function drawPost(size: number): SpriteFrame {
  const of = (length: number): number => Math.round(length * size);
  const [rise, tower, reach] = [of(RISE), of(TOWER), of(REACH)];
  const thick = size > 0.8 ? 4 : 3;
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
    sheet.knob(x, bar - tower, 3);
    // Ribbons show the kicker the wind.
    sheet.box(x + 4, bar - tower - 1, of(8), 2, RIBBON);
    sheet.box(x + 5, bar - tower + 1, of(5), 1, PAD);
  }
  sheet.bone(middle - reach, bar - (thick >> 1), reach * 2, thick, true);
  for (const side of [-1, 1]) sheet.knob(middle + side * reach, bar, 3);
  sheet.stamp(skull, middle - (skull.width >> 1), bar - (skull.height >> 1));
  return {
    width: sheet.width,
    height: sheet.height,
    footX: middle,
    footY: foot,
    pixels: sheet.pixels,
  };
}

/** The goalpost, standing on the back line at `w`. */
export function goalPost(w: number): Upright {
  const drawings = SIZE_STEPS.map((size) => ({ frame: drawPost(size), flip: false }));
  return {
    u: 0,
    w,
    kit: KIT,
    shadow: 'spot',
    spotReach: 0.1,
    bright: true,
    drawing: (size) => drawings[size]!,
  };
}
