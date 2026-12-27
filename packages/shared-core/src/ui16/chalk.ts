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

export type Route = { points: Spot[]; color: Ink; head: boolean; dashed?: boolean; button?: 'A' | 'B' | 'C' };
export interface Chalk {
  ours: Spot[];
  theirs: Spot[];
  routes: Route[];
}

const RUN = ink('461');
const THROW = { A: ink('461'), B: ink('740'), C: ink('762') } as const;
const QUIET = BOARD[3]!;
/** The other side stands back a little so the coloured paths stay in front. */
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
export function defenseChalk(play: Pick<PlayShape, 'assignments'>, ours: FormationShape, theirs: FormationShape): Chalk {
  const routes: Route[] = [];
  for (const [slot, a] of Object.entries(play.assignments)) {
    const from = ours.positions[slot];
    if (!from || a.route.length === 0) continue;
    const hot = a.role === 'BLITZ' || a.role === 'RUSH';
    routes.push({ points: [from, ...a.route], color: hot ? RUSH : COVER, head: true, dashed: a.role === 'MAN' });
  }
  return { ours: Object.values(theirs.positions), theirs: Object.values(ours.positions), routes };
}

const ring = (c: Ink): Bitmap =>
  fromRows(
    ['..#####..', '.##...##.', '##.....##', '#.......#', '#.......#', '#.......#', '##.....##', '.##...##.', '..#####..'],
    { '#': c },
  );
const ringSmall = (c: Ink): Bitmap => fromRows(['.####.', '##..##', '#....#', '#....#', '##..##', '.####.'], { '#': c });
const plus = (c: Ink): Bitmap => fromRows(['..##..', '..##..', '######', '######', '..##..', '..##..'], { '#': c });
const plusSmall = (c: Ink): Bitmap => fromRows(['..#..', '..#..', '#####', '..#..', '..#..'], { '#': c });

const HEAD_UP = ['....##....', '...####...', '..######..', '.########.', '##########', '####..####'].map((r) => r.slice(1, 9));
const HEAD_DIAG = ['.#######', '..######', '...#####', '....####', '.....###', '......##'];
/** Arrow heads for the eight directions; index 0 is up, then clockwise. */
function arrow(dir: number, c: Ink): { pic: Bitmap; flipX: boolean; flipY: boolean } {
  const turn = (rows: readonly string[]): string[] =>
    [...rows[0]!].map((_, x) => rows.map((r) => r[x]!).join(''));
  const key = { '#': c };
  if (dir === 0 || dir === 4) return { pic: fromRows(HEAD_UP, key), flipX: false, flipY: dir === 4 };
  if (dir === 6 || dir === 2) return { pic: fromRows(turn(HEAD_UP), key), flipX: dir === 2, flipY: false };
  return { pic: fromRows(HEAD_DIAG, key), flipX: dir === 7 || dir === 5, flipY: dir === 3 || dir === 5 };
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
  const step = small ? 7 : 10;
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
  const backs = [...new Set([...chalk.ours, ...chalk.theirs].filter((p) => p.y < 0).map((p) => Math.min(8, -p.y)))].sort((a, b) => a - b);
  const deep: Knot[] = [[0, 0]];
  backs.forEach((b, i) => deep.push([b, Math.max((i + 1) * (small ? 7 : 9), Math.min(b * 2.6, small ? 16 : 20))]));
  if (deep.length === 1) deep.push([8, 14]);
  const back = deep[deep.length - 1]![1];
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
      x: mid + Math.round(Math.sign(p.x) * Math.min(half + (small ? 2 : 6), along(across, Math.abs(p.x)))),
      y: p.y >= 0 ? los - Math.round(Math.min(room, along(up, p.y))) : los + Math.round(Math.min(back + 2, along(deep, -p.y))),
    }),
  };
}

/** Every pixel step of a bent line, one entry per step. */
function trace(points: readonly { x: number; y: number }[]): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1]!;
    const b = points[i]!;
    const n = Math.max(Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    for (let t = i === 1 ? 0 : 1; t <= n; t++)
      out.push({ x: Math.round(a.x + ((b.x - a.x) * t) / (n || 1)), y: Math.round(a.y + ((b.y - a.y) * t) / (n || 1)) });
  }
  return out;
}

