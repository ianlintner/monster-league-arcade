/**
 * The Cursed Graveyard: everything around and on the football field, ready for the stage.
 *
 * Floodlights light the grass evenly up to the side lines, jack-o'-lanterns and fire bowls warm
 * its edges, monsters stand behind the iron fence, and beyond the far end zone the crypt glows
 * under the moon. The camera looks far enough ahead to have all that in every picture of a match.
 */
import {
  Crowd,
  FAR_STEPS,
  LightMap,
  randomSource,
  sinkIntoDark,
  stand,
  viewFrom,
  type Arena,
  type Backdrop,
  type GroundPicture,
  type GroundView,
  type Lamp,
  type MadeLens,
  type PropArt,
  type PropBox,
  type PropName,
  type Seat,
  type Upright,
} from '@monster-league/shared-core/stage';
import { backFence, sideFence } from './fence';
import { drawBeams, drawMasts } from './floodlights';
import { GROUND, createFieldGround } from './fieldGround';
import { paintField, type EndZone, type FieldMarks } from './fieldMarks';
import { GOAL_W, goalPost } from './goalPost';
import { Hazards } from './hazards';
import { NightSky } from './nightSky';
import { turfTable } from './turf';

/** Lines around the field, in yards from its middle and from the near back line. */
const FENCE = 29.6;
const LANTERNS = 28.4;
const BACK_FENCE = 124.6;
/** Half the width of the gate in the back fence, in front of the crypt. */
const GATE = 4.6;
const HORIZON = 132;
/** Seconds for which the goal shines after a good kick. */
const SHINE = 0.7;

/**
 * The camera of a televised match, a little above the players' heads and close behind them. The
 * lines are shares of the picture's height, so it frames the same on every screen. Upright pictures
 * are narrow: there everybody is smaller, and the camera looks down more.
 */
export const FOOTBALL_LENS: MadeLens = {
  view(width, height) {
    const upright = height > width;
    const at = upright
      ? { rest: 0.55, scale: 0.0127, horizon: 0.09, distance: 40 }
      : { rest: 0.712, scale: 0.0456, horizon: 0.13, distance: 17.7 };
    return viewFrom({
      width,
      height,
      rest: at.rest * height,
      scale: at.scale * height,
      meet: -0.074 * height,
      horizon: at.horizon * height,
      distance: at.distance,
    });
  },
  borders: [0.94, 0.82, 0.7, 0.595, 0.51, 0.435, 0.37],
  follow: {
    anchor: 0.68,
    lookAhead: 0.4,
    maxLead: { u: 3, w: 3.2 },
    slack: { u: 0.8, w: 0.6 },
    stiffness: 6.5,
    softness: 4,
    last: 113,
  },
};

const SIDES = [-1, 1] as const;

export interface Fire {
  readonly u: number;
  readonly w: number;
  /** A fire bowl on a pillar in the fence, otherwise a lantern on the ground. */
  readonly bowl: boolean;
  /** Number along its side, near to far. */
  readonly index: number;
}

/** Fires along both side lines, one every eleven yards; every fourth is a bowl on a pillar. */
export const FIRES: readonly Fire[] = SIDES.flatMap((side) =>
  Array.from({ length: 12 }, (_, index) => {
    const bowl = index % 4 === 2;
    return { u: side * (bowl ? FENCE : LANTERNS), w: -3 + index * 11, bowl, index };
  }),
);
/** Stone monsters on the fence, and torches on the far one. */
const GARGOYLES = [13, 57, 101];
const TORCHES = [15.5, 26.5];

/** An old corner behind the near end zone, seen only by a camera that has backed off. */
const YARD: readonly (readonly [PropName, u: number, w: number])[] = [
  ['tombstone', 12.5, -16],
  ['cross', -15, -17],
  ['tombstone', -8.5, -22],
  ['stump', 6, -24.5],
  ['pumpkin', -13, -28],
  ['tombstone', 16, -29],
  ['cross', 9, -34],
  ['tombstone', -5, -36],
  ['crooked-tree', -19, -37],
  ['tombstone', 3.5, -41],
  ['tree', 20, -41],
];

