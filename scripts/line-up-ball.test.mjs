// @vitest-environment node
import { readFileSync } from 'node:fs';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { readCharacter } from '../packages/shared-core/src/stage/characterSheet';
import { toPicture } from '../packages/shared-core/src/stage/colour9';
import { groundLevel } from '../packages/shared-core/src/stage/groundPicture';
import { LightMap } from '../packages/shared-core/src/stage/lightMap';
import { Picture } from '../packages/shared-core/src/stage/picture';
import { SIZE_STEPS, makeKit } from '../packages/shared-core/src/stage/sprites';
import { Stage } from '../packages/shared-core/src/stage/stage';
import { ballInHand, withBall } from '../tools/stage/ball-in-hand.mjs';

/** Two facings of two frames each, at two sizes: x, y and whether the ball is in front. */
const frame = (x, y, how) => [0, 0, 1, 1, 0, 0, x, y, how];
const note = {
  moves: { stance: { ms: [100, 100] } },
  sizes: {
    1: {
      frames: {
        stance: [
          ...frame(24, -44, 0),
          ...frame(23, -43, 0),
          ...frame(10, -40, 1),
          ...frame(9, -39, 2),
        ],
      },
    },
    0.88: {
      frames: {
        stance: [
          ...frame(21, -40, 0),
          ...frame(20, -39, 0),
          ...frame(8, -35, 1),
          ...frame(7, -34, 2),
        ],
      },
    },
  },
};
const at = (facing, number, sizeStep = 1) =>
  ballInHand(note, { move: 'stance', facing, number, sizeStep });

describe('the ball in a hand, for the line-up picture', () => {
  it('comes from the picture that is drawn, at its own size', () => {
    expect(at(0, 0, 1)).toEqual({ x: 24, y: -44, behind: true });
    expect(at(0, 0, 0.88)).toEqual({ x: 21, y: -40, behind: true });
    expect(at(0, 3)).toEqual({ x: 23, y: -43, behind: true });
    expect(at(1, 0)).toEqual({ x: 10, y: -40, behind: false });
  });

  it('is not added to a picture that has it already', () => {
    expect(at(1, 1)).toBeNull();
  });
});

describe('the ball as the stage draws it', () => {
  const [MAN, BALL] = [0x922424, 0xdb9200];
  const area = { u0: -40, w0: -20, across: 80, along: 140 };
  const still = { u: 0, w: 0 };
  const arena = {
    ground: { u0: area.u0, w0: area.w0, levels: [groundLevel(area, 4, 4)] },
    light: new LightMap(1, []),
    bounds: { minU: -40, maxU: 40, minW: -20, maxW: 120 },
    props: [],
    groundColours: new Uint32Array(256).fill(toPicture(0x246d24)),
    paint: () => {},
  };
  const lens = {
    nearScale: { landscape: 10, portrait: 10 },
    tilt: { landscape: 0.8, portrait: 0.8 },
    farRatio: 0.72,
    follow: { anchor: 0.65, lookAhead: 0, maxLead: still, slack: still, stiffness: 6, softness: 1 },
  };
  const solid = (width, height, footX, footY) => ({
    width,
    height,
    footX,
    footY,
    pixels: new Uint8Array(width * height).fill(1),
  });
  // Nine by seven: its middle is four across and three up from the foot of its lowest row.
  const [ballFrame, grip] = [solid(9, 7, 4, 6), 3];
  const thing = (u, w, colour, art) => ({
    u,
    w,
    kit: makeKit([colour]),
    shadow: 'none',
    bright: true,
    drawing: () => ({ frame: art, flip: false }),
  });

  /** A man and his ball on the field: where he stands on the screen, and the pixels of the ball. */
  function drawn(u, w, hand) {
    const picture = new Picture(480, 270);
    const stage = new Stage(arena, lens);
    stage.resize(picture);
    stage.follow.jumpTo({ u: 0, w: 50, vu: 0, vw: 0 });
    const man = thing(u, w, MAN, solid(20, 48, 10, 47));
    stage.draw(withBall(man, hand, thing(0, 0, BALL, ballFrame), grip));
    const colour = toPicture(BALL);
    const lit = [];
    picture.pixels.forEach((value, i) => {
      if (value === colour) lit.push([i % picture.width, Math.floor(i / picture.width)]);
    });
    return { foot: stage.floor.stand(u, w, stage.camera), lit };
  }

  it('lies with its middle on the pixel the sheet names, wherever the man stands', () => {
    // Beside him and clear of his body, so that all of the ball can be counted.
    for (const behind of [false, true]) {
      for (const u of [-7.3, -0.6, 0, 3.3, 9.7]) {
        for (const w of [44.2, 48, 50.45, 53.8]) {
          const hand = { x: 17, y: -30, behind };
          const { foot, lit } = drawn(u, w, hand);
          expect(lit).toHaveLength(63);
          const left = Math.min(...lit.map(([x]) => x));
          const top = Math.min(...lit.map(([, y]) => y));
          expect([left + 4, top + 3]).toEqual([foot.x + hand.x, foot.y + hand.y]);
        }
      }
    }
  });

  it('is hidden by the man when it is behind him, and covers him when it is before him', () => {
    const chest = { x: 0, y: -20 };
    expect(drawn(0, 50, { ...chest, behind: true }).lit).toHaveLength(0);
    expect(drawn(0, 50, { ...chest, behind: false }).lit).toHaveLength(63);
  });

  it('is left out when the picture of the man has it', () => {
    expect(drawn(0, 50, null).lit).toHaveLength(0);
  });
});

