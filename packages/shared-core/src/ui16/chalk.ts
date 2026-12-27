/**
 * Chalk diagrams of plays, drawn from the play data itself: where the fourteen players line up and
 * the exact path each one runs in the match. Play data is matched by shape, so this file does not
 * depend on the football package.
 */
import { BOARD, BONE, ink, shift, type Ink } from './colors';
import { grain } from './carve';
import { fromRows, type Bitmap, type Rect, type Surface } from './surface';

export interface Spot {
  /** Yards from the middle of the field, right is positive. */
  x: number;
  /** Yards past the line of scrimmage, backfield is negative. */
  y: number;
}
export interface PlayShape {
  kind: string;
  carrier: string;
  receivers: Partial<Record<'A' | 'B' | 'C', string>>;
  assignments: Record<string, { role: string; route: readonly Spot[] }>;
}
export interface FormationShape {
  positions: Record<string, Spot>;
}

export type Route = {
  points: Spot[];
  color: Ink;
  head: boolean;
  dashed?: boolean;
  button?: 'A' | 'B' | 'C';
};
export interface Chalk {
  ours: Spot[];
  theirs: Spot[];
  routes: Route[];
}

const RUN = ink('461');
const THROW = { A: ink('461'), B: ink('733'), C: ink('762') } as const;
const QUIET = BOARD[3]!;
const THEM = ink('666');
const KICK = BONE[1]!;

/** Offence: circles, crosses, and a coloured line for everyone who runs a path. */
export function offenseChalk(play: PlayShape, ours: FormationShape, theirs: FormationShape): Chalk {
  const routes: Route[] = [];
  const buttonOf = (slot: string): 'A' | 'B' | 'C' | undefined =>
    (['A', 'B', 'C'] as const).find((b) => play.receivers[b] === slot);
  for (const [slot, a] of Object.entries(play.assignments)) {
    const from = ours.positions[slot];
    if (!from || a.route.length === 0) continue;
    const button = buttonOf(slot);
    const carries = slot === play.carrier && play.kind === 'RUN';
    const kicks = a.role === 'KICK';
    const color = button ? THROW[button] : carries ? RUN : kicks ? KICK : QUIET;
    if (kicks) {
      routes.push({ points: [from, { x: 0, y: 24 }], color, head: true, dashed: true });
      continue;
    }
    const quiet = !button && !carries;
    routes.push({ points: [from, ...a.route], color, head: !quiet, dashed: quiet, button });
  }
  // quiet lines first so the coloured ones lie on top
  routes.sort((a, b) => Number(a.head) - Number(b.head));
  return { ours: Object.values(ours.positions), theirs: Object.values(theirs.positions), routes };
}

const RUSH = ink('731');
const COVER = ink('467');

/** Defence: our crosses with rush lanes and drops, their circles in a plain set. */
export function defenseChalk(
  play: Pick<PlayShape, 'assignments'>,
  ours: FormationShape,
  theirs: FormationShape,
): Chalk {
  const routes: Route[] = [];
  for (const [slot, a] of Object.entries(play.assignments)) {
    const from = ours.positions[slot];
    if (!from || a.route.length === 0) continue;
    const hot = a.role === 'BLITZ' || a.role === 'RUSH';
    routes.push({
      points: [from, ...a.route],
      color: hot ? RUSH : COVER,
      head: true,
      dashed: a.role === 'MAN',
    });
  }
  return { ours: Object.values(theirs.positions), theirs: Object.values(ours.positions), routes };
}

const ring = (c: Ink): Bitmap =>
  fromRows(
    [
      '..#####..',
      '.##...##.',
      '##.....##',
      '#.......#',
      '#.......#',
      '#.......#',
      '##.....##',
      '.##...##.',
      '..#####..',
    ],
    { '#': c },
  );
const ringSmall = (c: Ink): Bitmap =>
  fromRows(['.####.', '##..##', '#....#', '#....#', '##..##', '.####.'], { '#': c });
const plus = (c: Ink): Bitmap =>
  fromRows(['..##..', '..##..', '######', '######', '..##..', '..##..'], { '#': c });
const plusSmall = (c: Ink): Bitmap =>
  fromRows(['..#..', '..#..', '#####', '..#..', '..#..'], { '#': c });

