/** What a chalk drawing claims: our own players exactly in place, nothing made up about the others. */
import { describe, expect, it } from 'vitest';
import {
  defenseChalk,
  mapBoard,
  offenseChalk,
  placeMarks,
  trace,
  type Chalk,
  type FormationShape,
} from './chalk';
import { drawChalk } from './chalkDraw';
import { BONE, chalky, ink } from './colors';
import { badgeFor, type Hands } from './device';
import { drawPlayCall } from './playcall';
import { Surface, type Rect } from './surface';
import { KEYS, TOUCH, testArt, uiFor } from './testKit';
import { CALL } from './testScreens';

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
  // wide but low, as on an upright tablet and in a small window
  { x: 0, y: 0, w: 246, h: 50 },
  { x: 4, y: 0, w: 133, h: 38 },
  { x: 0, y: 5, w: 106, h: 46 },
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
      drawChalk(s, unknown, box, 1, KEYS);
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
    drawChalk(s, unknown, box, 0, KEYS);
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

/** Three to throw to; one drops back, one steps aside to block, the rest stand. */
const PASS = {
  kind: 'PASS',
  carrier: 'QB',
  receivers: { A: 'WR', B: 'TE', C: 'RB' },
  assignments: {
    WR: {
      role: 'ROUTE',
      route: [
        { x: -20, y: 6 },
        { x: -9, y: 14 },
      ],
    },
    QB: { role: 'DROP', route: [{ x: 0, y: -7 }] },
    TE: { role: 'ROUTE', route: [{ x: 18, y: 16 }] },
    RB: {
      role: 'ROUTE',
      route: [
        { x: 10, y: -4 },
        { x: 12, y: 3 },
      ],
    },
    OL1: { role: 'BLOCK', route: [{ x: -3, y: 1 }] },
    OL2: { role: 'BLOCK', route: [] },
    NOBODY: { role: 'ROUTE', route: [{ x: 5, y: 5 }] },
  },
};
/** The lines that begin at one player's place. */
const linesOf = (chalk: Chalk, who: FormationShape, slot: string): Chalk['routes'] =>
  chalk.routes.filter((r) => r.points[0] === who.positions[slot]);

describe('the lines of an attack', () => {
  const pass = offenseChalk(PASS, ATTACK, null);

  it('are the ways of the play, one for everybody who moves', () => {
    expect(pass.routes).toHaveLength(5);
    for (const slot of ['WR', 'QB', 'TE', 'RB', 'OL1'] as const) {
      const [line, ...more] = linesOf(pass, ATTACK, slot);
      expect(line!.points, slot).toEqual([ATTACK.positions[slot], ...PASS.assignments[slot].route]);
      expect(more).toEqual([]);
    }
  });

  it('end in an arrow where a throw goes; for the others they are dotted and lie below', () => {
    for (const [button, slot] of Object.entries(PASS.receivers))
      expect(linesOf(pass, ATTACK, slot)[0]).toMatchObject({ button, head: true, dashed: false });
    for (const slot of ['QB', 'OL1'])
      expect(linesOf(pass, ATTACK, slot)[0]).toMatchObject({ head: false, dashed: true });
    expect(pass.routes.map((r) => r.head)).toEqual([false, false, true, true, true]);
  });

  const pad = (brand: Hands['brand']): Hands => ({ ...KEYS, device: 'pad', brand });
  it.each([
    ['keys', KEYS],
    ['touch', TOUCH],
    ...(['xbox', 'playstation', 'nintendo', 'other'] as const).map((b) => [b, pad(b)] as const),
  ] as const)('have the colour of the button that throws there: %s', (_, hands) => {
    for (const box of [BOARDS[0]!, BOARDS[2]!]) {
      const s = new Surface(170, 100);
      drawChalk(s, pass, box, 1, hands);
      const { paths } = placeMarks(pass, box);
      const seen = new Set<number>();
      pass.routes.forEach(({ button }, i) => {
        if (!button) return;
        const tip = paths[i]![paths[i]!.length - 1]!;
        expect(s.get(tip.x, tip.y), button).toBe(chalky(badgeFor(button, hands).ring));
        seen.add(s.get(tip.x, tip.y));
      });
      expect(seen.size).toBe(3);
    }
  });

  it('change on a finished card as soon as another device is taken up', () => {
    const cards = [{ title: 'SLANTS', tag: 'SHORT', chalk: pass }];
    const blue = chalky(badgeFor('C', pad('xbox')).ring);
    const drawn = (hands: Hands): number => {
      const ui = uiFor([1366, 768, 1], testArt(), hands);
      drawPlayCall(ui, { ...CALL, cards, gold: null, since: 9 });
      return ui.s.data.filter((c) => c === blue).length;
    };
    expect(drawn(KEYS)).toBe(0);
    expect(drawn(pad('xbox'))).toBeGreaterThan(50);
    expect(drawn(KEYS)).toBe(0);
  });

  it('show a run as one bright way', () => {
    const run = offenseChalk(RUN, ATTACK, null);
    expect(linesOf(run, ATTACK, 'RB')[0]).toMatchObject({ head: true, dashed: false });
    expect(run.routes.filter((r) => r.head)).toHaveLength(1);
    expect(run.routes.every((r) => r.button === undefined)).toBe(true);
  });

  it('show a kick as a dotted way straight up the board', () => {
    const kicker = { QB: { role: 'KICK', route: [{ x: 0, y: -5 }] } };
    const kick = offenseChalk({ ...PASS, kind: 'PUNT', assignments: kicker }, ATTACK, null);
    expect(kick.routes).toHaveLength(1);
    expect(kick.routes[0]).toMatchObject({ head: true, dashed: true, color: BONE[1] });
    const [from, to] = kick.routes[0]!.points;
    expect(from).toEqual(ATTACK.positions.QB);
    expect(to!.x).toBe(0);
    expect(to!.y).toBeGreaterThan(20);
  });
});

