/**
 * The two masts beyond the far end. They stand so far away that they keep their place left and
 * right of the score, wherever the ball is, and their light falls toward the field in the era's
 * see-through dots.
 */
import {
  DITHER,
  FAR_STEPS,
  colourTable,
  tableIndex,
  type Backdrop,
  type PropArt,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';

/** The light in two strengths. Only where it ends do dots mix with the dark. */
const HAZE = [
  colourTable((r, g, b) => [r + 1, g, b + 1]),
  colourTable((r, g, b) => [r + 1.6, g + 1, b + 1]),
];
/** The warm glow right around the lamps, near and far. */
const GLOW = [
  colourTable((r, g, b) => [Math.max(r, 5), Math.max(g, 3), Math.max(b, 1.4)]),
  colourTable((r, g, b) => [Math.max(r + 0.4, 3), Math.max(g, 1), Math.min(b, 2)]),
];
/** Half the size of the lamps at full size, and how far they glow, in pixels. */
const PANEL = { across: 34, up: 19 };
const SHINE = { near: 1.6, far: 6.5 };
/** The lamps look down to the field: their inner side hangs lower, by so much of their width. */
const TILT = 0.24;
/** The rows of the drawing that turn; below them is the pole. */
const HEAD = 46;
/** Where they stand: a share of the picture's width from its middle, moving a little with it. */
const ASIDE = 0.36;
const DRIFT = 1.2;
/** Middle of the lamps, in pixels above the foot of the mast, at full size. */
export const LAMPS = 97;
/** A beam: how far it falls and leans inward, half its width at the lamps and at its end. */
const BEAM = { fall: 150, lean: 118, from: 25, to: 58 };
/** From which strength on the light is seen, and seen in full; and how wide its frayed edge is. */
const FAINT = 0.34;
const BRIGHT = 1.02;
const FRAY = 0.42;
/** A lamp this many rows below the top edge shines in full. Above the edge it has no beam. */
const FULL_LIGHT = 9;

const SIDES = [-1, 1] as const;

/** The foot of a mast at `w`, on the line where the night begins. */
function footOf({ view, camera, sizeAt }: Backdrop, side: number, w: number) {
  const y = Math.round(view.rowOf(w - camera.w));
  const x = Math.round(view.width * (0.5 + side * ASIDE) - camera.u * DRIFT);
  // one size larger than the trees around them: they are the tallest things there are
  return { x, y, step: Math.max(0, sizeAt(y) - 1) };
}

/** The left mast with its lamps turned toward the field, for every size. */
const turned: SpriteFrame[] = [];
function leaning(frame: SpriteFrame, step: number): SpriteFrame {
  const known = turned[step];
  if (known) return known;
  const { width, footX, footY } = frame;
  const head = Math.round(HEAD * FAR_STEPS[step]!);
  const room = Math.ceil((width / 2) * TILT);
  const height = frame.height + room;
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < frame.height; y++) {
    for (let x = 0; x < width; x++) {
      const colour = frame.pixels[y * width + x]!;
      const down = y < head ? Math.round((x - width / 2) * TILT) : 0;
      if (colour) pixels[(y + room + down) * width + x] = colour;
    }
  }
  return (turned[step] = { width, height, footX, footY: footY + room, pixels });
}

/** The masts themselves: behind everything else at the far end. */
export function drawMasts(scene: Backdrop, art: PropArt, w: number): void {
  for (const side of SIDES) {
    const { x, y, step } = footOf(scene, side, w);
    if (y < 0) continue;
    scene.picture.sprite(leaning(art.sizes[step]!, step), x, y, art.kit.bands[2]!, side > 0);
  }
}

/** Their light: in front of everything else at the far end, behind the players. */
export function drawBeams(scene: Backdrop, w: number): void {
  const { picture, view } = scene;
  for (const side of SIDES) {
    const foot = footOf(scene, side, w);
    const size = FAR_STEPS[foot.step]!;
    const y0 = Math.round(foot.y - LAMPS * size);
    // A beam that comes from nowhere looks like dirt, so it lights up together with its lamp.
    const power = 1.5 * Math.min(1, y0 / FULL_LIGHT);
    if (power <= 0) continue;
    glow(scene, side, foot.x, y0, size);
    const fall = Math.round(BEAM.fall * size);
    for (let row = 0; row < Math.min(fall, view.height - y0); row++) {
      const t = row / fall;
      const middle = foot.x - side * BEAM.lean * size * t;
      const half = (BEAM.from + (BEAM.to - BEAM.from) * t) * size;
      const line = (y0 + row) * view.width;
      const from = Math.max(0, Math.ceil(middle - half));
      const to = Math.min(view.width - 1, Math.floor(middle + half));
      for (let x = from; x <= to; x++) {
        const light = power * (1 - t) ** 1.5 * (1 - Math.abs((x - middle) / half) ** 1.5);
        // The dots hang on the mast, so they do not swim when the camera moves.
        const fray = (DITHER[(row & 3) * 4 + ((x - foot.x) & 3)]! - 0.5) * FRAY;
        const table = HAZE[light + fray > BRIGHT ? 1 : light + fray > FAINT ? 0 : -1];
        if (table) picture.pixels[line + x] = table[tableIndex(picture.pixels[line + x]!)]!;
      }
    }
  }
}

/** The air around the lamps glows; the lamps themselves are as bright as can be. */
function glow(
  { picture, view }: Backdrop,
  side: number,
  x0: number,
  y0: number,
  size: number,
): void {
  const [wide, tall] = [PANEL.across * size, PANEL.up * size];
  for (let y = Math.max(0, Math.floor(y0 - tall - SHINE.far)); y < y0 + tall + SHINE.far; y++) {
    for (let x = Math.floor(x0 - wide - SHINE.far); x < x0 + wide + SHINE.far; x++) {
      if (x < 0 || x >= view.width) continue;
      // the glow has the shape of the lamps, turned as they are, with round corners
      const row = y - y0 + side * (x - x0) * TILT;
      const [dx, dy] = [Math.abs(x - x0) - wide + 4, Math.abs(row) - tall + 4];
      const away = Math.hypot(Math.max(0, dx), Math.max(0, dy)) - 4;
      if (away <= 0) continue;
      const fray = DITHER[(y & 3) * 4 + ((x - x0) & 3)]!;
      const table = away < SHINE.near ? GLOW[0] : away + fray * 3 < SHINE.far ? GLOW[1] : undefined;
      const at = y * view.width + x;
      if (table) picture.pixels[at] = table[tableIndex(picture.pixels[at]!)]!;
    }
  }
}