const HEAD_UP = [
  '....##....',
  '...####...',
  '..######..',
  '.########.',
  '##########',
  '####..####',
].map((r) => r.slice(1, 9));
const HEAD_DIAG = ['.#######', '..######', '...#####', '....####', '.....###', '......##'];
/** Arrow heads for the eight directions; index 0 is up, then clockwise. */
function arrow(dir: number, c: Ink): { pic: Bitmap; flipX: boolean; flipY: boolean } {
  const turn = (rows: readonly string[]): string[] =>
    [...rows[0]!].map((_, x) => rows.map((r) => r[x]!).join(''));
  const key = { '#': c };
  if (dir === 0 || dir === 4)
    return { pic: fromRows(HEAD_UP, key), flipX: false, flipY: dir === 4 };
  if (dir === 6 || dir === 2)
    return { pic: fromRows(turn(HEAD_UP), key), flipX: dir === 2, flipY: false };
  return {
    pic: fromRows(HEAD_DIAG, key),
    flipX: dir === 7 || dir === 5,
    flipY: dir === 3 || dir === 5,
  };
}

type Knot = readonly [number, number];
/** Straight lines between knots; keeps going at the last slope. */
function along(knots: readonly Knot[], v: number): number {
  for (let i = 1; i < knots.length; i++) {
    const [x0, y0] = knots[i - 1]!;
    const [x1, y1] = knots[i]!;
    if (v <= x1 || i === knots.length - 1) return y0 + ((v - x0) * (y1 - y0)) / (x1 - x0 || 1);
  }
  return knots[0]?.[1] ?? 0;
}

export interface BoardMap {
  at: (p: Spot) => { x: number; y: number };
  small: boolean;
}

/**
 * Fit the play on the board. The line of scrimmage is opened up so that neighbours never touch, and
 * long routes are pressed together towards the top; the order of everything stays true.
 */
export function mapBoard(chalk: Chalk, box: Rect): BoardMap {
  const small = box.w < 104;
  const step = small ? 7 : 13;
  const half = Math.floor(box.w / 2) - (small ? 5 : 14);
  const k = half / 56;
  const across: Knot[] = [
    [0, 0],
    [2, step],
    [4, step * 1.8],
    [8, Math.max(step * 2.4, 27 * k)],
    [14, 41 * k],
    [18, 51 * k],
    [22, 56 * k],
    [27, 60 * k],
  ];
  const backs = [
    ...new Set(
      [...chalk.ours, ...chalk.theirs].filter((p) => p.y < 0).map((p) => Math.min(8, -p.y)),
    ),
  ].sort((a, b) => a - b);
  const deep: Knot[] = [[0, 0]];
  backs.forEach((b, i) =>
    deep.push([b, Math.max((i + 1) * (small ? 7 : 10), Math.min(b * 2.6, small ? 16 : 20))]),
  );
  if (deep.length === 1) deep.push([8, 14]);
  // whoever stands deeper than 8 yards, like a punter, gets two more rows
  const low = [...chalk.ours, ...chalk.theirs].some((p) => p.y < -8) ? 2 : 0;
  const back = deep[deep.length - 1]![1] + low;
  const los = box.y + box.h - (small ? 4 : 6) - Math.round(back);
  const room = los - box.y - (small ? 6 : 8);
  const far = Math.max(6, ...chalk.routes.flatMap((r) => r.points.map((p) => p.y)));
  const line = small ? 7 : 10;
  const up: Knot[] = [
    [0, 0],
    [1, line],
  ];
  if (far > 9) up.push([6, Math.max(line * 1.8, room * 0.56)]);
  up.push([far, room]);
  const mid = box.x + Math.floor(box.w / 2);
  return {
    small,
    at: (p) => ({
      x:
        mid +
        Math.round(Math.sign(p.x) * Math.min(half + (small ? 2 : 6), along(across, Math.abs(p.x)))),
      y:
        p.y >= 0
          ? los - Math.round(Math.min(room, along(up, p.y)))
          : los + Math.round(Math.min(back, along(deep, -p.y))),
    }),
  };
}

