/** The boards around the rink: oak planks on a brass kick plate, with glass in iron frames on top. */
import {
  BAND_TABLES,
  colourTable,
  tableIndex,
  toPicture,
  wallAlong,
  type Backdrop,
  type WallPoint,
} from '@monster-league/shared-core/stage';

/** Heights in feet, a little larger than life, like the players. */
const KICK = 0.85;
const WOOD = 3.1;
const RAIL = 0.5;
const GLASS = 4.4;
const HEIGHT = KICK + WOOD + RAIL + GLASS;
const PLANK = 1.5;
const PANE = 7;

const lit = (rgb: number): number[] => BAND_TABLES.map((band) => band[tableIndex(toPicture(rgb))]!);
/** For each kind of plank: its colour and its grain, in the four lights. */
const PLANKS = [
  { face: lit(0x924924), grain: lit(0x6d2424) },
  { face: lit(0xb66d49), grain: lit(0x924924) },
  { face: lit(0x924949), grain: lit(0x6d2424) },
  { face: lit(0xb66d24), grain: lit(0x924924) },
];
const SEAM = lit(0x492424);
const RAIL_TOP = lit(0xdb9249);
const RAIL_SIDE = lit(0x6d4924);
const BRASS = [lit(0xffdb6d), lit(0xdb9224), lit(0x924900)];
const FRAME = lit(0x9292b6);
const RIM = lit(0xdbdbff);
const EDGE = toPicture(0x240024);

/** What stands behind the glass, seen through it, and where the glass mirrors a light. */
const THROUGH = colourTable((r, g, b) => [r * 0.66 + 0.5, g * 0.66 + 1.1, b * 0.6 + 2.1]);
const GLARE = colourTable((r, g, b) => [r * 0.5 + 2.2, g * 0.5 + 2.8, b * 0.45 + 3.6]);

/** A stretch of boards with the light that falls on each point of it. */
export interface BoardPath {
  readonly points: readonly WallPoint[];
  readonly bands: Uint8Array;
}

/** The boards whose inner side can be seen: both sides and the far end. */
export function drawBoards(
  { picture, view, camera }: Backdrop,
  { points, bands }: BoardPath,
): void {
  const { pixels, width, height } = picture;
  let lastPlank = NaN;
  let lastPane = NaN;
  wallAlong(view, camera, points, HEIGHT, ({ x, y, w: along, scale }, point) => {
    const band = bands[point]!;
    const plank = Math.floor(along / PLANK);
    const pane = Math.floor(along / PANE);
    const seam = plank !== lastPlank;
    const post = pane !== lastPane;
    lastPlank = plank;
    lastPane = pane;
    const wood = PLANKS[Math.imul(plank, 0x9e3779b1) >>> 30]!;

    const kick = Math.max(2, Math.round(KICK * scale));
    const boards = y - kick - Math.round(WOOD * scale);
    const rail = boards - Math.max(2, Math.round(RAIL * scale));
    const top = rail - Math.round(GLASS * scale);
    const put = (row: number, colour: number): void => {
      if (row >= 0 && row < height) pixels[row * width + x] = colour;
    };
    for (let row = Math.max(0, top); row < Math.min(height, rail); row++) {
      const at = row * width + x;
      if (row === top) pixels[at] = RIM[band]!;
      else if (post) pixels[at] = FRAME[band]!;
      else {
        // Light slides over the panes in slanted bars.
        const slant = (along * 3.1 + (row - top) * 0.9) % 23;
        pixels[at] = (slant < 2.4 || (slant > 4 && slant < 5) ? GLARE : THROUGH)[
          tableIndex(pixels[at]!)
        ]!;
      }
    }
    put(rail, RAIL_TOP[band]!);
    for (let row = rail + 1; row < boards; row++) put(row, RAIL_SIDE[band]!);
    for (let row = boards; row < y - kick; row++) {
      const depth = row - boards;
      const nail = !seam && depth % 9 === 3 && (Math.floor(along * 2) & 3) === 1;
      put(row, seam || depth === 0 ? SEAM[band]! : nail ? wood.grain[band]! : wood.face[band]!);
    }
    for (let row = y - kick; row < y; row++) {
      const part = row === y - kick ? 0 : row === y - 1 ? 2 : 1;
      put(row, BRASS[part]![band]!);
    }
    put(y, EDGE);
  });
}

/**
 * The boards between the camera and the ice are cut away: only their brass edge shows, so they
 * never hide the puck.
 */
export function drawCutBoards({ picture, view, camera }: Backdrop, { points }: BoardPath): void {
  wallAlong(view, camera, points, 1, ({ x, y }) => {
    picture.dot(x, y, EDGE);
    picture.box(x, y + 1, 1, 1, BRASS[0]![2]!);
    picture.box(x, y + 2, 1, 2, BRASS[1]![2]!);
    picture.box(x, y + 4, 1, 1, BRASS[2]![2]!);
    picture.box(x, y + 5, 1, 4, PLANKS[0]!.grain[1]!);
    picture.box(x, y + 9, 1, 1, EDGE);
  });
}
