/**
 * What the menu screens share with the match-up picture: the night stadium, the captains, name
 * plates with bones, rating bars and the lightning between two teams.
 */
import type { FactionId } from '../factions/index';
import { grain } from './carve';
import { BLACK, IRON, PIT, PLUM, ink, shift, type Ink } from './colors';
import { capHeight, drawText, textWidth, type FontName } from './font';
import { KNOB, RIVET, cached, drawFrame, drawPlaque, snap, snapUp, type Metal } from './frame';
import { Surface, type Bitmap, type Rect } from './surface';
import { teamLook } from './teams';
import { across, type Ui } from './ui';

/** Rows of the backdrop picture where the grass begins. */
const HORIZON = 125;
/** Plain grass at the bottom of the picture, in rows. */
const TURF = 90;

/** Night stadium behind a menu. `horizon` is the screen row where the grass begins. */
export function drawBackdrop(ui: Ui, horizon: number, dim = 0): void {
  const pic = ui.art.get('backdrop');
  const lamp = ui.art.get('floodlight');
  const paint = (): Surface => {
    const s = new Surface(ui.w, ui.h);
    s.clear(PLUM);
    if (pic) coverSky(s, pic, horizon, HORIZON);
    floodlights(s, lamp, ui.safe.top + (ui.portrait ? 24 : 2));
    if (dim) s.shade(0, 0, s.w, s.h, dim);
    return s;
  };
  // kept once both pictures are there
  ui.s.copy(
    pic && lamp ? cached(`night/${ui.w}/${ui.h}/${horizon}/${ui.safe.top}/${dim}`, paint) : paint(),
  );
}

/**
 * Fill the whole surface with a painted view whose grass begins at row `foot`, so that it begins at
 * `horizon`. Night grows above it, grass below it, and mirrored stands at the sides of very wide
 * windows. `left` is the column where the picture starts; the middle if left out.
 */
export function coverSky(
  s: Surface,
  pic: Bitmap,
  horizon: number,
  foot: number,
  left = Math.floor((s.w - pic.w) / 2),
): void {
  const top = horizon - foot;
  const rows = (y: number, part: Rect): void => {
    s.blit(pic, left, y, { part });
    if (left <= 0 && left + pic.w >= s.w) return;
    for (const x of [left - pic.w, left + pic.w]) s.blit(pic, x, y, { part, flipX: true });
  };
  rows(top, { x: 0, y: 0, w: pic.w, h: pic.h });
  // more night above on tall screens
  for (let y = 0; y < Math.min(top + 10, s.h); y++)
    for (let x = 0; x < s.w; x++) {
      const g = grain(x, y, 71);
      if (y < top || g > (y - top) / 10)
        s.set(x, y, g > 0.9985 ? ink('657') : g > 0.997 ? ink('324') : PLUM);
    }
  // the lowest rows of grass run back and forth, so tall screens show no seam
  for (let y = top + pic.h; y < s.h; y++) {
    const back = (y - top - pic.h) % (TURF * 2);
    rows(y, { x: 0, y: pic.h - 1 - (back < TURF ? back : TURF * 2 - 1 - back), w: pic.w, h: 1 });
  }
}

/** Light towers in the top corners with a soft cone each. */
function floodlights(s: Surface, pic: Bitmap | null, y: number): void {
  const reach = Math.min(150, Math.floor(s.h * 0.5));
  for (let d = 0; d < reach; d++) {
    const from = 16 + Math.floor(d * 0.28);
    const to = 44 + Math.floor(d * 0.95);
    if (d > reach * 0.55 && d % 2) continue;
    for (const right of [false, true]) {
      const x = right ? s.w - to : from;
      if (d % 2 === 0 || d < reach * 0.3)
        s.tint(x, y + 22 + d, to - from, 1, [1, 1, d < reach * 0.5 ? 0 : 1]);
    }
  }
  if (!pic) return;
  s.blit(pic, -3, y);
  s.blit(pic, s.w - pic.w + 3, y, { flipX: true });
}

/** Over so many rows a captain sinks into the fog; else he would end in a straight line. */
const SINK = 16;
/** The order in which the pixels of a 4 by 4 pattern go. */
const THIN = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5] as const;

/** The upper `h` rows of a captain; the last of them thin out. `right` turns him round. */
export function sinking(ui: Ui, team: FactionId, h: number, right: boolean): Bitmap | null {
  const pic = ui.art.get(teamLook(team).captain);
  if (!pic || h <= 0) return null;
  return cached(`captain/${team}/${h}/${right}`, () => {
    const s = new Surface(pic.w, h);
    s.blit(pic, 0, 0, { flipX: right, part: { x: 0, y: 0, w: pic.w, h } });
    for (let y = Math.max(0, h - SINK); y < h; y++)
      for (let x = 0; x < pic.w; x++) if (THIN[(y % 4) * 4 + (x % 4)]! >= h - y) s.set(x, y, 0);
    return s;
  });
}

