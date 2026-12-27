/** What a chalk drawing claims: our own players exactly in place, nothing made up about the others. */
import { describe, expect, it } from 'vitest';
import { defenseChalk, mapBoard, offenseChalk, placeMarks, type FormationShape } from './chalk';
import { drawChalk } from './chalkDraw';
import { BONE, ink } from './colors';
import { Surface, type Rect } from './surface';

const ATTACK: FormationShape = {
  positions: {
    C: { x: 0, y: 0 },
    OL1: { x: -2, y: 0 },
    OL2: { x: 2, y: 0 },
    QB: { x: 0, y: -4 },
    RB: { x: 2, y: -7 },
    WR: { x: -20, y: 0 },
    TE: { x: 18, y: -1 },
  },
};
const FRONT: FormationShape = {
  positions: {
    DL1: { x: -3, y: 1 },
    DL2: { x: 0, y: 1 },
    DL3: { x: 3, y: 1 },
    LB1: { x: -5, y: 5 },
    LB2: { x: 5, y: 5 },
    DB1: { x: -20, y: 7 },
    DB2: { x: 18, y: 12 },
  },
};
/** Up the middle: right through the places of a defender and of our own centre. */
const RUN = {
  kind: 'RUN',
  carrier: 'RB',
  receivers: {},
  assignments: {
    RB: {
      role: 'RUSH',
      route: [
        { x: 0, y: 1 },
        { x: 0, y: 12 },
      ],
    },
    WR: { role: 'BLOCK', route: [{ x: -20, y: 4 }] },
    QB: { role: 'QB', route: [] },
  },
};
const COVER = {
  assignments: {
    DL2: { role: 'RUSH', route: [{ x: 0, y: -4 }] },
    LB1: {
      role: 'BLITZ',
      route: [
        { x: 5, y: 5 },
        { x: 4, y: -3 },
      ],
    },
    DB1: { role: 'MAN', route: [{ x: -18, y: 12 }] },
    DB2: { role: 'ZONE', route: [] },
  },
};
const BOARDS: Rect[] = [
  { x: 0, y: 0, w: 158, h: 80 },
  { x: 7, y: 11, w: 142, h: 72 },
  { x: 0, y: 0, w: 94, h: 60 },
  { x: 3, y: 2, w: 80, h: 38 },
];

describe.each([
  ['attack', offenseChalk(RUN, ATTACK, null), offenseChalk(RUN, ATTACK, FRONT), ATTACK],
  ['defence', defenseChalk(COVER, FRONT, null), defenseChalk(COVER, FRONT, ATTACK), FRONT],
] as const)('a card for the %s', (side, unknown, scouted, own) => {
  it('has all of our own players, each exactly where he lines up', () => {
    for (const chalk of [unknown, scouted]) {
      expect(chalk.ours).toEqual(Object.values(own.positions));
      for (const box of BOARDS)
        expect(placeMarks(chalk, box).ours).toEqual(chalk.ours.map(mapBoard(chalk, box).at));
    }
  });

  it('draws a plain line for the others while nobody knows how they line up', () => {
    expect(unknown.theirs).toBeNull();
    for (const box of BOARDS) {
      const { theirs, front } = placeMarks(unknown, box);
      expect(theirs).toEqual([]);
      const { at } = mapBoard(unknown, box);
      const line = at({ x: 0, y: 0 }).y;
      // on their side of the ball, clear of our front row and on the board
      expect(Math.sign(front! - line)).toBe(side === 'attack' ? -1 : 1);
      expect(front!).toBeGreaterThan(box.y + 2);
      expect(front!).toBeLessThan(box.y + box.h - 2);
      const s = new Surface(170, 100);
      drawChalk(s, unknown, box);
      const row = (y: number): number =>
        Array.from({ length: box.w }, (_, x) => s.get(box.x + x, y)).filter((c) => c === ink('666'))
          .length;
      expect(row(front!)).toBeGreaterThan(box.w / 4);
      expect(row(front!)).toBeLessThan(box.w * 0.75);
    }
  });

  it('puts the others near their real places when the game knows them, out of the way of a path', () => {
    for (const box of BOARDS) {
      const { theirs, front } = placeMarks(scouted, box);
      expect(front).toBeNull();
      expect(theirs).toHaveLength(7);
      const { at } = mapBoard(scouted, box);
      theirs.forEach((mark, i) => {
        const real = at(scouted.theirs![i]!);
        expect(Math.abs(mark.x - real.x)).toBeLessThanOrEqual(20);
        expect(Math.abs(mark.y - real.y)).toBeLessThanOrEqual(16);
      });
    }
  });

  it('draws our own marks bright: circles in attack, crosses in defence', () => {
    const box = BOARDS[0]!;
    const s = new Surface(170, 100);
    drawChalk(s, unknown, box, 0);
    const bright = BONE[1]!;
    for (const { x, y } of placeMarks(unknown, box).ours) {
      // the middle of a cross is chalk, the middle of a circle is not
      expect(s.get(x, y) === bright, `${x}, ${y}`).toBe(side === 'defence');
      let n = 0;
      for (let dy = -4; dy <= 4; dy++)
        for (let dx = -4; dx <= 4; dx++) if (s.get(x + dx, y + dy) === bright) n++;
      expect(n, `${x}, ${y}`).toBeGreaterThanOrEqual(12);
    }
  });
});