/** Every pixel step of a bent line, one entry per step. */
function trace(points: readonly Mark[]): Mark[] {
  const out: Mark[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let t = i === 1 ? 0 : 1; t <= n; t++)
      out.push({
        x: Math.round(a.x + ((b.x - a.x) * t) / (n || 1)),
        y: Math.round(a.y + ((b.y - a.y) * t) / (n || 1)),
      });
  }
  return out;
}

/** Yard marks down both sides, two rows thick, long and short in turn. */
function ticks(s: Surface, box: Rect, small: boolean): void {
  const long = small ? 4 : 8;
  const inset = small ? 2 : 6;
  for (let n = 0, y = box.y + 4; y < box.y + box.h - 3; n++, y += 7) {
    const w = n % 2 ? Math.ceil(long / 2) : long;
    for (const x of [box.x + inset, box.x + box.w - inset - w]) {
      s.rect(x, y, w, 1, BOARD[3]!);
      s.rect(x, y + 1, w, 1, BOARD[4]!);
    }
  }
}

interface Mark {
  x: number;
  y: number;
}
interface Placed {
  small: boolean;
  ours: Mark[];
  theirs: Mark[];
  /** Corner points of every route, in the order of `chalk.routes`. */
  paths: Mark[][];
}
const placed = new WeakMap<Chalk, Map<string, Placed>>();
/** Half a circle, the chalk line and a pixel of air. */
const ROOM = 6;

/** Lead a path from the backfield past the quarterback and through a gap in the line. */
function throughLine(path: Mark[], ours: readonly Mark[], los: number): Mark[] {
  const from = path[0]!;
  const n = path.findIndex((q) => q.y <= los - ROOM);
  if (from.y < los + ROOM || n < 1) return path;
  const a = path[n - 1]!;
  const b = path[n]!;
  const wish = a.x + ((b.x - a.x) * (los - a.y)) / (b.y - a.y);
  const line = ours.filter((c) => Math.abs(c.y - los) <= 4);
  const free = (x: number): boolean => line.every((c) => Math.abs(c.x - x) >= ROOM);
  const gap = Array.from(
    { length: 60 },
    (_, i) => Math.round(wish) + (i % 2 ? -1 : 1) * Math.ceil(i / 2),
  ).find(free);
  if (gap === undefined) return path;
  const own = [...path.slice(0, n).filter((q) => q.y > los + ROOM), { x: gap, y: los + ROOM }];
  // everyone else in the backfield is passed on the side of the gap
  const others = ours.filter((c) => c.y > los + ROOM && near(c, from, from) > ROOM);
  const out: Mark[] = [from];
  for (let i = 1; i < own.length; i++) {
    for (const c of others)
      if (near(c, out[out.length - 1]!, own[i]!) < ROOM + 1)
        out.push({ x: c.x + (gap < c.x ? -1 : 1) * (ROOM + 3), y: c.y });
    if (i === own.length - 1 || others.every((c) => near(c, own[i]!, own[i]!) > ROOM))
      out.push(own[i]!);
  }
  return [...out, { x: gap, y: los - ROOM }, ...path.slice(n)];
}

/** Distance from a mark to a straight line from a to b. */
function near(p: Mark, a: Mark, b: Mark): number {
  const [dx, dy] = [b.x - a.x, b.y - a.y];
  const t = Math.max(
    0,
    Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)),
  );
  return Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y);
}

/**
 * Places for all marks on one board. Crosses that would stand in a coloured path step aside by a
 * few pixels, like on a real chalk board; those who run a path themselves stay where it begins.
 */
