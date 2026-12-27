/**
 * The castle wall behind the far net, painted once into a strip: rough stone blocks, pillars,
 * pointed arches with statues and torn banners. Only the torches on it move.
 */
import {
  BAND_TABLES,
  Picture,
  randomSource,
  tableIndex,
  toPicture,
  type Backdrop,
  type PropBox,
} from '@monster-league/shared-core/stage';
import { LENGTH } from './rinkShape';

const WIDTH = 1100;
const HEIGHT = 132;
/** The wall stands this many feet behind the boards. */
const BEHIND = 9;
/** Pixels per foot on the wall. It is far away: one size, so it never breathes while scrolling. */
const SCALE = 4.45;

const STONE = [0x242449, 0x49496d, 0x49246d, 0x494949].map(toPicture);
const LIT = toPicture(0x6d6d92);
const MORTAR = toPicture(0x240024);

/** What hangs and stands along the wall, in pixels from its middle; both sides are the same. */
const FITTINGS = [
  { name: 'banner', x: 34, up: 40 },
  { name: 'pillar', x: 66, up: 0 },
  { name: 'arch', x: 112, up: 4 },
  { name: 'statue', x: 112, up: 22 },
  { name: 'pillar', x: 158, up: 0 },
  { name: 'banner', x: 190, up: 36 },
  { name: 'pillar', x: 222, up: 0 },
  { name: 'arch', x: 268, up: 4 },
  { name: 'statue', x: 268, up: 22 },
  { name: 'pillar', x: 314, up: 0 },
  { name: 'banner', x: 346, up: 36 },
  { name: 'pillar', x: 378, up: 0 },
  { name: 'arch', x: 424, up: 4 },
] as const;
const TORCHES = [66, 158, 222, 314];

function paintWall(art: PropBox): Picture {
  const wall = new Picture(WIDTH, HEIGHT);
  const random = randomSource(4);
  wall.pixels.fill(MORTAR);
  for (let y = HEIGHT - 8, course = 0; y > -8; y -= 8, course++) {
    for (let x = -(course % 2) * 8; x < WIDTH;) {
      const wide = 13 + Math.floor(random() * 7);
      const stone = STONE[Math.floor(random() ** 1.6 * STONE.length)]!;
      wall.box(x, y, wide, 7, stone);
      wall.box(x, y, wide - 1, 1, random() < 0.55 ? LIT : stone);
      if (random() < 0.3) wall.box(x + 3 + Math.floor(random() * 6), y + 3, 3, 1, MORTAR);
      x += wide + 1;
    }
  }
  // Higher up the wall disappears in the dark.
  const [night, dusk] = [BAND_TABLES[0]!, BAND_TABLES[1]!];
  for (let at = 0; at < wall.pixels.length; at++) {
    const y = Math.floor(at / WIDTH);
    const x = at % WIDTH;
    const dark = y < 34 ? 2 : y < 40 ? 1 + ((x + y) & 1) : y < 74 ? 1 : y < 80 ? (x + y) & 1 : 0;
    if (dark > 0) wall.pixels[at] = (dark > 1 ? night : dusk)[tableIndex(wall.pixels[at]!)]!;
  }
  for (const { name, x, up } of FITTINGS) {
    const { sizes, kit } = art.get(name)!;
    const band = name === 'banner' ? 2 : name === 'statue' ? 2 : 1;
    for (const side of [-1, 1]) {
      wall.sprite(sizes[0]!, WIDTH / 2 + side * x, HEIGHT - 1 - up, kit.bands[band]!, side > 0);
    }
  }
  for (const x of TORCHES) {
    for (const side of [-1, 1]) wall.glow(WIDTH / 2 + side * x, HEIGHT - 62, 27, 25);
  }
  return wall;
}

export class CastleWall {
  private readonly art: PropBox;
  /** Painted while the match loads, so the first look at the far end costs nothing. */
  private readonly strip: Picture;

  constructor(art: PropBox) {
    this.art = art;
    this.strip = paintWall(art);
  }

  draw({ picture, view, camera, time }: Backdrop): void {
    const foot = Math.round(view.rowOf(LENGTH + BEHIND - camera.w));
    if (foot <= 0) return;
    const middle = Math.round(view.width / 2 - camera.u * SCALE);
    const left = Math.max(0, Math.min(WIDTH - view.width, WIDTH / 2 - middle));
    for (let y = 0; y < Math.min(foot, view.height); y++) {
      const row = HEIGHT - foot + y;
      const line = y * view.width;
      if (row < 0) picture.pixels.fill(MORTAR, line, line + view.width);
      else {
        const from = row * WIDTH + left;
        picture.pixels.set(this.strip.pixels.subarray(from, from + view.width), line);
      }
    }
    const torch = this.art.get('torch')!;
    for (const x of TORCHES) {
      for (const side of [-1, 1]) {
        const flicker = Math.floor(time * 10 + x) % 3 === 0;
        const at = WIDTH / 2 + side * x - left;
        picture.sprite(torch.sizes[1]!, at, foot - 40, torch.kit.bands[flicker ? 3 : 2]!, flicker);
      }
    }
  }
}
