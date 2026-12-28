/** The flash where two bodies hit each other: a jagged star that grows for a moment and is gone. */
import type { GroundCamera, GroundView } from './groundView';
import type { Picture } from './picture';
import { makeKit, type SpriteFrame } from './sprites';

const KIT = makeKit([0xff6d24, 0xffdb49, 0xffffff]);
const [RIM, MIDDLE, CORE] = [1, 2, 3] as const;

/** How long the eight points of the star are, once around. */
const POINTS = [1, 0.6, 0.86, 0.56, 0.96, 0.64, 0.9, 0.58] as const;

/** A jagged star. `hole` empties its middle. */
function drawStar(reach: number, hole: number): SpriteFrame {
  const size = reach * 2 + 1;
  const pixels = new Uint8Array(size * size);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const [dx, dy] = [x - reach, y - reach];
      const turn = ((Math.atan2(dy, dx) / Math.PI) * 4 + 8.3) % 8;
      const point = 1 - 2 * Math.abs((turn % 1) - 0.5);
      const edge = reach * (0.3 + 0.7 * POINTS[Math.floor(turn)]! * point ** 1.3);
      const d = Math.hypot(dx, dy);
      if (d > edge || d < hole) continue;
      pixels[y * size + x] = d < edge * 0.5 ? CORE : d < edge * 0.78 ? MIDDLE : RIM;
    }
  }
  return { width: size, height: size, footX: reach, footY: reach, pixels };
}

const FRAMES = [drawStar(12, 0), drawStar(21, 0), drawStar(24, 12)] as const;
const FRAME_SECONDS = 0.055;

export interface BurstPlace {
  readonly u: number;
  readonly w: number;
  /** Height above the ground in ground units. */
  readonly lift: number;
}

export class Bursts {
  private live: (BurstPlace & { age: number })[] = [];

  add(at: BurstPlace): void {
    this.live.push({ ...at, age: 0 });
  }

  update(dt: number): void {
    for (const burst of this.live) burst.age += dt;
    this.live = this.live.filter(({ age }) => age < FRAMES.length * FRAME_SECONDS);
  }

  draw(picture: Picture, view: GroundView, camera: GroundCamera): void {
    for (const { u, w, lift, age } of this.live) {
      const { x, y, scale } = view.project(u, w, camera);
      const frame = FRAMES[Math.min(FRAMES.length - 1, Math.floor(age / FRAME_SECONDS))]!;
      picture.sprite(frame, x, y - Math.round(lift * scale), KIT.bands[2]!);
    }
  }
}