function lamps(): Lamp[] {
  const found: Lamp[] = [];
  for (const side of SIDES) {
    for (const w of [6, 42, 78, 114]) {
      found.push({ u: side * 13, w, reachU: 24, reachW: 38, strength: 0.62 });
    }
  }
  for (const { u, w, bowl } of FIRES) {
    const reach = bowl ? 3.6 : 2.4;
    found.push({ u, w, reachU: reach, reachW: reach * 0.9, strength: 1.1, warm: true });
  }
  for (const u of TORCHES) {
    for (const side of SIDES) {
      found.push({ u: side * u, w: BACK_FENCE, reachU: 3, reachW: 2.4, strength: 1, warm: true });
    }
  }
  found.push({ u: 0, w: 126.5, reachU: 9, reachW: 4, strength: 1.1, warm: true });
  for (const [name, u, w] of YARD) {
    if (name === 'pumpkin') found.push({ u, w, reachU: 3, reachW: 2.6, strength: 1.1, warm: true });
  }
  return found;
}

/** What stands behind the far fence, on both sides of the crypt. */
const BEYOND: readonly (readonly [PropName, u: number, w: number])[] = [
  ['cross', 7.8, 125.6],
  ['tombstone', 11, 125.2],
  ['crooked-tree', 12.5, 130.5],
  ['tombstone', 18.6, 125.4],
  ['cross', 21.8, 125.2],
  ['tree', 22.5, 131.5],
  ['tombstone', 29.6, 125.6],
  ['crooked-tree', 33, 130],
  ['cross', 34, 125.4],
  ['tree', 44, 131],
  ['crooked-tree', 55, 130],
  ['tree', 66, 131],
];

/** Everything that stands around the field; what is beyond the fences comes first. */
function furniture(art: PropBox, goal: Upright): Upright[] {
  const props: Upright[] = [];
  const put = (name: PropName, u: number, w: number, extra?: Parameters<typeof stand>[3]): number =>
    props.push(stand(art.get(name), u, w, extra));
  put('crypt', 0, 128.6, { bright: true, shadow: 'none' });
  for (const side of SIDES) {
    const flip = side > 0;
    for (const [name, u, w] of BEYOND) put(name, side * u, w, { flip });
    for (const u of TORCHES) put('torch', side * u, BACK_FENCE + 0.2, { bright: true, flip });
    for (const w of GARGOYLES) put('gargoyle', side * FENCE, w, { bright: true, flip });
    put('stump', side * 19, -4.6, { flip });
    put('tombstone', side * 9, -6.4, { flip });
  }
  for (const { u, w, bowl, index } of FIRES) {
    const flip = u > 0;
    put(bowl ? 'firebowl' : index % 5 === 0 ? 'lantern' : 'pumpkin', u, w, { bright: true, flip });
  }
  for (const [name, u, w] of YARD) put(name, u, w, { bright: name === 'pumpkin', flip: u > 0 });
  props.push(goal);
  return props;
}

/** Old trees behind the stands, far to near. */
function wood(art: PropBox): Upright[] {
  const random = randomSource(57);
  const trees: Upright[] = [];
  for (let w = 126; w > -6; w -= 11) {
    for (const side of SIDES) {
      const name = random() < 0.62 ? 'tree' : 'crooked-tree';
      const [u, along] = [side * (43.5 + random() * 5), w + random() * 6];
      trees.push(stand(art.get(name), u, along, { flip: random() < 0.5 }));
    }
  }
  return trees;
}

/** Yards from one monster to the next in a row. */
const SEAT = 2.6;

/** Two steps of monsters behind each side fence: few enough to know each by his face. */
function seats(): Seat[] {
  const random = randomSource(31);
  const found: Seat[] = [];
  for (const side of SIDES) {
    for (let row = 0; row < 2; row++) {
      for (let place = 0; -9 + place * SEAT < 121; place++) {
        const u = side * (FENCE + 1.8 + row * 3.6 + random() * 0.7);
        const w = -9 + (place + row * 0.5) * SEAT + random() * 0.8;
        // the two rows do not thin out at the same places
        found.push({ u, w, lift: 0.6 + row * 1.6, row, place: place + row * 3 });
      }
    }
  }
  return found;
}