describe('a line on the board', () => {
  const color = ink('755');
  const box = { x: 0, y: 0, w: 158, h: 80 };
  /** Pixels in the colour of one line from place to place, and its tip. */
  const drawn = (points: Chalk['ours'], o: Partial<Chalk['routes'][number]> = {}) => {
    const chalk: Chalk = {
      attack: true,
      ours: [points[0]!],
      theirs: null,
      routes: [{ points, color, head: true, ...o }],
    };
    const s = new Surface(170, 100);
    drawChalk(s, chalk, box, 1, KEYS);
    const [path] = placeMarks(chalk, box).paths;
    const on: { x: number; y: number }[] = [];
    // worn spots are one shade darker
    s.data.forEach((c, i) => {
      if (c === color || c === ink('644')) on.push({ x: i % s.w, y: Math.floor(i / s.w) });
    });
    return { on, line: trace(path!), tip: path![path!.length - 1]!, s, chalk };
  };

  it.each([
    ['up', { x: 0, y: 1 }, { x: 0, y: 12 }],
    ['down', { x: 0, y: 12 }, { x: 0, y: 1 }],
    ['right', { x: -14, y: 6 }, { x: 14, y: 6 }],
    ['left', { x: 14, y: 6 }, { x: -14, y: 6 }],
    ['up and right', { x: 0, y: 3 }, { x: 6, y: 14 }],
    ['up and left', { x: 0, y: 3 }, { x: -6, y: 14 }],
    ['down and right', { x: 0, y: 14 }, { x: 6, y: 3 }],
    ['down and left', { x: 0, y: 14 }, { x: -6, y: 3 }],
  ] as const)('ends in an arrow that points the way it goes: %s', (way, from, to) => {
    const { on, line, tip } = drawn([from, to]);
    const back = line[line.length - 9]!;
    const [dx, dy] = [Math.sign(tip.x - back.x), Math.sign(tip.y - back.y)];
    expect(
      [dy < 0 && 'up', dy > 0 && 'down', dx && dy && 'and', dx > 0 && 'right', dx < 0 && 'left']
        .filter(Boolean)
        .join(' '),
    ).toBe(way);
    // the head in slices across the way: thin at the point, wide behind it
    const slices = new Map<number, number>();
    for (const q of on) {
      if (Math.max(Math.abs(q.x - tip.x), Math.abs(q.y - tip.y)) > 5) continue;
      const at = (q.x - tip.x) * dx + (q.y - tip.y) * dy;
      slices.set(at, (slices.get(at) ?? 0) + 1);
    }
    const point = Math.max(...slices.keys());
    expect(point, 'ahead of the end of the line').toBeGreaterThan(1);
    expect(slices.get(point)).toBeLessThanOrEqual(2);
    expect(Math.max(...slices.values())).toBeGreaterThanOrEqual(6);
  });

  it('has gaps when it is dotted, and no arrow when it ends in a block', () => {
    const [from, to] = [
      { x: -14, y: 6 },
      { x: 14, y: 6 },
    ];
    const covered = ({ on, line }: ReturnType<typeof drawn>): number =>
      line.filter((q) => on.some((p) => p.x === q.x && p.y === q.y)).length / line.length;
    const height = ({ on, tip }: ReturnType<typeof drawn>): number =>
      new Set(on.filter((q) => Math.abs(q.x - tip.x) <= 5).map((q) => q.y)).size;
    const solid = drawn([from, to]);
    const dotted = drawn([from, to], { dashed: true });
    const block = drawn([from, to], { dashed: true, head: false });
    expect(covered(solid)).toBeGreaterThan(0.9);
    expect(covered(dotted)).toBeGreaterThan(0.4);
    expect(covered(dotted)).toBeLessThan(0.75);
    expect(height(solid)).toBeGreaterThan(6);
    expect(height(block)).toBeLessThanOrEqual(2);
  });

  it('runs behind a player, never through his mark', () => {
    const chalk = offenseChalk(RUN, ATTACK, null);
    // straight through the centre, as it is where there is no room to go around him
    const through = { ...chalk, routes: [{ ...chalk.routes[1]!, color, dashed: true }] };
    through.routes[0]!.points = [ATTACK.positions.RB!, { x: 0, y: -4 }, { x: 0, y: 12 }];
    for (const at of BOARDS) {
      const s = new Surface(260, 100);
      drawChalk(s, through, at, 1, KEYS);
      const [centre] = placeMarks(through, at).ours;
      for (const [x, y] of [
        [0, 0],
        [1, 1],
        [-1, 0],
      ] as const)
        expect([color, ink('644')]).not.toContain(s.get(centre!.x + x, centre!.y + y));
    }
  });
});

