/**
 * The two masts beyond the far end. They stand behind the hills, so only their upper part shows,
 * and their light falls toward the field in the era's see-through dots.
 */
import {
  DITHER,
  SIZE_STEPS,
  colourTable,
  tableIndex,
  type Backdrop,
  type PropArt,
} from '@monster-league/shared-core/stage';

/** Where a mast stands on the horizon. */
interface Mast {
  readonly u: number;
  readonly w: number;
}

/** The light in two strengths; between them, and between the weaker one and none, dots mix. */
const HAZE = [1, 2].map((n) => colourTable((r, g, b) => [r + n, g + n * 0.8, b + n * 0.5]));
/** How much of a mast shows above the hills. */
const SHOWN = 0.5;
/** Middle of the lamps, in pixels from where the mast meets the hill, at full size. */
const LAMPS = { height: 30, inward: 0 };
/** A beam: how far it falls and leans inward, half its width at the lamps and at its end. */
const BEAM = { fall: 124, lean: 104, from: 27, to: 50 };
/** A lamp this many rows below the top edge shines in full. Above the edge it has no beam. */
const FULL_LIGHT = 26;

function footOf({ view, camera, sizeAt }: Backdrop, { u, w }: Mast) {
  const foot = view.project(u, w, camera);
  return { ...foot, step: sizeAt(foot.y), inward: -Math.sign(u) };
}

/** The masts themselves: behind everything else at the far end. */
export function drawMasts(scene: Backdrop, art: PropArt, masts: readonly Mast[]): void {
  for (const mast of masts) {
    const { x, y, step, inward } = footOf(scene, mast);
    if (y < 0) continue;
    const whole = art.sizes[step]!;
    const height = Math.round(whole.height * SHOWN);
    const shown = { ...whole, height, footY: height - 1 };
    scene.picture.sprite(shown, x, y, art.kit.bands[2]!, inward < 0);
  }
}

/** Their light: in front of everything else at the far end, behind the players. */
export function drawBeams(scene: Backdrop, masts: readonly Mast[]): void {
  const { picture, view } = scene;
  for (const mast of masts) {
    const foot = footOf(scene, mast);
    const size = SIZE_STEPS[foot.step]!;
    const x0 = foot.x + foot.inward * LAMPS.inward * size;
    const y0 = Math.round(foot.y - LAMPS.height * size);
    // A beam that comes from nowhere looks like dirt, so it lights up together with its lamp.
    const power = 1.5 * Math.min(1, y0 / FULL_LIGHT);
    if (power <= 0) continue;
    const fall = Math.round(BEAM.fall * size);
    for (let row = 0; row < Math.min(fall, view.height - y0); row++) {
      const t = row / fall;
      const middle = x0 + foot.inward * BEAM.lean * size * t;
      const half = (BEAM.from + (BEAM.to - BEAM.from) * t) * size;
      const line = (y0 + row) * view.width;
      const from = Math.max(0, Math.ceil(middle - half));
      const to = Math.min(view.width - 1, Math.floor(middle + half));
      for (let x = from; x <= to; x++) {
        const light = power * (1 - t) ** 1.5 * (1 - Math.abs((x - middle) / half) ** 1.5);
        // A few lone dots at the thin end would look like dirt.
        if (light < 0.24) continue;
        // The dots hang on the mast, so they do not swim when the camera moves.
        const strength = Math.floor(light + 1 - DITHER[(row & 3) * 4 + ((x - foot.x) & 3)]!);
        const table = HAZE[strength - 1];
        if (table) picture.pixels[line + x] = table[tableIndex(picture.pixels[line + x]!)]!;
      }
    }
  }
}