export function placeMarks(chalk: Chalk, box: Rect): Placed {
  const key = `${box.x}/${box.y}/${box.w}/${box.h}`;
  let known = placed.get(chalk);
  if (!known) placed.set(chalk, (known = new Map()));
  const done = known.get(key);
  if (done) return done;
  const { at, small } = mapBoard(chalk, box);
  const ours = chalk.ours.map(at);
  const los = at({ x: 0, y: 0 }).y;
  const paths = chalk.routes.map((r) =>
    r.head && !small ? throughLine(r.points.map(at), ours, los) : r.points.map(at),
  );
  const busy: Mark[] = [];
  chalk.routes.forEach((r, i) => {
    if (!r.head) return;
    const line = trace(paths[i]!);
    line.forEach((q, n) => n % 2 === 0 && busy.push(q));
    const tip = line[line.length - 1]!;
    for (const dx of [-4, 4]) for (const dy of [-3, 3]) busy.push({ x: tip.x + dx, y: tip.y + dy });
  });
  const starts = new Set(chalk.routes.map((r) => r.points[0]));
  const theirs: Mark[] = [];
  const r = small ? 3 : 5;
  const side = small ? 7 : 16;
  const clear = (m: Mark): boolean =>
    m.x - side >= box.x &&
    m.x + side < box.x + box.w &&
    m.y - r >= box.y + 1 &&
    m.y + r < box.y + box.h &&
    busy.every((q) => Math.abs(q.x - m.x) > r || Math.abs(q.y - m.y) > r) &&
    [...ours, ...theirs].every((q) => Math.abs(q.x - m.x) > r * 2 || Math.abs(q.y - m.y) > r * 2);
  for (const t of chalk.theirs) {
    const home = at(t);
    const step = starts.has(t)
      ? undefined
      : STEPS.find(([dx, dy]) => clear({ x: home.x + dx, y: home.y + dy }));
    theirs.push(step ? { x: home.x + step[0], y: home.y + step[1] } : home);
  }
  const all = { small, ours, theirs, paths };
  known.set(key, all);
  return all;
}

/** Steps aside, nearest first; sideways before back. */
const STEPS: readonly (readonly [number, number])[] = Array.from(
  { length: 41 * 33 },
  (_, i) => [(i % 41) - 20, Math.floor(i / 41) - 16] as const,
).sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) * 1.4 - Math.abs(b[0]) - Math.abs(b[1]) * 1.4);

/** Draw a play. `drawn` from 0 to 1 is how much of the routes the chalk has covered. */
export function drawChalk(s: Surface, chalk: Chalk, box: Rect, drawn = 1): void {
  const { small, ours, theirs, paths } = placeMarks(chalk, box);
  s.note('picture', box.x, box.y, box.w, box.h);
  ticks(s, box, small);
  s.clip(box, () => {
    const p = small ? 2 : 3;
    const them = (small ? plusSmall : plus)(THEM);
    const us = (small ? ringSmall : ring)(BONE[1]!);
    for (const at of theirs) s.blit(them, at.x - p, at.y - p);
    chalk.routes.forEach((r, i) => route(s, r, trace(paths[i]!), small ? 3 : 4, drawn));
    // our own players lie on top: a path runs behind them, never through a broken circle
    const o = Math.floor(us.w / 2);
    for (const at of ours) {
      s.rect(at.x - o + 1, at.y - o + 1, us.w - 2, us.h - 2, BOARD[2]!);
      s.blit(us, at.x - o, at.y - o);
    }
  });
}

/** One path; it starts at the `rim` of the player's own mark. */
function route(s: Surface, r: Route, all: readonly Mark[], rim: number, drawn: number): void {
  const from = all[0]!;
  const steps = r.head
    ? all.filter((q) => Math.max(Math.abs(q.x - from.x), Math.abs(q.y - from.y)) >= rim)
    : all;
  const reach = Math.floor(steps.length * Math.max(0, Math.min(1, drawn)));
  if (reach < 2) return;
  const line = steps.slice(0, reach);
  line.forEach((q, i) => {
    if (r.dashed && i % 6 >= 3) return;
    s.rect(q.x - 1, q.y - 1, 2, 2, r.color);
    // a few worn spots, like chalk
    if (grain(q.x, q.y, 61) > 0.9) s.set(q.x - (i % 2), q.y - 1, shift(r.color, -1));
  });
  if (!r.head) return;
  const tip = line[line.length - 1]!;
  const tail = line[Math.max(0, line.length - 7)]!;
  const turn = Math.round((Math.atan2(tip.x - tail.x, tail.y - tip.y) / Math.PI) * 4);
  const head = arrow((turn + 8) % 8, r.color);
  s.blit(head.pic, tip.x - Math.floor(head.pic.w / 2), tip.y - Math.floor(head.pic.h / 2), {
    flipX: head.flipX,
    flipY: head.flipY,
  });
}
