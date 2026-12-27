/**
 * The traps on the field: tombstones, open graves, pumpkin mines, geysers, bogs and sludge. They
 * stop, hurt or slow whoever runs into them, so they must be seen in time. Pools, vents and the
 * glow under a mine are painted on the ground; stones, pumpkins and lava stand on it.
 */
import {
  SIZE_STEPS,
  makeKit,
  randomSource,
  stand,
  toPicture,
  type GroundCamera,
  type GroundPainter,
  type ParticleKind,
  type Particles,
  type PropArt,
  type PropBox,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import type { Hazard } from '../field/HazardManager';
import { poolTable } from './turf';

/** What the stage needs to know about a trap. */
export type HazardSpot = Pick<
  Hazard,
  'id' | 'kind' | 'x' | 'y' | 'radius' | 'armed' | 'telegraphSeconds'
>;

const SOIL = poolTable(0x240024, 0x492424, 0x6d4924);
const BANK = poolTable(0x242400, 0x492424, 0x494924);
const BOG = poolTable(0x002424, 0x244949, 0x246d6d);
const RIPPLE = poolTable(0x246d6d, 0x49926d, 0x6db692);
const SLUDGE = poolTable(0x490049, 0x6d2492, 0x9249b6);
const FROTH = poolTable(0x9249b6, 0xb66ddb, 0xdb92ff);
const SCORCHED = poolTable(0x240000, 0x240024, 0x492424);
/** Light of its own: warnings must be as bright in a dark corner. */
const EMBERS = poolTable(0x922400, 0xdb4900, 0xff6d00, true);
const LAVA = poolTable(0xff6d00, 0xffb624, 0xffdb6d, true);
const GAS = poolTable(0x246d24, 0x499224, 0x6db649, true);

const colours = (...rgb: number[]): number[] => rgb.map(toPicture);
const FUSE: ParticleKind = {
  colours: colours(0xffffdb, 0xffdb49, 0xff6d00, 0x922400),
  life: [0.25, 0.6],
  fall: 5,
  drag: 0.4,
  sway: 1,
  size: 1,
  lies: false,
};
const SPLASH: ParticleKind = {
  colours: colours(0xffffb6, 0xffdb49, 0xff9224, 0xff4900, 0xb62400, 0x490024),
  life: [0.5, 1.1],
  fall: 26,
  drag: 0.7,
  sway: 0,
  size: 2,
  lies: false,
};
const bubble = (...rgb: number[]): ParticleKind => ({
  colours: colours(...rgb),
  life: [0.4, 0.9],
  fall: -1.4,
  drag: 0.4,
  sway: 0.3,
  size: 2,
  lies: false,
});
const BUBBLES = {
  BOG: bubble(0x6db692, 0x49926d, 0x246d6d),
  SLUDGE: bubble(0xdb92ff, 0xdb2449, 0x920049),
  GAS: { ...bubble(0xb6ff6d, 0x92db49, 0x49b624, 0x246d24), life: [0.8, 1.8] },
} as const satisfies Record<string, ParticleKind>;

/** A column of lava, wide at its foot, in one of its three shapes. */
function plume(size: number, turn: number): SpriteFrame {
  const [width, height] = [Math.round(24 * size) | 1, Math.round(58 * size)];
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    const share = y / height;
    const middle = (width >> 1) + Math.sin(share * 6 + turn * 2.1) * 2.2 * size * (1 - share);
    const half = (2 + 7 * share ** 0.8 + Math.sin(share * 19 + turn * 4) * 1.3) * size;
    for (let x = 0; x < width; x++) {
      const d = Math.abs(x - middle) / half;
      if (d <= 1) pixels[y * width + x] = d < 0.3 ? 5 : d < 0.55 ? 4 : d < 0.8 ? 3 : 2;
      else if (d <= 1 + 1.3 / half) pixels[y * width + x] = 1;
    }
  }
  return { width, height, footX: width >> 1, footY: height - 2, pixels };
}
const PLUME_KIT = makeKit([0x490000, 0xdb2400, 0xff6d00, 0xffb624, 0xffffb6]);
const PLUMES = [0, 1, 2].map((turn) => SIZE_STEPS.map((size) => plume(size, turn)));

/** Where a trap is on the field. The engine counts from the goal line of the team with the ball. */
export const hazardPlace = ({ x, y }: { x: number; y: number }): { u: number; w: number } => ({
  u: y,
  w: 10 + x,
});

export class Hazards {
  private readonly art: PropBox;
  private readonly random = randomSource(44);
  private spots: readonly HazardSpot[] = [];
  private readonly live = new Set<string>();
  private readonly standing = new Map<string, Upright>();
  private gas: { u: number; w: number } | null = null;

  constructor(art: PropBox) {
    this.art = art;
  }

  /** Take over what the match has now. Returns the mines that are gone since the last time. */
  watch(spots: readonly HazardSpot[], gas: { u: number; w: number } | null): HazardSpot[] {
    this.spots = spots;
    this.gas = gas;
    const gone = spots.filter((h) => h.kind === 'MINE' && !h.armed && this.live.has(h.id));
    for (const { id, armed } of spots) {
      if (armed) this.live.add(id);
      else this.live.delete(id);
    }
    return gone;
  }

