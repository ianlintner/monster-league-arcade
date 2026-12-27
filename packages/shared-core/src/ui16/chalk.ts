/**
 * Chalk diagrams of plays, made from the play data itself: where each of our own players lines up,
 * and his line in the play. The attack runs these lines in the match. The defenders of the match
 * chase the ball whatever the play says, so on a card for the defence the lines are the plan only:
 * who rushes and who drops back. Nobody knows before the snap how the other side stands; where a
 * game does know, it hands over their formation, else a line stands for them. Play data is matched
 * by shape, so this file does not depend on the football package. `chalkDraw.ts` puts it on a board.
 */
import { BOARD, BONE, ink, type Ink } from './colors';
import type { Rect } from './surface';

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
  /** Null for a throw: it takes the colour of its button, as the badges of the moment show it. */
  color: Ink | null;
  head: boolean;
  dashed?: boolean;
  /** The button that throws there. */
  button?: 'A' | 'B' | 'C';
};
export interface Chalk {
  /** True for a play of the offence: our own players are circles, in defence they are crosses. */
  attack: boolean;
  /** Our own players, exactly where they line up. */
  ours: Spot[];
  /** The other side, where its formation is known; null draws a line for all of them. */
  theirs: Spot[] | null;
  routes: Route[];
}

const RUN = ink('461');
const QUIET = BOARD[3]!;
const KICK = BONE[1]!;

const spots = (f: FormationShape): Spot[] => Object.values(f.positions);

/** Offence: our circles, and a line for everyone who runs a path. */
export function offenseChalk(
  play: PlayShape,
  ours: FormationShape,
  theirs: FormationShape | null,
): Chalk {
  const routes: Route[] = [];
  const buttonOf = (slot: string): 'A' | 'B' | 'C' | undefined =>
    (['A', 'B', 'C'] as const).find((b) => play.receivers[b] === slot);
  for (const [slot, a] of Object.entries(play.assignments)) {
    const from = ours.positions[slot];
    if (!from || a.route.length === 0) continue;
    const button = buttonOf(slot);
    const carries = slot === play.carrier && play.kind === 'RUN';
    const kicks = a.role === 'KICK';
    const color = button ? null : carries ? RUN : kicks ? KICK : QUIET;
    if (kicks) {
      routes.push({ points: [from, { x: 0, y: 24 }], color, head: true, dashed: true });
      continue;
    }
    const quiet = !button && !carries;
    routes.push({ points: [from, ...a.route], color, head: !quiet, dashed: quiet, button });
  }
  // quiet lines first so the coloured ones lie on top
  routes.sort((a, b) => Number(a.head) - Number(b.head));
  return { attack: true, ours: spots(ours), theirs: theirs && spots(theirs), routes };
}

const RUSH = ink('731');
const COVER = ink('467');

/** Defence: our crosses with rush lanes and drops. */
export function defenseChalk(
  play: Pick<PlayShape, 'assignments'>,
  ours: FormationShape,
  theirs: FormationShape | null,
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
  return { attack: false, ours: spots(ours), theirs: theirs && spots(theirs), routes };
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
  /** Marks of 5 or 6 pixels instead of 8 or 9. */
  small: boolean;
  /** Too narrow to lead a path around anybody. */
  narrow: boolean;
}

/**
 * Fit the play on the board. The line of scrimmage is opened up so that neighbours never touch, and
 * long routes are pressed together towards the top; the order of everything stays true.
 */