export class Graveyard implements Arena {
  readonly light = new LightMap(0.16, lamps());
  readonly bounds = { minU: -39, maxU: 39, minW: -8, maxW: 143 };
  readonly props: readonly Upright[];
  /** What stands beyond the back fence, far to near: drawn before it. */
  private readonly beyond: readonly Upright[];
  private readonly mast: PropArt;
  readonly crowd: Crowd;
  readonly hazards: Hazards;
  /** Set by the match on every frame. */
  marks: FieldMarks;
  /** Seconds that have passed on the field, for water and warnings. */
  time = 0;
  /** Until then the goal shines. */
  private shine = 0;
  /** Everybody looks at the goal: the crypt behind it puts out its lights. */
  kicking = false;
  private readonly sky = new NightSky(HORIZON);
  private readonly tables = new Map<string, Uint32Array>();

  constructor(art: PropBox, near: EndZone, far: EndZone) {
    const all = furniture(
      art,
      goalPost(GOAL_W, () => this.time < this.shine),
    );
    this.props = all.filter(({ w }) => w <= BACK_FENCE);
    const behind = all.filter(({ w }) => w > BACK_FENCE).sort((a, b) => b.w - a.w);
    this.beyond = [...behind, ...wood(art)];
    this.mast = art.get('floodlight');
    this.crowd = new Crowd(art, seats(), 13, {
      bands: [2],
      larger: 3,
      apart: { units: SEAT, pixels: 6 },
    });
    this.hazards = new Hazards(art);
    this.marks = { scrimmage: null, firstDown: null, near, far };
  }

  /** A kick has gone through the goal. */
  score(): void {
    this.shine = this.time + SHINE;
  }

  readonly ground = (view: GroundView): GroundPicture => createFieldGround(this.light, view);

  get groundColours(): Uint32Array {
    const { near, far } = this.marks;
    const key = `${near.name}/${far.name}/${near.field}/${far.field}`;
    let table = this.tables.get(key);
    if (!table) {
      table = turfTable(near, far);
      this.tables.set(key, table);
    }
    return table;
  }

  paint(...[painter, floor, camera]: Parameters<Arena['paint']>): void {
    paintField(painter, floor, camera, this.marks);
    this.hazards.paint(painter, this.time);
  }

  backdrop(scene: Backdrop): void {
    this.sky.draw(scene);
    drawMasts(scene, this.mast, HORIZON);
    for (const item of this.beyond) this.drawBeyond(scene, item);
    this.crowd.draw(scene);
    backFence(scene, BACK_FENCE, FENCE, GATE);
    for (const side of SIDES) sideFence(scene, side * FENCE, GROUND.w0, BACK_FENCE);
    drawBeams(scene, HORIZON);
  }

  /** Behind the near end zone the light ends. It only shows under the touch controls of a phone. */
  foreground({ picture, view, camera }: Backdrop): void {
    const [from, to] = [GROUND.w0 + 4.5, GROUND.w0 + 0.3];
    sinkIntoDark(picture, view.rowOf(from - camera.w), view.rowOf(to - camera.w));
  }

  /** The trees beside the stands are giants, and frame the picture; the crypt is a small one. */
  private drawBeyond({ picture, view, camera, sizeAt }: Backdrop, item: Upright): void {
    const foot = view.project(item.u, item.w, camera);
    if (foot.y < 0 || foot.y > view.height + 100) return;
    const larger = item.u === 0 ? -1 : Math.abs(item.u) > 40 ? 3 : 0;
    const size = Math.max(0, Math.min(FAR_STEPS.length - 1, sizeAt(foot.y) - larger));
    const { frame, flip } = item.drawing(size);
    if (Math.abs(foot.x - view.width / 2) > view.width / 2 + frame.width) return;
    const crypt = item.u === 0;
    const bright = item.bright && !(crypt && this.kicking);
    const band = bright ? 2 : crypt ? 0 : this.light.bandAt(item.u, item.w);
    picture.sprite(frame, foot.x, foot.y, item.kit.bands[band]!, flip);
  }
}