  /** What lies in the grass. `time` moves water and lets warnings pulse. */
  paint(painter: GroundPainter, time: number): void {
    if (this.gas) painter.circle(this.gas.u, this.gas.w, 2.6 + Math.sin(time * 5) * 0.2, 0.7, GAS);
    for (const spot of this.spots) {
      const { u, w } = hazardPlace(spot);
      const { radius: r, armed } = spot;
      const wave = (time * 0.35 + spot.x * 0.13) % 1;
      if (spot.kind === 'LAVA_GEYSER') this.paintVent(painter, spot, time);
      if (!armed) continue;
      if (spot.kind === 'OPEN_GRAVE') painter.spot(u, w, r * 1.2, SOIL);
      if (spot.kind === 'TOMBSTONE') painter.spot(u, w, r * 0.8, SOIL);
      if (spot.kind === 'MINE') {
        if (time % 0.7 < 0.42) painter.circle(u, w, r, 0.3, EMBERS);
        painter.spot(u, w, r * 0.62, SCORCHED);
      }
      if (spot.kind === 'BOG' || spot.kind === 'SLUDGE') {
        const [pool, foam] = spot.kind === 'BOG' ? [BOG, RIPPLE] : [SLUDGE, FROTH];
        painter.spot(u, w, r + 0.35, BANK);
        painter.spot(u, w, r, pool);
        painter.circle(u, w, r * (0.25 + wave * 0.65), 0.16, foam);
      }
    }
  }

  /** A burnt hole that fills with lava while the geyser gathers strength. */
  private paintVent(painter: GroundPainter, spot: HazardSpot, time: number): void {
    const { u, w } = hazardPlace(spot);
    const { radius: r, armed, telegraphSeconds } = spot;
    const full = armed ? 1 : 1 - Math.max(0, Math.min(1, telegraphSeconds));
    painter.spot(u, w, r * 1.15, SCORCHED);
    if (armed || time % 0.3 < 0.2) painter.circle(u, w, r, 0.3, EMBERS);
    if (full > 0.08) painter.spot(u, w, r * 0.85 * full, armed ? LAVA : EMBERS);
  }

  /** What stands on the grass or gapes in it. */
  bodies(time: number): Upright[] {
    const found: Upright[] = [];
    for (const spot of this.spots) {
      if (!spot.armed) continue;
      if (spot.kind === 'LAVA_GEYSER') found.push(this.lava(spot, time));
      else if (spot.kind !== 'BOG' && spot.kind !== 'SLUDGE') found.push(this.solid(spot));
    }
    return found;
  }

  /** Fuses spark, pools bubble, lava splashes. */
  blow(dt: number, particles: Particles, camera: GroundCamera, far: number): void {
    const often = (perSecond: number): boolean => this.random() < dt * perSecond;
    if (this.gas && often(34)) {
      const { u, w } = this.gas;
      const [du, dw] = [(this.random() * 2 - 1) * 2.4, (this.random() * 2 - 1) * 2.4];
      particles.add(BUBBLES.GAS, 1, { u: u + du, w: w + dw, z: this.random() * 2, spread: 0.6 });
    }
    for (const spot of this.spots) {
      const { u, w } = hazardPlace(spot);
      if (!spot.armed || w < camera.w - 4 || w > far) continue;
      const [du, dw] = [(this.random() - 0.5) * spot.radius, (this.random() - 0.5) * spot.radius];
      if (spot.kind === 'MINE' && often(9)) {
        particles.add(FUSE, 1, { u, w, z: 2.1, vz: 2, spread: 1.6 });
      } else if (spot.kind === 'LAVA_GEYSER' && often(60)) {
        particles.add(SPLASH, 2, { u, w, z: 3, vz: 11, spread: 5 });
      } else if ((spot.kind === 'BOG' || spot.kind === 'SLUDGE') && often(3)) {
        particles.add(BUBBLES[spot.kind], 1, { u: u + du, w: w + dw, z: 0.1, spread: 0.2 });
      }
    }
  }

  /** A mine goes off: fire in every direction. */
  explode(at: { u: number; w: number }, particles: Particles): void {
    particles.add(SPLASH, 46, { ...at, z: 0.8, vz: 9, spread: 9 });
  }

  private lava(spot: HazardSpot, time: number): Upright {
    const shape = PLUMES[Math.floor(time * 14 + spot.x) % PLUMES.length]!;
    return {
      ...hazardPlace(spot),
      id: spot.id,
      kit: PLUME_KIT,
      bright: true,
      shadow: 'none',
      drawing: (size) => ({ frame: shape[size]!, flip: false }),
    };
  }

  private solid(spot: HazardSpot): Upright {
    let body = this.standing.get(spot.id);
    if (!body) {
      const { u, w } = hazardPlace(spot);
      if (spot.kind === 'OPEN_GRAVE') body = lying(this.art.get('grave')!, u, w);
      else if (spot.kind === 'MINE') body = stand(this.art.get('pumpkin')!, u, w, { bright: true });
      else body = stand(this.art.get('tombstone')!, u, w);
      body = { ...body, id: spot.id };
      this.standing.set(spot.id, body);
    }
    return body;
  }
}

/** Something flat, with its middle on a spot: bodies walk over it, never behind it. */
function lying(art: PropArt, u: number, w: number): Upright {
  const drawings = art.sizes.map((frame) => ({
    frame: { ...frame, footY: Math.round(frame.height * 0.55) },
    flip: false,
  }));
  return { u, w, kit: art.kit, shadow: 'none', flat: true, drawing: (size) => drawings[size]! };
}
