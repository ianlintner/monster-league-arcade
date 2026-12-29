/**
 * Paint on the football field: yard lines, hash marks, numbers, the wide border, the end zones and
 * the two television lines. Drawn on every frame, so lines keep their thickness at any distance.
 */
import type { Floor, GroundCamera, GroundPainter } from '@monster-league/shared-core/stage';
import { FIELD } from './fieldGround';
import {
  FIRST_DOWN_PAINT,
  SCRIMMAGE_PAINT,
  NUMBER_PAINT,
  WHITE_PAINT,
  letterTable,
  type ZonePaint,
} from './turf';

export interface EndZone extends ZonePaint {
  /** Team name written across the zone. */
  readonly name: string;
}

export interface FieldMarks {
  /** Television lines in yards from the near back line; null while there is no play. */
  readonly scrimmage: number | null;
  readonly firstDown: number | null;
  readonly near: EndZone;
  readonly far: EndZone;
}

const { halfWidth, length, endZone, hash, numbers } = FIELD;
const LINE = 0.3;
const BORDER = 1.2;
const NUMBER_SIZE = { width: 2.1, height: 2.3 };
const letterPots = new Map<number, Uint32Array>();

/**
 * Picture lines that a yard of the field must fill before its ticks are drawn, a line of the
 * yard-line pattern and a number: whatever lies closer together would only be a grey haze.
 */
const ROOM = { ticks: 1.7, fives: 0.95, tens: 0.42, numbers: 2.4, name: 0.9 };

/** Paint everything that lies on the grass. `floor` must show the frame's camera. */
export function paintField(
  painter: GroundPainter,
  floor: Floor,
  camera: GroundCamera,
  marks: FieldMarks,
): void {
  const { view } = floor;
  /** Lines of the picture per yard at a distance. */
  const depth = (w: number): number => view.depthScaleAt(view.rowOf(w - camera.w));
  // Only what can be on screen, with a yard to spare at both ends.
  const from = Math.max(0, Math.floor(camera.w) - 1);
  const to = Math.min(length, Math.ceil(camera.w + view.ahead[view.top]!) + 1);

  for (const [zone, w] of [
    [marks.near, endZone / 2],
    [marks.far, length - endZone / 2],
  ] as const) {
    // from far away a name is only a tint: it comes up in two steps, not all at once
    const room = depth(w);
    if (room > ROOM.name * 0.6) writeName(painter, zone, w, room > ROOM.name);
  }

  for (let w = Math.max(from, endZone + 1); w <= Math.min(to, length - endZone - 1); w++) {
    if (w % 5 === 0) continue;
    if (depth(w) < ROOM.ticks) break;
    for (const u of [-hash, hash]) painter.tick(u, w, 0.66, 0.2, WHITE_PAINT);
    for (const u of [-halfWidth + 0.55, halfWidth - 0.55])
      painter.tick(u, w, 0.7, 0.2, WHITE_PAINT);
  }
  for (let w = Math.max(5 * Math.ceil(from / 5), endZone + 5); w <= to && w < 110; w += 5) {
    const room = depth(w);
    if (room < ROOM.tens) break;
    if (w % 10 !== 0 && room < ROOM.fives) continue;
    // far lines are quieter, so that they do not add up to a white wall
    const pot = room < ROOM.ticks ? NUMBER_PAINT : WHITE_PAINT;
    painter.across(w, LINE, -halfWidth, halfWidth, pot);
  }
  for (let w = 20; w <= length - 20; w += 10) {
    if (w < from - 4 || w > to) continue;
    if (depth(w) < ROOM.numbers) break;
    const yards = String(w <= 60 ? w - 10 : 110 - w);
    for (const u of [-numbers, numbers]) {
      painter.text(yards, u, w + 0.75, NUMBER_SIZE, NUMBER_PAINT);
    }
  }
  for (const w of [endZone, length - endZone]) {
    painter.across(w, 0.55, -halfWidth, halfWidth, WHITE_PAINT);
  }
  for (const side of [-1, 1]) {
    const middle = side * (halfWidth + BORDER / 2);
    painter.along(middle, BORDER, -BORDER, length + BORDER, WHITE_PAINT);
  }
  for (const w of [-BORDER / 2, length + BORDER / 2]) {
    painter.across(w, BORDER, -halfWidth, halfWidth, WHITE_PAINT);
  }

  if (marks.scrimmage !== null) {
    painter.across(marks.scrimmage, 0.26, -halfWidth, halfWidth, SCRIMMAGE_PAINT);
  }
  if (marks.firstDown !== null && marks.firstDown < length - endZone) {
    painter.across(marks.firstDown, 0.26, -halfWidth, halfWidth, FIRST_DOWN_PAINT);
  }
}

/** Half-way from one colour to another. */
const halfway = (a: number, b: number): number => ((a & 0xfefefe) >> 1) + ((b & 0xfefefe) >> 1);

function writeName(painter: GroundPainter, zone: EndZone, w: number, full: boolean): void {
  const letters = full ? zone.letters : halfway(zone.field, zone.letters);
  let pot = letterPots.get(letters);
  if (!pot) {
    pot = letterTable({ ...zone, letters });
    letterPots.set(letters, pot);
  }
  const width = Math.min(5, 44 / (zone.name.length * 1.2));
  painter.text(zone.name, 0, w - 2.6, { width, height: 5.2 }, pot);
}
