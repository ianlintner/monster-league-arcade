/**
 * The Cursed Graveyard: everything around and on the football field, ready for the stage.
 *
 * Floodlights light the grass from four masts on each side, jack-o'-lanterns and fire bowls warm
 * its edges, monsters stand behind the iron fence, and beyond the far end zone the crypt glows
 * under the moon.
 */
import {
  Crowd,
  LightMap,
  randomSource,
  stand,
  type Arena,
  type Backdrop,
  type Lamp,
  type Lens,
  type PropBox,
  type Seat,
  type Upright,
} from '@monster-league/shared-core/stage';
import { backFence, sideFence } from './fence';
import { GROUND, createFieldGround } from './fieldGround';
import { paintField, type EndZone, type FieldMarks } from './fieldMarks';
import { NightSky } from './nightSky';
import { turfTable } from './turf';

/** Lines around the field, in yards from its middle and from the near back line. */
const FENCE = 29.6;
const LANTERNS = 28.4;
const BACK_FENCE = 124.6;
const HORIZON = 130;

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
      found.push({ u: side * 11, w, reachU: 25, reachW: 27, strength: 0.42 });
    }
  }
  for (const { u, w, bowl } of FIRES) {
    const reach = bowl ? 3.6 : 2.4;
    found.push({ u, w, reachU: reach, reachW: reach * 0.9, strength: 1.1, warm: true });
  }
  found.push({ u: 0, w: 126.5, reachU: 9, reachW: 4, strength: 1.1, warm: true });
  return found;
}

function furniture(art: PropBox): Upright[] {
  const props: Upright[] = [];
  const put = (name: string, u: number, w: number, extra?: Parameters<typeof stand>[3]): number =>
    props.push(stand(art.get(name)!, u, w, extra));
  for (const side of SIDES) {
    const flip = side > 0;
    for (const [name, u, w] of [
      ['cross', 8.5, 127.4],
      ['tombstone', 12.2, 126.6],
      ['tree', 15.5, 128.8],
      ['stump', 17.5, 126.2],
      ['tombstone', 21, 127.2],
      ['crooked-tree', 25.2, 128],
      ['cross', 28.6, 126.8],
      ['tree', 33.5, 128.6],
    ] as const) {
      put(name, side * u, w, { flip });
    }
    put('floodlight', side * 36.5, 126, { bright: true, shadow: 'none', flip });
    put('stump', side * 19, -4.6, { flip });
    put('tombstone', side * 9, -6.4, { flip });
  }
  for (const { u, w, bowl, index } of FIRES) {
    const flip = u > 0;
    put(bowl ? 'firebowl' : index % 3 === 0 ? 'lantern' : 'pumpkin', u, w, { bright: true, flip });
    if (index % 4 === 0) put('gargoyle', Math.sign(u) * FENCE, w, { flip });
  }
  put('crypt', 0, 128.6, { bright: true, shadow: 'none' });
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
  readonly light = new LightMap(0.24, lamps());
  readonly ground = createFieldGround(this.light);
  readonly bounds = { minU: -39, maxU: 39, minW: -8, maxW: 143 };
  readonly props: readonly Upright[];
  readonly crowd: Crowd;
  /** Set by the match on every frame. */
  marks: FieldMarks;
  private readonly sky = new NightSky(HORIZON);
  private readonly tables = new Map<string, Uint32Array>();

  constructor(art: PropBox, near: EndZone, far: EndZone) {
    this.props = furniture(art);
    this.crowd = new Crowd(art, seats());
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
  }

  backdrop(scene: Backdrop): void {
    this.sky.draw(scene);
    this.crowd.draw(scene);
    backFence(scene, BACK_FENCE, FENCE);
    for (const side of SIDES) sideFence(scene, side * FENCE, GROUND.w0, BACK_FENCE);
  }
}
