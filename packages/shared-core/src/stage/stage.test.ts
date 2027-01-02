import { describe, expect, it } from 'vitest';
import { BADGE_COLOURS } from './badges';
import { toPicture } from './colour9';
import { groundLevel } from './groundPicture';
import { LightMap } from './lightMap';
import { Picture } from './picture';
import { makeKit, type SpriteFrame } from './sprites';
import { Stage, type Arena, type Lens, type Upright } from './stage';

const AREA = { u0: -40, w0: -20, across: 80, along: 140 };
const GROUND = toPicture(0x246d24);
const RING = toPicture(0x24ffff);
const BODY = 0x922424;

const arena: Arena = {
  ground: { u0: AREA.u0, w0: AREA.w0, levels: [groundLevel(AREA, 4, 4)] },
  light: new LightMap(1, []),
  bounds: { minU: -40, maxU: 40, minW: -20, maxW: 120 },
  props: [],
  groundColours: new Uint32Array(256).fill(GROUND),
  paint: () => {},
};
const LENS: Lens = {
  nearScale: { landscape: 10, portrait: 10 },
  tilt: { landscape: 0.8, portrait: 0.8 },
  farRatio: 0.72,
  follow: {
    anchor: 0.65,
    lookAhead: 0,
    maxLead: { u: 0, w: 0 },
    slack: { u: 0, w: 0 },
    stiffness: 6,
    softness: 1,
  },
};

/** A block 26 pixels wide and 48 tall. */
const block: SpriteFrame = {
  width: 26,
  height: 48,
  footX: 13,
  footY: 47,
  pixels: new Uint8Array(26 * 48).fill(1),
};
const body = (id: string, u: number, w: number, extra: Partial<Upright> = {}): Upright => ({
  id,
  u,
  w,
  kit: makeKit([BODY]),
  shadow: 'body',
  bright: true,
  drawing: () => ({ frame: block, flip: false }),
  ...extra,
});

function show(bodies: readonly Upright[], where = arena): { stage: Stage; picture: Picture } {
  const picture = new Picture(480, 270);
  const stage = new Stage(where, LENS);
  stage.resize(picture);
  stage.follow.jumpTo({ u: 0, w: 50, vu: 0, vw: 0 });
  stage.draw(bodies);
  return { stage, picture };
}

/** How many pixels of a colour lie in the rows above and below the top of a body's head. */
function count({ stage, picture }: ReturnType<typeof show>, u: number, w: number) {
  const foot = stage.floor.stand(u, w, stage.camera);
  let [above, below] = [0, 0];
  picture.pixels.forEach((colour, at) => {
    if (colour !== RING) return;
    if (Math.floor(at / picture.width) < foot.y - block.footY) above++;
    else below++;
  });
  return { above, below };
}