describe('the ball in the shipped sheets', () => {
  const passer = JSON.parse(
    readFileSync(new URL('../public/assets/characters/skeleton-qb.json', import.meta.url)),
  );
  const sizes = Object.keys(passer.sizes).map(Number);
  const ball = (move, facing, sizeStep) =>
    ballInHand(passer, { move, facing, number: 0, sizeStep });

  it('is in the picture of a man who carries it, so none is added', () => {
    for (const size of sizes) {
      for (let facing = 0; facing < 8; facing++) expect(ball('carry', facing, size)).toBeNull();
    }
  });

  it('shrinks with the drawn size', () => {
    for (let facing = 0; facing < 8; facing++) {
      const full = ball('stance', facing, 1);
      for (const size of sizes) {
        const small = ball('stance', facing, size);
        expect(Math.abs(small.x - full.x * size)).toBeLessThanOrEqual(2);
        expect(Math.abs(small.y - full.y * size)).toBeLessThanOrEqual(2);
      }
    }
  });

  it('reads every shipped character sheet through the game reader, honoring all three ball states', async () => {
    const cast = [
      'skeleton-qb',
      'skeleton-runner',
      'skeleton-defender',
      'zombie-lineman',
      'zombie-runner',
      'zombie-defender',
    ];
    for (const id of cast) {
      const note = JSON.parse(
        readFileSync(new URL(`../public/assets/characters/${id}.json`, import.meta.url)),
      );
      const sheets = await Promise.all(
        SIZE_STEPS.map(async (step) => {
          const file = new URL(
            `../public/assets/characters/${note.sizes[step].sheet}`,
            import.meta.url,
          );
          const { data, info } = await sharp(readFileSync(file))
            .ensureAlpha()
            .raw()
            .toBuffer({ resolveWithObject: true });
          return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
        }),
      );
      const { book } = readCharacter(note, sheets);
      const hasCarry = 'carry' in note.moves;
      for (let facing = 0; facing < 8; facing++) {
        const carry = book.drawing({ move: 'carry', facing, clock: 0, strides: 0 }, 0);
        if (hasCarry) expect(carry.hold?.ball, `${id} carry facing ${facing}`).toBe('drawn');
        else
          expect(['behind', 'front'], `${id} carry facing ${facing}`).toContain(carry.hold?.ball);
        const stand = book.drawing({ move: 'stand', facing, clock: 0, strides: 0 }, 0);
        const expected = ballInHand(note, { move: 'stance', facing, number: 0, sizeStep: 1 });
        expect(stand.hold, `${id} stand facing ${facing}`).toEqual({
          x: expected.x,
          y: expected.y,
          ball: expected.behind ? 'behind' : 'front',
        });
      }
    }
  });
});