/** Yard marks down both sides, long and short in turn. */
function ticks(s: Surface, box: Rect, small: boolean): void {
  const long = small ? 4 : 8;
  const x0 = box.x + (small ? 2 : 6);
  const x1 = box.x + box.w - (small ? 2 : 6);
  for (let n = 0, y = box.y + 4; y < box.y + box.h - 3; n++, y += 7) {
    const w = n % 2 ? Math.ceil(long / 2) : long;
    for (let i = 0; i < w; i++) {
      const c = grain(i, n, 51) > 0.3 ? BOARD[3]! : BOARD[4]!;
      s.set(x0 + i, y, c);
      s.set(x1 - 1 - i, y, c);
    }
  }
}

/** Draw a play. `drawn` from 0 to 1 is how much of the routes the chalk has covered. */
export function drawChalk(s: Surface, chalk: Chalk, box: Rect, drawn = 1): void {
  const map = mapBoard(chalk, box);
  ticks(s, box, map.small);
  s.clip(box, () => {
    const shadow = ink('000');
    const o = map.small ? 3 : 4;
    const p = map.small ? 2 : 3;
    const them = map.small ? plusSmall : plus;
    const us = map.small ? ringSmall : ring;
    for (const t of chalk.theirs) {
      const at = map.at(t);
      s.blit(them(shadow), at.x - p + 1, at.y - p + 1);
      s.blit(them(THEM), at.x - p, at.y - p);
    }
    for (const r of chalk.routes) if (!r.head) route(s, r, map, drawn);
    for (const u of chalk.ours) {
      const at = map.at(u);
      s.blit(us(shadow), at.x - o + 1, at.y - o + 1);
      s.rect(at.x - o + 2, at.y - o + 2, o * 2 - 3, o * 2 - 3, BOARD[2]!);
      s.blit(us(BONE[1]!), at.x - o, at.y - o);
    }
    // the coloured paths run in front of everyone, cut out with a dark edge
    for (const r of chalk.routes) if (r.head) route(s, r, map, drawn);
  });
}

function route(s: Surface, r: Route, map: BoardMap, drawn: number): void {
  const all = trace(r.points.map(map.at));
  // start at the rim of the player's own circle
  const from = all[0]!;
  const rim = map.small ? 3 : 4;
  const steps = r.head ? all.filter((q) => Math.max(Math.abs(q.x - from.x), Math.abs(q.y - from.y)) >= rim) : all;
  const reach = Math.floor(steps.length * Math.max(0, Math.min(1, drawn)));
  if (reach < 2) return;
  const lines = steps.slice(0, reach);
  const on = (i: number): boolean => !r.dashed || i % 6 < 3;
  const dark = ink('000');
  lines.forEach((q, i) => {
    if (on(i)) s.rect(q.x - 2, q.y - 2, 4, 4, r.head ? dark : BOARD[2]!);
  });
  lines.forEach((q, i) => {
    if (!on(i)) return;
    s.rect(q.x - 1, q.y - 1, 2, 2, r.color);
    // a few worn spots, like chalk
    if (grain(q.x, q.y, 61) > 0.86) s.set(q.x - (i % 2), q.y - 1, shift(r.color, -1));
  });
  if (!r.head) return;
  const tip = lines[lines.length - 1]!;
  const tail = lines[Math.max(0, lines.length - 7)]!;
  const turn = Math.round((Math.atan2(tip.x - tail.x, tail.y - tip.y) / Math.PI) * 4);
  const head = arrow((turn + 8) % 8, r.color);
  const x = tip.x - Math.floor(head.pic.w / 2);
  const y = tip.y - Math.floor(head.pic.h / 2);
  const flips = { flipX: head.flipX, flipY: head.flipY };
  for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]] as const)
    s.blit(head.pic, x + dx, y + dy, { ...flips, flat: dark });
  s.blit(head.pic, x, y, flips);
}
