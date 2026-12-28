/**
 * The big name plate under a captain: side walls that bow outward, knuckles on the corners, and a
 * bone through the middle of each wall. Names stand on two lines.
 */
import type { FactionId } from '../factions/index';
import { carve } from './carve';
import { BLACK, BONE } from './colors';
import { capHeight, drawText, fitText, textWidth, type FontName, type StyleName } from './font';
import {
  KNOB,
  RAIL,
  RIVET,
  cached,
  corner,
  dropShadow,
  pit,
  railTone,
  snap,
  snapUp,
  type Metal,
} from './frame';
import { Surface, type Bitmap, type Rect } from './surface';
import { TEAM_IDS, teamLook } from './teams';
import type { Ui } from './ui';

/** Widest name plate; narrow windows take less. */
export const PLATE_W = 200;
/** How far the middle of a side wall stands out beyond the corners. */
const BOW = 9;
/** How far the bones stick out on each side. A plate leaves them 7 pixels at least: a whole knob. */
const BONE_OUT = 13;
const BONE_ROOM = 7;
const BONE_IN = 8;
const BONE_H = 20;

/** Where a name plate stands: `x` is where its wall stands out most, the bones reach further. */
export interface Plate {
  x: number;
  y: number;
  w: number;
  h: 40 | 48;
}

/** The parts of the bones beside a plate, shorter where the window or a notch ends before them. */
export function boneEnds(ui: Ui, { x, y, w, h }: Plate): readonly [Rect, Rect] {
  const out = Math.min(BONE_OUT, x - ui.safe.left, ui.w - ui.safe.right - x - w);
  const end = { y: y + Math.floor((h - BONE_H) / 2), w: out, h: BONE_H };
  return [
    { x: x - out, ...end },
    { x: x + w, ...end },
  ];
}

/** Width for a plate in a column `room` wide, with its bones inside. */
export const plateWidth = (room: number): number => Math.min(PLATE_W, snap(room - BONE_ROOM * 2));
/** Narrowest plate that holds every team's name in small print. */
export const plateMin = (ui: Ui): number =>
  snapUp(
    (RAIL + BOW) * 2 +
      2 +
      Math.max(
        ...TEAM_IDS.flatMap((id) => [teamLook(id).place, teamLook(id).nick]).map((t) =>
          textWidth(ui.fine, t),
        ),
      ),
  );

/** Height of a small plate with one line of text on it: 20, more where the letters are taller. */
export const tagRows = (ui: Ui): number => Math.max(20, capHeight(ui.plain) + 8);

/** The end of a bone. It sticks out to the left, or to the right with `right`. */
function boneEnd(right: boolean): Bitmap {
  return cached(`bone-end/${right}`, () => {
    const w = BONE_OUT + BONE_IN;
    const fx = (v: number): number => (right ? w - v : v);
    return carve(
      w,
      BONE_H,
      [
        { kind: 'rod', x0: fx(6), y0: 10, x1: fx(w), y1: 10, r: 3.2 },
        { kind: 'knob', x: fx(5.4), y: 5, rx: 4.4, ry: 4, z: 1.6 },
        { kind: 'knob', x: fx(5.2), y: 14.6, rx: 4.2, ry: 4.4, z: 1.2 },
      ],
      { ramp: BONE, seed: right ? 21 : 20, wear: 0.1, soft: true },
    );
  });
}

function plate(w: number, h: number, metal: Metal): Surface {
  const s = new Surface(w, h);
  const mid = (h - 1) / 2;
  const wall = (row: number): number => Math.round((BOW * Math.abs(row - mid)) / mid);
  pit(s, RAIL, RAIL, w - RAIL * 2, h - RAIL * 2);
  for (let row = 0; row < h; row++) {
    const off = wall(row);
    for (let col = 0; col < w; col++) {
      if (col < off || col >= w - off) {
        s.set(col, row, 0);
        continue;
      }
      const start = Math.min(row, col - off);
      const end = Math.min(h - 1 - row, w - 1 - off - col);
      if (Math.min(start, end) >= RAIL) continue;
      // light, face and shade run the same way on every side: the lamp is at the top left
      const t = start <= end ? start : RAIL - 1 - end;
      const along = start === row || end === h - 1 - row ? col : row;
      s.set(col, row, t === 0 || t === RAIL - 1 ? BLACK : railTone(metal, t, along));
    }
  }
  return s;
}

/** Draw the plate. `slide` moves all of it sideways on its way in. */
export function drawNamePlate(
  ui: Ui,
  team: FactionId,
  at: Plate,
  metal: Metal = 'steel',
  slide = 0,
): void {
  const { s } = ui;
  const { y, w, h } = at;
  const x = at.x + slide;
  const look = teamLook(team);
  dropShadow(s, x + BOW, y, w - BOW * 2, h);
  s.blit(
    cached(`wing/${w}/${h}/${metal}`, () => plate(w, h, metal)),
    x,
    y,
  );
  for (const right of [false, true]) {
    for (const low of [false, true]) {
      const joint = corner(metal, right, low);
      s.blit(
        joint,
        right ? x + w - BOW - joint.w + KNOB : x + BOW - KNOB,
        low ? y + h - joint.h + KNOB : y - KNOB,
      );
    }
  }
  boneEnds(ui, at).forEach((end, i) => {
    const bone = boneEnd(i === 1);
    const bx = slide + (i ? end.x + end.w - bone.w : end.x);
    s.blit(bone, bx, end.y);
    s.note('picture', bx, end.y, bone.w, bone.h);
  });
  s.note('room', x + RAIL + BOW - 1, y + RAIL - 1, w - (RAIL + BOW - 1) * 2, h - RAIL * 2 + 2);
  names(ui, look.place, look.nick, x, y, w, h);
}

function names(
  ui: Ui,
  place: string,
  nick: string,
  x: number,
  y: number,
  w: number,
  h: number,
): void {
  const { s } = ui;
  const inner = w - (RAIL + BOW) * 2 - 2;
  const plain = [ui.plain, ui.fine];
  const one = fitText(place, inner, h >= 48 ? ['head', ...plain] : plain);
  const air = one.font === 'head' ? 3 : 4;
  const left = h - RAIL * 2 - capHeight(one.font);
  const two = fitText(nick, inner, left - air >= capHeight('head') ? ['head', ...plain] : plain);
  // the tallest letters stand closer together
  const gap = Math.min(air, left - capHeight(two.font));
  const total = capHeight(one.font) + gap + capHeight(two.font);
  const top = y + Math.floor((h - total) / 2);
  const mid = x + Math.floor(w / 2);
  const styleOf = (f: FontName): StyleName => (f === 'head' ? 'stone' : 'bone');
  drawText(s, place, mid, top, { font: one.font, style: styleOf(one.font), align: 'center' });
  drawText(s, nick, mid, top + capHeight(one.font) + gap, {
    font: two.font,
    style: styleOf(two.font),
    align: 'center',
  });
  // two rivets inside each bone, where the names leave room
  if (Math.max(one.width, two.width) > w - (RAIL + 9) * 2) return;
  for (const rx of [x + RAIL + 4, x + w - RAIL - 8])
    for (const dy of [-6, 2]) {
      s.blit(RIVET, rx, y + h / 2 + dy);
      s.note('picture', rx, y + h / 2 + dy, RIVET.w, RIVET.h);
    }
}