/** A captain, down to `floor`. The pictures look to the right; `right` turns them round. */
export function drawCaptain(
  ui: Ui,
  team: FactionId,
  x: number,
  y: number,
  floor: number,
  right = false,
): void {
  const rows = ui.art.get(teamLook(team).captain)?.h ?? 0;
  const pic = sinking(ui, team, Math.min(rows, floor - y), right);
  if (pic) ui.s.blit(pic, x, y);
}

export const captainWidth = (ui: Ui, team: FactionId): number =>
  ui.art.get(teamLook(team).captain)?.w ?? 190;

export interface Columns {
  /** Middle and width of the captain's column. */
  hero: number;
  heroW: number;
  /** Middle and width of the column with the facts. */
  side: number;
  sideW: number;
}

/** Splits a sideways menu in two. The facts get `facts` pixels as long as a captain keeps his room. */
export function splitColumns(ui: Ui, heroRight: boolean, facts: number): Columns {
  const { x, w } = across(ui);
  const heroW = Math.max(164, Math.min(Math.floor(w / 2), w - facts));
  const hero = Math.floor(heroW / 2);
  const side = heroW + Math.floor((w - heroW) / 2);
  return {
    hero: x + (heroRight ? w - hero : hero),
    heroW,
    side: x + (heroRight ? w - side : side),
    sideW: w - heroW,
  };
}

const CELLS = 10;
/** Room a rating's name needs with a rivet on each side of it, and without them. */
const labelWidth = (ui: Ui, label: string, air = 11): number => textWidth(ui.fine, label) + air * 2;
const LONGEST = 'DEFENSE';
/** Height of a rating's plate: the small print and two rims. */
const meterH = (ui: Ui): number => capHeight(ui.fine) + 8;
/** From one rating to the next. */
export const meterStep = (ui: Ui): number => (ui.fine === 'small' ? meterH(ui) + 1 : meterH(ui));

/**
 * One rating: a riveted plate with the name, and next to it a slimmer bar of ten slanted cells.
 * `fill` runs from 0 to 1.
 */
export function drawMeter(
  ui: Ui,
  team: FactionId,
  label: string,
  value: number,
  x: number,
  y: number,
  w: number,
  fill = 1,
): void {
  const { s } = ui;
  const h = meterH(ui);
  const most = Math.floor((w - labelWidth(ui, LONGEST) - 11) / CELLS);
  const cell = Math.max(4, Math.min(13, most));
  const barW = cell * CELLS + 8;
  const labelW = w - barW - 3;
  drawPlaque(s, x, y, labelW, h);
  for (const side of labelW >= labelWidth(ui, label) ? [4, labelW - 8] : []) {
    s.blit(RIVET, x + side, y + h / 2 - 2);
    s.note('picture', x + side, y + h / 2 - 2, RIVET.w, RIVET.h);
  }
  drawText(s, label, x + Math.floor(labelW / 2), y + 4, { font: ui.fine, align: 'center' });
  const bx = x + labelW + 3;
  drawPlaque(s, bx, y + 1, barW, h - 2);
  const { ramp, spark } = teamLook(team);
  const end = Math.round(value * cell * Math.max(0, Math.min(1, fill)));
  const rows = h - 10;
  s.clip({ x: bx + 4, y: y + 5, w: barW - 8, h: rows }, () => {
    for (let row = 0; row < rows; row++) {
      // cells lean to the right, like speed
      const lean = Math.floor((rows - 1 - row) / 2);
      for (let c = -6; c < cell * CELLS + 6; c++) {
        const line = ((c % cell) + cell) % cell === cell - 1;
        let color = line ? BLACK : PIT;
        if (!line && c < end - 3) color = ramp[row === 0 ? 3 : row < rows - 1 ? 2 : 1]!;
        else if (c >= end - 3 && c < end && end > 0)
          color = row < rows - 2 ? spark : shift(spark, -2);
        s.set(bx + 4 + c + lean - 2, y + 5 + row, color);
      }
    }
  });
}

/**
 * Lightning from `from` to `to`: long strokes to one side, short ones back, a few thin branches.
 * It runs down the picture along `line`, or across it when `across` is set.
 */