export function mapBoard(chalk: Chalk, box: Rect): BoardMap {
  const narrow = box.w < 104;
  const low = box.h < 60;
  const small = narrow || low;
  const everyone = [...chalk.ours, ...(chalk.theirs ?? [])];
  const step = narrow ? 7 : 13;
  const half = Math.floor(box.w / 2) - (narrow ? 5 : 14);
  const k = half / 56;
  const across: Knot[] = [
    [0, 0],
    [2, step],
    [4, step * 1.8],
    [8, Math.max(step * 2.4, 27 * k)],
  ];
  const wide: readonly Knot[] = [
    [14, 41 * k],
    [18, 51 * k],
    [22, 56 * k],
    [27, 60 * k],
  ];
  // whoever stands further out is further out on the board as well, also where there is little room
  for (const [x, at] of wide) across.push([x, Math.max(at, across[across.length - 1]![1] + 3)]);
  const backs = [...new Set(everyone.filter((p) => p.y < 0).map((p) => Math.min(8, -p.y)))].sort(
    (a, b) => a - b,
  );
  // rows of the backfield; a low board needs its height for the way ahead
  const row = small ? 7 : 10;
  const lowest = low ? row : small ? 16 : 20;
  const deep: Knot[] = [[0, 0]];
  backs.forEach((b, i) => deep.push([b, Math.max((i + 1) * row, Math.min(b * 2.6, lowest))]));
  // nobody in the backfield: a row for the line of the others is enough
  if (deep.length === 1) deep.push([8, row]);
  // whoever stands deeper than 8 yards, like a punter, gets two more rows
  const back = deep[deep.length - 1]![1] + (everyone.some((p) => p.y < -8) ? 2 : 0);
  const los = box.y + box.h - (small ? 4 : 6) - Math.round(back);
  const room = los - box.y - (small ? 6 : 8);
  const far = Math.max(6, ...chalk.routes.flatMap((r) => r.points.map((p) => p.y)));
  const line = Math.min(row, room * 0.45);
  const up: Knot[] = [
    [0, 0],
    [1, line],
  ];
  // on a low board the linebackers already stand clear of the front row
  if (far > 9) up.push([low ? 4 : 6, Math.min(room * 0.85, Math.max(line * 1.8, room * 0.56))]);
  up.push([far, room]);
  const mid = box.x + Math.floor(box.w / 2);
  return {
    small,
    narrow,
    at: (p) => ({
      x:
        mid +
        Math.round(
          Math.sign(p.x) * Math.min(half + (narrow ? 2 : 6), along(across, Math.abs(p.x))),
        ),
      y:
        p.y >= 0
          ? los - Math.round(Math.min(room, along(up, p.y)))
          : los + Math.round(Math.min(back, along(deep, -p.y))),
    }),
  };
}

/** Every pixel step of a bent line, one entry per step. */
export function trace(points: readonly Mark[]): Mark[] {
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

export interface Mark {
  x: number;
  y: number;
}
export interface Placed {
  small: boolean;
  ours: Mark[];
  theirs: Mark[];
  /** Row of the line that stands for the others while nobody knows their places. */
  front: number | null;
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
 * Places for all marks on one board. Our own stay exactly in place. Marks of the other side that
 * would stand in a coloured path step aside by a few pixels, like on a real chalk board.
 */
export function placeMarks(chalk: Chalk, box: Rect): Placed {
  const key = `${box.x}/${box.y}/${box.w}/${box.h}`;
  let known = placed.get(chalk);
  if (!known) placed.set(chalk, (known = new Map()));
  const done = known.get(key);
  if (done) return done;
  const { at, small, narrow } = mapBoard(chalk, box);
  const ours = chalk.ours.map(at);
  const los = at({ x: 0, y: 0 }).y;
  const paths = chalk.routes.map((r) =>
    r.head && !narrow ? throughLine(r.points.map(at), ours, los) : r.points.map(at),
  );
  const busy: Mark[] = [];
  chalk.routes.forEach((r, i) => {
    if (!r.head) return;
    const line = trace(paths[i]!);
    line.forEach((q, n) => n % 2 === 0 && busy.push(q));
    const tip = line[line.length - 1]!;
    for (const dx of [-4, 4]) for (const dy of [-3, 3]) busy.push({ x: tip.x + dx, y: tip.y + dy });
  });
  const theirs: Mark[] = [];
  const r = small ? 3 : 5;
  const side = narrow ? 7 : 16;
  const clear = (m: Mark): boolean =>
    m.x - side >= box.x &&
    m.x + side < box.x + box.w &&
    m.y - r >= box.y + 1 &&
    m.y + r < box.y + box.h &&
    busy.every((q) => Math.abs(q.x - m.x) > r || Math.abs(q.y - m.y) > r) &&
    [...ours, ...theirs].every((q) => Math.abs(q.x - m.x) > r * 2 || Math.abs(q.y - m.y) > r * 2);
  for (const t of chalk.theirs ?? []) {
    const home = at(t);
    const step = STEPS.find(([dx, dy]) => clear({ x: home.x + dx, y: home.y + dy }));
    theirs.push(step ? { x: home.x + step[0], y: home.y + step[1] } : home);
  }
  // half way between our front row and whoever stands behind it
  const front = chalk.theirs ? null : los + (small ? 6 : 9) * (chalk.attack ? -1 : 1);
  const all = { small, ours, theirs, front, paths };
  known.set(key, all);
  return all;
}

/** Steps aside, nearest first; sideways before back. */
const STEPS: readonly (readonly [number, number])[] = Array.from(
  { length: 41 * 33 },
  (_, i) => [(i % 41) - 20, Math.floor(i / 41) - 16] as const,
).sort((a, b) => Math.abs(a[0]) + Math.abs(a[1]) * 1.4 - Math.abs(b[0]) - Math.abs(b[1]) * 1.4);
