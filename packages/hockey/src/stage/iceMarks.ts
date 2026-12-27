/** Everything painted under the ice: lines, circles, creases and the bat at the centre. */
import { stencil, type Floor, type GroundPainter } from '@monster-league/shared-core/stage';
import { PAINT } from './ice';
import { CORNER, FAR_GOAL, HALF_WIDTH, LENGTH, NEAR_GOAL } from './rinkShape';

const CENTRE = LENGTH / 2;
/** Blue lines, from the centre. */
const BLUE = 25;
/** Face-off spots in the ends: from the goal line, and from the middle. */
const SPOT = { fromGoal: 22, across: 22 };
const CIRCLE = 15;
const CREASE = 6.5;

/** Right half of the bat; the left one is its mirror image. `e` is an eye. */
const BAT_HALF = [
  '...#....................',
  '..###.......##..........',
  '.####......####.........',
  '#####.....#######.......',
  '######...##########.....',
  '######..############....',
  '##ee##.###############..',
  '#eee#################...',
  '######################..',
  '#######################.',
  '########################',
  '########################',
  '##########.######.#####.',
  '#########...####...###..',
  '#######......##.....#...',
  '######........#.........',
  '####....................',
  '###.....................',
  '##......................',
  '#.......................',
];
const BAT = BAT_HALF.map((row) => [...row].reverse().join('') + row);
const BODY = stencil(BAT, '#e');
const EYES = stencil(BAT, 'e');
const BAT_SIZE = { width: 26, height: 21 };

/** How far across a line at `w` reaches: less in the round corners. */
export function halfWidthAt(w: number): number {
  const into = CORNER - Math.min(w, LENGTH - w);
  if (into <= 0) return HALF_WIDTH;
  return HALF_WIDTH - CORNER + Math.sqrt(Math.max(0, CORNER * CORNER - into * into));
}

export function paintRink(painter: GroundPainter, _floor: Floor): void {
  const { blue, red, crease, emblem, eyes } = PAINT;
  for (const [goal, half] of [
    [FAR_GOAL, 'near'],
    [NEAR_GOAL, 'far'],
  ] as const) {
    painter.spot(0, goal, CREASE + 0.6, red, half);
    painter.spot(0, goal, CREASE, crease, half);
    const across = halfWidthAt(goal);
    painter.across(goal, 0.7, -across, across, red);
  }
  painter.circle(0, CENTRE, CIRCLE, 0.95, red);
  painter.stencil(BODY, 0, CENTRE - BAT_SIZE.height / 2, BAT_SIZE, emblem);
  painter.stencil(EYES, 0, CENTRE - BAT_SIZE.height / 2, BAT_SIZE, eyes);
  for (const [w, paint] of [
    [CENTRE - BLUE, blue],
    [CENTRE, red],
    [CENTRE + BLUE, blue],
  ] as const) {
    painter.across(w, 1.5, -HALF_WIDTH, HALF_WIDTH, paint);
  }
  for (const side of [-1, 1]) {
    for (const w of [NEAR_GOAL + SPOT.fromGoal, FAR_GOAL - SPOT.fromGoal]) {
      faceoffCircle(painter, side * SPOT.across, w);
    }
    for (const w of [CENTRE - BLUE + 5, CENTRE + BLUE - 5]) {
      painter.spot(side * SPOT.across, w, 1.2, red);
    }
  }
}

function faceoffCircle(painter: GroundPainter, u: number, w: number): void {
  const { red } = PAINT;
  painter.circle(u, w, CIRCLE, 0.8, red);
  painter.spot(u, w, 1.3, red);
  for (const side of [-1, 1]) {
    // Where the wings line up: two short lines on each side of the circle, four around the spot.
    for (const along of [-2, 2]) {
      painter.tick(u + side * (CIRCLE + 1.4), w + along * 1.4, 2.8, 0.5, red);
      painter.tick(u + side * 3.6, w + along, 3.4, 0.5, red);
    }
  }
}
