/**
 * The Cursed Graveyard: everything around and on the football field, ready for the stage.
 *
 * Floodlights light the grass evenly up to the side lines, jack-o'-lanterns and fire bowls warm
 * its edges, monsters stand behind the iron fence, and beyond the far end zone the crypt glows
 * under the moon.
 */
import {
  Crowd,
  LightMap,
  randomSource,
  sinkIntoDark,
  stand,
  type Arena,
  type Backdrop,
  type Lamp,
  type Lens,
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
import { goalPost } from './goalPost';
import { Hazards } from './hazards';
import { NightSky } from './nightSky';
import { turfTable } from './turf';

/** Lines around the field, in yards from its middle and from the near back line. */
const FENCE = 29.6;
const LANTERNS = 28.4;
const BACK_FENCE = 124.6;
const GOAL_POST = 120.9;
/** Half the width of the gate in the back fence, in front of the crypt. */
const GATE = 5.2;
const HORIZON = 130;
const MASTS = [-1, 1].map((side) => ({ u: side * 19.2, w: HORIZON }));

export const FOOTBALL_LENS: Lens = {
  nearScale: { landscape: 10, portrait: 8.6 },
  tilt: { landscape: 0.84, portrait: 1 },
  farRatio: 0.72,
  follow: {
    anchor: 0.68,
    lookAhead: 0.45,
    maxLead: { u: 3, w: 5 },
    slack: { u: 0.8, w: 0.6 },
    stiffness: 6.5,
    softness: 4,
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

/** Fires along both side lines: a light every seven yards, a fire bowl on every fourth place. */
export const FIRES: readonly Fire[] = SIDES.flatMap((side) =>
  Array.from({ length: 19 }, (_, index) => {
    const bowl = index % 4 === 2;
    return { u: side * (bowl ? FENCE : LANTERNS), w: -3 + index * 7, bowl, index };
  }),
);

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
  found.push({ u: 0, w: 126.5, reachU: 9, reachW: 4, strength: 1.1, warm: true });
  return found;
}

/** Everything that stands around the field; what is beyond the back fence comes first. */
function furniture(art: PropBox): Upright[] {
  const props: Upright[] = [];
  const put = (name: PropName, u: number, w: number, extra?: Parameters<typeof stand>[3]): number =>
    props.push(stand(art.get(name), u, w, extra));
  put('crypt', 0, 128.6, { bright: true, shadow: 'none' });
  for (const side of SIDES) {
    const flip = side > 0;
    for (const [name, u, w] of [
      ['cross', 8.5, 127.4],
      ['tombstone', 12.2, 126.6],
      ['tree', 29.5, 128.8],
      ['stump', 17.5, 126.2],
      ['tombstone', 21, 127.2],
      ['crooked-tree', 34, 128],
      ['cross', 29.6, 126.8],
      ['tree', 42, 128.6],
    ] as const) {
      put(name, side * u, w, { flip });
    }
    put('stump', side * 19, -4.6, { flip });
    put('tombstone', side * 9, -6.4, { flip });
  }
  for (const { u, w, bowl, index } of FIRES) {
    const flip = u > 0;
    put(bowl ? 'firebowl' : index % 3 === 0 ? 'lantern' : 'pumpkin', u, w, { bright: true, flip });
    if (index % 4 === 0) put('gargoyle', Math.sign(u) * FENCE, w, { flip });
  }
  for (const side of SIDES) put('gargoyle', side * (GATE + 1.6), BACK_FENCE - 0.3);
  props.push(goalPost(GOAL_POST));
  return props;
}

/** Five steps of monsters behind each side fence. */
function seats(): Seat[] {
  const random = randomSource(31);
  const found: Seat[] = [];
  for (const side of SIDES) {
    for (let row = 0; row < 5; row++) {
      for (let w = -9 + row * 0.5; w < 123; w += 1.95) {
        const u = side * (FENCE + 1.3 + row * 1.75 + random() * 0.5);
        found.push({ u, w: w + random() * 0.7, lift: row * 0.55, row });
      }
    }
  }
  return found;
}

export class Graveyard implements Arena {
  readonly light = new LightMap(0.16, lamps());
  readonly ground = createFieldGround(this.light);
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
  private readonly sky = new NightSky(HORIZON);
  private readonly tables = new Map<string, Uint32Array>();

  constructor(art: PropBox, near: EndZone, far: EndZone) {
    const all = furniture(art);
    this.props = all.filter(({ w }) => w <= BACK_FENCE);
    this.beyond = all.filter(({ w }) => w > BACK_FENCE).sort((a, b) => b.w - a.w);
    this.mast = art.get('floodlight');
    this.crowd = new Crowd(art, seats());
    this.hazards = new Hazards(art);
    this.marks = { scrimmage: null, firstDown: null, near, far };
  }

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
    drawMasts(scene, this.mast, MASTS);
    for (const item of this.beyond) this.drawBeyond(scene, item);
    this.crowd.draw(scene);
    backFence(scene, BACK_FENCE, FENCE, GATE);
    for (const side of SIDES) sideFence(scene, side * FENCE, GROUND.w0, BACK_FENCE);
    drawBeams(scene, MASTS);
  }

  /** Behind the near end zone the light ends. It only shows under the touch controls of a phone. */
  foreground({ picture, view, camera }: Backdrop): void {
    const [from, to] = [GROUND.w0 + 4.5, GROUND.w0 + 0.3];
    sinkIntoDark(picture, view.rowOf(from - camera.w), view.rowOf(to - camera.w));
  }

  private drawBeyond({ picture, view, camera, sizeAt }: Backdrop, item: Upright): void {
    const foot = view.project(item.u, item.w, camera);
    if (foot.y < 0 || foot.y > view.height + 100) return;
    const { frame, flip } = item.drawing(sizeAt(foot.y));
    const band = item.bright ? 2 : this.light.bandAt(item.u, item.w);
    picture.sprite(frame, foot.x, foot.y, item.kit.bands[band]!, flip);
  }
}
