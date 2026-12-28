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

/** Paint everything that lies on the grass. `floor` must show the frame's camera. */
export function paintField(
  painter: GroundPainter,
  floor: Floor,
  camera: GroundCamera,
  marks: FieldMarks,
): void {
  // Only what can be on screen, with a yard to spare at both ends.
  const from = Math.max(0, Math.floor(camera.w) - 1);
  const to = Math.min(length, Math.ceil(camera.w + floor.view.ahead[0]!) + 1);

  writeName(painter, marks.near, endZone / 2);
  writeName(painter, marks.far, length - endZone / 2);

  for (let w = Math.max(from, endZone + 1); w <= Math.min(to, length - endZone - 1); w++) {
    if (w % 5 === 0) continue;
    for (const u of [-hash, hash]) painter.tick(u, w, 0.66, 0.2, WHITE_PAINT);
    for (const u of [-halfWidth + 0.55, halfWidth - 0.55])
      painter.tick(u, w, 0.7, 0.2, WHITE_PAINT);
  }
  for (let w = Math.max(5 * Math.ceil(from / 5), endZone + 5); w <= to && w < 110; w += 5) {
    painter.across(w, LINE, -halfWidth, halfWidth, WHITE_PAINT);
  }
  for (let w = 20; w <= length - 20; w += 10) {
    if (w < from - 4 || w > to) continue;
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

function writeName(painter: GroundPainter, zone: EndZone, w: number): void {
  let pot = letterPots.get(zone.letters);
  if (!pot) {
    pot = letterTable(zone);
    letterPots.set(zone.letters, pot);
  }
  const width = Math.min(5, 44 / (zone.name.length * 1.2));
  painter.text(zone.name, 0, w - 2.6, { width, height: 5.2 }, pot);
}