it('the lines of a defence tell who rushes, who takes a man and who drops back', () => {
  const chalk = defenseChalk(COVER, FRONT, null);
  expect(chalk.routes).toHaveLength(3);
  const [rush, blitz, man] = ['DL2', 'LB1', 'DB1'].map((slot) => linesOf(chalk, FRONT, slot)[0]!);
  expect(blitz!.points).toEqual([FRONT.positions.LB1, ...COVER.assignments.LB1.route]);
  expect([rush, blitz, man].map((r) => r!.dashed)).toEqual([false, false, true]);
  expect(chalk.routes.every((r) => r.head)).toBe(true);
  expect(rush!.color).toBe(blitz!.color);
  expect(man!.color).not.toBe(rush!.color);
});

describe.each(BOARDS.map((box) => [`${box.w} by ${box.h}`, box] as const))(
  'on a board of %s',
  (_, box) => {
    const cards = [
      offenseChalk(PASS, ATTACK, null),
      offenseChalk(RUN, ATTACK, FRONT),
      defenseChalk(COVER, FRONT, null),
    ];

    it('left stays left, deep stays deep, and neighbours in the front row do not touch', () => {
      for (const chalk of cards) {
        const { at, small } = mapBoard(chalk, box);
        const across = Array.from({ length: 55 }, (_, i) => at({ x: i - 27, y: 0 }).x);
        const down = Array.from({ length: 41 }, (_, i) => at({ x: 0, y: 26 - i }).y);
        for (const list of [across, down]) {
          expect(list.every((v, i) => i === 0 || v >= list[i - 1]!)).toBe(true);
          expect(new Set(list).size).toBeGreaterThan(10);
        }
        expect(across[0]).toBeGreaterThanOrEqual(box.x);
        expect(across[54]).toBeLessThan(box.x + box.w);
        expect(down[0]).toBeGreaterThanOrEqual(box.y);
        expect(down[40]).toBeLessThan(box.y + box.h);
        // the two sides mirror each other
        expect(across[0]! + across[54]!).toBe(across[27]! * 2);
        const step = small ? 6 : 10;
        for (const x of [-4, -2, 0, 2])
          expect(across[x + 29]! - across[x + 27]!).toBeGreaterThanOrEqual(step);
      }
    });

    it('a way is drawn without a gap, through all its corners', () => {
      for (const chalk of cards)
        for (const path of placeMarks(chalk, box).paths) {
          const line = trace(path);
          expect(line[0]).toEqual(path[0]);
          expect(line[line.length - 1]).toEqual(path[path.length - 1]);
          for (const corner of path) expect(line).toContainEqual(corner);
          const gaps = line
            .slice(1)
            .map((q, i) => Math.max(Math.abs(q.x - line[i]!.x), Math.abs(q.y - line[i]!.y)));
          expect(Math.max(...gaps)).toBeLessThanOrEqual(1);
        }
    });
  },
);