export function drawBolt(
  ui: Ui,
  line: number,
  from: number,
  to: number,
  version: number,
  across = false,
): void {
  const { s } = ui;
  const dice = (n: number, seed: number): number => grain(n, version, seed);
  /** Points as [sideways, onward]; swapped at the end for a bolt that runs across. */
  const points: [number, number][] = [[line + 10, from]];
  for (let n = 0, [side, on] = points[0]!; on < to; n++) {
    const wish = line + 10 - (18 * (on - from)) / (to - from);
    const long = n % 2 === 0;
    side += (long ? -7 - dice(n, 81) * 7 : 4 + dice(n, 81) * 5) + (wish - side) * 0.3;
    on += long ? 12 + dice(n, 82) * 12 : 6 + dice(n, 82) * 8;
    points.push([Math.round(side), Math.min(to, Math.round(on))]);
  }
  const draw = (a: [number, number], b: [number, number], c: Ink, thick: number): void => {
    const d = Math.floor(thick / 2);
    if (across) s.line(a[1], a[0] - d, b[1], b[0] - d, c, thick);
    else s.line(a[0] - d, a[1], b[0] - d, b[1], c, thick);
  };
  const light = (
    side: number,
    on: number,
    reach: number,
    add: readonly [number, number, number],
  ): void => {
    if (across) s.tint(on, side - reach, 1, reach * 2, add);
    else s.tint(side - reach, on, reach * 2, 1, add);
  };
  for (let i = 1; i < points.length; i++) {
    const [a, b] = [points[i - 1]!, points[i]!];
    // warm light on whatever is behind
    for (let on = a[1]; on < b[1]; on++) {
      const side = Math.round(a[0] + ((b[0] - a[0]) * (on - a[1])) / (b[1] - a[1]));
      light(side, on, 10, [1, 0, 0]);
      light(side, on, 6, [1, 1, 0]);
    }
    // a thin branch from some of the outer corners
    if (i % 4 !== 3) continue;
    const reach = 8 + Math.floor(dice(i, 86) * 9);
    draw(a, [a[0] - Math.floor(reach * 0.7), a[1] + reach], ink('610'), 2);
    draw(a, [a[0] - Math.floor(reach * 0.35), a[1] + Math.floor(reach / 2)], ink('750'), 1);
  }
  for (const [thick, c] of [
    [5, ink('610')],
    [3, ink('740')],
    [2, ink('775')],
  ] as const)
    for (let i = 1; i < points.length; i++) draw(points[i - 1]!, points[i]!, c, thick);
}

const BELT = 512;
const PUFF = 40;

/** One round of fog: painted drifts in rows, each in front of the one behind it. */
function fogBelt(pic: Bitmap, depth: number): Bitmap {
  return cached(`fog/${depth}`, () => {
    const s = new Surface(BELT, PUFF + depth);
    s.rect(0, PUFF - 6, BELT, Math.max(0, depth - 14), ink('213'));
    const kinds = Math.floor(pic.h / PUFF);
    const rows = Math.max(1, Math.round(depth / 13) + 1);
    for (let row = 0; row < rows; row++) {
      const y = Math.round((depth * row) / Math.max(1, rows - 1));
      for (let n = 0; n < 3; n++) {
        const x = Math.floor(n * 171 + grain(n, row, 95) * 60 + row * 83) % BELT;
        const part = { x: 0, y: ((n + row) % kinds) * PUFF, w: pic.w, h: PUFF };
        const flipX = grain(n, row, 96) > 0.5;
        const lift = Math.min(0, Math.floor(grain(n, row, 97) * 8) - 6);
        for (const at of [x, x - BELT]) s.blit(pic, at, Math.max(0, y + lift), { part, flipX });
      }
    }
    return s;
  });
}

/** A belt of ground fog that drifts slowly. `y` is where the cloud tops begin. */
export function drawFog(ui: Ui, y: number, depth: number, t: number): void {
  const pic = ui.art.get('fog');
  if (!pic) return;
  const belt = fogBelt(pic, depth);
  const move = ui.calm ? 0 : Math.floor(t * 5) % BELT;
  for (let x = -move; x < ui.w; x += BELT) ui.s.blit(belt, x, y);
}

/** Headline on a hanging plate. Returns its box; without a place it hangs at the top middle. */
export function drawTitle(
  ui: Ui,
  text: string,
  o: { mid?: number; y?: number; room?: number; metal?: Metal } = {},
): Rect {
  const room = o.room ?? across(ui).w - 16;
  const font: FontName =
    (['head', ui.plain] as const).find((f) => textWidth(f, text) + 24 <= snap(room)) ?? ui.fine;
  const w = Math.min(snap(room), snapUp(textWidth(font, text) + 28));
  const mid = o.mid ?? across(ui).mid;
  const x = mid - Math.floor(w / 2);
  const y = o.y ?? ui.safe.top + KNOB + 1;
  drawFrame(ui.s, x, y, w, 32, { fill: 'pit', metal: o.metal });
  drawText(ui.s, text, mid, y + 16 - (capHeight(font) >> 1), {
    font,
    style: font === 'head' ? 'stone' : 'bone',
    align: 'center',
  });
  return { x, y, w, h: 32 };
}

/** Thin iron line used to split lists. */
export function drawRule(ui: Ui, x: number, y: number, w: number): void {
  ui.s.rect(x, y, w, 1, IRON[5]!);
  ui.s.rect(x, y + 1, w, 1, BLACK);
}
