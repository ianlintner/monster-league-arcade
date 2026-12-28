/**
 * The two masts beyond the far end. They stand so far away that they keep their place left and
 * right of the score, wherever the ball is, and their light falls toward the field in the era's
 * see-through dots.
 */
import {
  DITHER,
  FAR_STEPS,
  colourTable,
  type Backdrop,
  type PropArt,
  type SpriteFrame,
  type LightShape,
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
  for (const side of SIDES) {
    const { x, y, step } = footOf(scene, side, w);
    const lamps = Math.round(y - LAMPS * FAR_STEPS[step]!);
    // A beam that comes from nowhere looks like dirt, so it lights up together with its lamp.
    if (lamps <= 0) continue;
    scene.picture.light(glow(side, step), x, lamps, GLOW);
    scene.picture.light(beam(side, step, Math.min(lamps, FULL_LIGHT)), x, lamps, HAZE);
  }
}

/** Light is worked out once for every size, and then only laid over the picture. */
const worked = new Map<string, LightShape>();
function once(key: string, make: () => LightShape): LightShape {
  const known = worked.get(key);
  if (known) return known;
  const made = make();
  worked.set(key, made);
  return made;
}

/** The dots hang on the mast, so they do not swim when the camera moves. */
const dots = (x: number, y: number): number => DITHER[(y & 3) * 4 + (x & 3)]!;

/** The beam of a lamp that is `below` the top edge, from the middle of the lamp. */
function beam(side: number, step: number, below: number): LightShape {
  return once(`beam ${side} ${step} ${below}`, () => {
    const size = FAR_STEPS[step]!;
    const power = (1.5 * below) / FULL_LIGHT;
    const height = Math.round(BEAM.fall * size);
    const reach = Math.ceil((BEAM.lean + BEAM.to) * size);
    const width = reach * 2 + 1;
    const marks = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      const t = y / height;
      const middle = -side * BEAM.lean * size * t;
      const half = (BEAM.from + (BEAM.to - BEAM.from) * t) * size;
      for (let x = Math.ceil(middle - half); x <= Math.floor(middle + half); x++) {
        const light = power * (1 - t) ** 1.5 * (1 - Math.abs((x - middle) / half) ** 1.5);
        const seen = light + (dots(x, y) - 0.5) * FRAY;
        marks[y * width + x + reach] = seen > BRIGHT ? 2 : seen > FAINT ? 1 : 0;
      }
    }
    return { left: -reach, top: 0, width, height, marks };
  });
}

/** The air around the lamps glows; the lamps themselves are as bright as can be. */
function glow(side: number, step: number): LightShape {
  return once(`glow ${side} ${step}`, () => {
    const size = FAR_STEPS[step]!;
    const [wide, tall] = [PANEL.across * size, PANEL.up * size];
    const [right, down] = [Math.ceil(wide + SHINE.far), Math.ceil(tall + SHINE.far)];
    const [width, height] = [right * 2 + 1, down * 2 + 1];
    const marks = new Uint8Array(width * height);
    for (let y = -down; y <= down; y++) {
      for (let x = -right; x <= right; x++) {
        // the glow has the shape of the lamps, turned as they are, with round corners
        const [dx, dy] = [Math.abs(x) - wide + 4, Math.abs(y + side * x * TILT) - tall + 4];
        const away = Math.hypot(Math.max(0, dx), Math.max(0, dy)) - 4;
        if (away <= 0) continue;
        const near = away < SHINE.near;
        if (!near && away + dots(x, y) * 3 >= SHINE.far) continue;
        marks[(y + down) * width + x + right] = near ? 1 : 2;
      }
    }
    return { left: -right, top: -down, width, height, marks };
  });
}