describe('Stage', () => {
  it('draws near bodies over far ones, whatever order they come in', () => {
    const far = body('far', 0, 52, { kit: makeKit([0x0000ff]) });
    const near = body('near', 0, 50);
    for (const order of [
      [far, near],
      [near, far],
    ]) {
      const { stage, picture } = show(order);
      const foot = stage.floor.stand(0, 50, stage.camera);
      expect(picture.pixels[(foot.y - 20) * picture.width + foot.x]).toBe(toPicture(BODY));
    }
  });

  it('puts a ring under the player you control, and no more while he stands free', () => {
    const { above, below } = count(show([body('me', 0, 50, { ring: RING })]), 0, 50);
    expect(below).toBeGreaterThan(40);
    expect(above).toBe(0);
  });

  it('points at him from above when nearer bodies hide the ring', () => {
    const me = body('me', 0, 50, { ring: RING });
    const crowd = [body('a', -1.2, 48.4), body('b', 1.3, 48.6)];
    expect(count(show([me, ...crowd]), 0, 50).above).toBeGreaterThan(8);
  });

  /** The pixel right next to a body that stands on 0, 50. */
  const beside = (bodies: readonly Upright[]): number | undefined => {
    const { stage, picture } = show(bodies);
    const foot = stage.floor.stand(0, 50, stage.camera);
    return picture.pixels[(foot.y - 20) * picture.width + foot.x - block.footX - 1];
  };

  it('shows his outline through the bodies that hide him, and only then', () => {
    const me = body('me', 0, 50, { ring: RING });
    const crowd = [body('a', -1.2, 48.4), body('b', 1.3, 48.6)];
    expect(beside([me, ...crowd])).toBe(RING);
    expect(beside([me])).toBe(GROUND);
  });

  it('shows a covered receiver as an outline in the colour of his letter', () => {
    const crowd = [body('a', -1.2, 48.4), body('b', 1.3, 48.6)];
    for (const badge of ['A', 'B', 'C'] as const) {
      const receiver = body('receiver', 0, 50, { badge });
      expect(beside([receiver, ...crowd]), badge).toBe(BADGE_COLOURS[badge]);
      expect(beside([receiver]), badge).toBe(GROUND);
    }
    expect(new Set(Object.values(BADGE_COLOURS)).size).toBe(3);
  });

  it('darkens whoever is piled on him a little, so that he stands out', () => {
    const kit = makeKit([BODY]);
    const [plain, darker] = [kit.bands[2]![1], kit.bands[1]![1]];
    const me = body('me', 0, 50, { ring: RING });
    const on = body('on', 2, 49.4);
    const away = body('away', 9, 50);
    const { stage, picture } = show([me, on, away]);
    /** A pixel of a body that no other body covers: its outer edge at chest height. */
    const edge = (u: number, w: number, side: 1 | -1): number | undefined => {
      const foot = stage.floor.stand(u, w, stage.camera);
      return picture.pixels[(foot.y - 20) * picture.width + foot.x + side * 11];
    };
    expect(darker).not.toBe(plain);
    expect(edge(0, 50, -1), 'he himself stays').toBe(plain);
    expect(edge(2, 49.4, 1), 'who is on him steps back').toBe(darker);
    expect(edge(9, 50, 1), 'who is beside stays').toBe(plain);
  });

  it('darkens nobody to the darkest shade, where he would look like a shadow', () => {
    const kit = makeKit([BODY]);
    const dim = { ...arena, light: new LightMap(0.3, []) };
    const me = body('me', 0, 50, { ring: RING, bright: false });
    const on = body('on', 2, 49.4, { bright: false });
    const { stage, picture } = show([me, on], dim);
    const foot = stage.floor.stand(2, 49.4, stage.camera);
    const edge = picture.pixels[(foot.y - 20) * picture.width + foot.x + 11];
    expect(edge).toBe(kit.bands[1]![1]);
  });

  it('does not point when others are only behind or beside him', () => {
    const me = body('me', 0, 50, { ring: RING });
    const others = [body('a', -1, 53), body('b', 6, 49), body('c', -7, 50)];
    expect(count(show([me, ...others]), 0, 50).above).toBe(0);
  });

  it('puts a light around a puck under a pile of bodies, and only then', () => {
    const dot: SpriteFrame = {
      width: 9,
      height: 5,
      footX: 4,
      footY: 4,
      pixels: new Uint8Array(45).fill(1),
    };
    const puck = body('puck', 0, 52, {
      onTop: true,
      shadow: 'spot',
      halo: RING,
      drawing: () => ({ frame: dot, flip: false }),
    });
    const lit = (...others: Upright[]): number =>
      show([puck, ...others]).picture.pixels.filter((colour) => colour === RING).length;
    expect(lit(body('before it', 0.4, 50))).toBeGreaterThan(20);
    expect(lit()).toBe(0);
    expect(lit(body('behind it', 0, 54), body('beside it', 5, 50))).toBe(0);
  });

  it('never hides the ball or the puck', () => {
    const ball = body('ball', 0, 53, { onTop: true, shadow: 'spot', kit: makeKit([0xffffff]) });
    const { stage, picture } = show([ball, body('near', 0, 50)]);
    const foot = stage.floor.stand(0, 53, stage.camera);
    expect(picture.pixels[(foot.y - 5) * picture.width + foot.x]).toBe(toPicture(0xffffff));
  });
});
