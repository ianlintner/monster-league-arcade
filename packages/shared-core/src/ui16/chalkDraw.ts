/** Puts a chalk diagram on a board: circles, crosses, paths with arrow heads, and yard marks. */
import { grain } from './carve';
import { placeMarks, trace, type Chalk, type Mark, type Route } from './chalk';
import { BOARD, BONE, chalky, ink, shift, type Ink } from './colors';
import { badgeFor, type Hands } from './device';
import { fromRows, type Bitmap, type Rect, type Surface } from './surface';

/** The other side: quieter than our own players. */
const THEM = ink('666');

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

/** Draw a play. `drawn` from 0 to 1 is how much of the routes the chalk has covered. */
export function drawChalk(s: Surface, chalk: Chalk, box: Rect, drawn: number, hands: Hands): void {
  const { small, ours, theirs, front, paths } = placeMarks(chalk, box);
  s.note('picture', box.x, box.y, box.w, box.h);
  ticks(s, box, small);
  s.clip(box, () => {
    if (front !== null) dashes(s, box, front, small);
    const circle = small ? ringSmall : ring;
    const cross = small ? plusSmall : plus;
    const them = (chalk.attack ? cross : circle)(THEM);
    const us = (chalk.attack ? circle : cross)(BONE[1]!);
    const put = (pic: Bitmap, { x, y }: Mark): void =>
      s.blit(pic, x - (pic.w >> 1), y - (pic.h >> 1));
    for (const at of theirs) put(them, at);
    chalk.routes.forEach((r, i) => {
      const color = r.color ?? chalky(badgeFor(r.button!, hands).ring);
      route(s, { ...r, color }, trace(paths[i]!), small ? 3 : 4, drawn);
    });
    // our own players lie on top: a path runs behind them, never through a broken mark
    for (const at of ours) {
      s.rect(at.x - (us.w >> 1) + 1, at.y - (us.h >> 1) + 1, us.w - 2, us.h - 2, BOARD[2]!);
      put(us, at);
    }
  });
}

/** The line for a side nobody knows the places of. */
function dashes(s: Surface, box: Rect, y: number, small: boolean): void {
  const edge = small ? 8 : 18;
  const [on, step] = small ? [3, 6] : [5, 9];
  const count = Math.floor((box.w - edge * 2 + step - on) / step);
  const x = box.x + Math.floor((box.w - count * step + step - on) / 2);
  for (let n = 0; n < count; n++) s.rect(x + n * step, y, on, small ? 1 : 2, THEM);
}

/** One path; it starts at the `rim` of the player's own mark. */
function route(
  s: Surface,
  r: Route & { color: Ink },
  all: readonly Mark[],
  rim: number,
  drawn: number,
): void {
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
