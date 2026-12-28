/**
 * The hall of the vampire castle: everything around and on the ice, ready for the stage.
 *
 * Monsters stand behind the glass on both sides, fire bowls burn between them and throw warm
 * streaks on the ice, and behind the far net rises the castle wall with its arches and statues.
 */
import {
  Crowd,
  LightMap,
  sinkIntoDark,
  toPicture,
  type Arena,
  type Backdrop,
  type Lamp,
  type Lens,
  type PropBox,
  type Seat,
  type Upright,
} from '@monster-league/shared-core/stage';
import { drawBoards, drawCutBoards, type BoardPath } from './boards';
import { CastleWall } from './castleWall';
import { goals } from './goal';
import { ICE_COLOURS, MIRROR } from './ice';
import { createIceGround } from './iceGround';
import { paintRink } from './iceMarks';
import { CORNER, HALF_WIDTH, LENGTH, outline } from './rinkShape';

export const HOCKEY_LENS: Lens = {
  nearScale: { landscape: 6, portrait: 5.2 },
  tilt: { landscape: 0.5, portrait: 0.72 },
  farRatio: 0.72,
  follow: {
    anchor: 0.62,
    lookAhead: 0.42,
    maxLead: { u: 9, w: 16 },
    slack: { u: 3, w: 2.5 },
    stiffness: 5,
    softness: 12,
  },
};

const SIDES = [-1, 1] as const;
/** Every colour of a spectator against the light, and the rim of light around it. */
const SILHOUETTE = new Uint32Array(64).fill(toPicture(0x240024));
const RIM = new Uint32Array(64).fill(toPicture(0x6d49b6));

export interface Fire {
  readonly u: number;
  readonly w: number;
}

/** Fire bowls behind the glass, along both sides and in the far corners. */
export const FIRES: readonly Fire[] = SIDES.flatMap((side) => [
  ...[12, 47, 82, 117, 152].map((w) => ({ u: side * (HALF_WIDTH + 2.6), w })),
  { u: side * (HALF_WIDTH - 7), w: LENGTH + 0.5 },
]);

function lamps(): Lamp[] {
  const found: Lamp[] = [];
  for (const side of SIDES) {
    // Lamps under the roof: bright pools down the ice, dim along the boards.
    for (const w of [18, 59, 100, 141, 182]) {
      found.push({ u: side * 17, w, reachU: 31, reachW: 30, strength: 0.36 });
    }
    for (const w of [12, 47, 82, 117, 152]) {
      // A fire lies in the ice as a narrow streak that runs from the boards toward the camera.
      const [u, reachU, reachW] = [side * (HALF_WIDTH - 3.4), 3.6, 13];
      found.push({ u, w: w - 5, reachU, reachW, strength: 0.9, warm: true });
    }
    found.push({ u: side * 34, w: 180, reachU: 3.6, reachW: 12, strength: 0.9, warm: true });
    found.push({ u: side * 16, w: 189, reachU: 3, reachW: 11, strength: 0.8, warm: true });
  }
  return found;
}

/** Steps of monsters behind the glass, around the far corners as well, with room for the fires. */
function seats(): Seat[] {
  const found: Seat[] = [];
  for (const side of SIDES) {
    for (let row = 0; row < 5; row++) {
      const back = 3.6 + row * 3.3;
      const lift = 1.7 + row * 1.9;
      for (let w = -6 + (row % 2) * 2.3; w < LENGTH - CORNER; w += 4.6) {
        const taken = FIRES.some((fire) => Math.abs(fire.w - w) < 3.4 - row && fire.w < 170);
        if (!taken) found.push({ u: side * (HALF_WIDTH + back), w, lift, row });
      }
      const reach = CORNER + back;
      for (let turn = 0; turn < 62; turn += 265 / reach) {
        const angle = (turn * Math.PI) / 180;
        found.push({
          u: side * (HALF_WIDTH - CORNER + reach * Math.cos(angle)),
          w: LENGTH - CORNER + reach * Math.sin(angle),
          lift,
          row,
        });
      }
    }
  }
  return found;
}

export class CastleHall implements Arena {
  readonly light = new LightMap(0.4, lamps());
  readonly ground = createIceGround(this.light);
  readonly bounds = { minU: -56, maxU: 56, minW: -17, maxW: LENGTH + 46 };
  readonly props: readonly Upright[] = goals();
  readonly groundColours = ICE_COLOURS;
  readonly mirror = MIRROR;
  readonly crowd: Crowd;
  private readonly wall: CastleWall;
  private readonly art: PropBox;
  private readonly far: BoardPath;
  private readonly near: BoardPath;

  constructor(art: PropBox) {
    this.art = art;
    this.crowd = new Crowd(art, seats(), 29);
    this.wall = new CastleWall(art);
    const path = outline();
    // From here on the boards turn their back to the camera.
    const turn = path.findIndex((p, i) => i > 0 && p.u > 0 && p.w <= CORNER + 1e-6);
    const cut = (points: BoardPath['points']): BoardPath => ({
      points,
      bands: Uint8Array.from(points, ({ u, w }) => this.light.bandAt(u * 0.97, w)),
    });
    this.far = cut(path.slice(0, turn + 1));
    this.near = cut(path.slice(turn));
  }

  paint(...[painter, floor]: Parameters<Arena['paint']>): void {
    paintRink(painter, floor);
  }

  backdrop(scene: Backdrop): void {
    this.wall.draw(scene);
    this.crowd.draw(scene);
    this.fires(scene);
    drawBoards(scene, this.far);
  }

  foreground(scene: Backdrop): void {
    drawCutBoards(scene, this.near);
    this.nearCrowd(scene);
    // Behind the heads the light ends. It only shows under the touch controls of a phone.
    const { picture, view, camera } = scene;
    sinkIntoDark(picture, view.rowOf(-13 - camera.w), view.rowOf(-19 - camera.w));
  }

  /** Dark heads along the lower edge when the camera is at the near end, like from a seat. */
  private nearCrowd({ picture, view, camera, time }: Backdrop): void {
    const row = Math.round(view.rowOf(-9.5 - camera.w));
    if (row > view.height + 30) return;
    const scale = view.scaleAt(Math.min(row, view.height));
    for (let i = -8; i <= 8; i++) {
      const kind = (i * 7 + 84) % 12;
      const wild = this.crowd.excitement;
      const up = (time * (0.7 + wild) + i * 0.37) % 3 < 0.35 + wild * 2;
      const art = this.art.get(`fan${kind}-${up ? 'cheer' : 'calm'}`);
      const x = Math.floor(view.width / 2 + (i * 7.4 + ((i * 3) & 1) - camera.u) * scale);
      const y = row + 13 + ((i * 5) & 7) - (up ? 2 + Math.round(wild * 5) : 0);
      picture.sprite(art.sizes[0]!, x - 1, y - 1, RIM, i % 2 === 0);
      picture.sprite(art.sizes[0]!, x, y, SILHOUETTE, i % 2 === 0);
    }
  }

  private fires({ picture, view, camera, time, sizeAt }: Backdrop): void {
    FIRES.forEach(({ u, w }, i) => {
      const foot = view.project(u, w, camera);
      if (foot.y < 0 || foot.y > view.height + 80) return;
      const high = Math.floor(time * 9 + i * 0.7) % 2 === 1;
      const art = this.art.get(high ? 'brazier-1' : 'brazier-0');
      const y = foot.y - Math.round(1.5 * foot.scale);
      picture.sprite(art.sizes[sizeAt(foot.y)]!, foot.x, y, art.kit.bands[2]!, u > 0);
    });
  }
}
