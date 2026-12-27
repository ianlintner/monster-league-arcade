/**
 * What the menu screens share with the match-up picture: the night stadium, the captains, name
 * plates with bones, rating bars and the lightning between two teams.
 */
import type { FactionId } from '../factions/index';
import { grain } from './carve';
import { BLACK, IRON, PIT, PLUM, ink, shift, type Ink } from './colors';
import { capHeight, drawText, fitText, textWidth, type FontName, type StyleName } from './font';
import { KNOB, RAIL, boneBar, cached, drawFrame, drawPlaque, snap, snapUp, type Metal } from './frame';
import { Surface, type Bitmap, type Rect } from './surface';
import { teamLook } from './teams';
import type { Ui } from './ui';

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
    if (pic) sky(s, pic, horizon);
    floodlights(s, lamp, ui.safe.top + (ui.portrait ? 24 : 2));
    if (dim) s.shade(0, 0, s.w, s.h, dim);
    return s;
  };
  // kept once both pictures are there
  ui.s.copy(pic && lamp ? cached(`night/${ui.w}/${ui.h}/${horizon}/${ui.safe.top}/${dim}`, paint) : paint());
}

function sky(s: Surface, pic: Bitmap, horizon: number): void {
  const top = horizon - HORIZON;
  s.blit(pic, Math.floor((s.w - pic.w) / 2), top);
  // more night above and dark grass below on tall screens
  for (let y = 0; y < Math.min(top + 10, s.h); y++)
    for (let x = 0; x < s.w; x++) {
      const g = grain(x, y, 71);
      if (y < top || g > (y - top) / 10) s.set(x, y, g > 0.9985 ? ink('657') : g > 0.997 ? ink('324') : PLUM);
    }
  // the lowest rows of grass run back and forth, so tall screens show no seam
  const left = Math.floor((s.w - pic.w) / 2);
  for (let y = top + pic.h; y < s.h; y++) {
    const back = (y - top - pic.h) % (TURF * 2);
    const row = pic.h - 1 - (back < TURF ? back : TURF * 2 - 1 - back);
    s.blit(pic, left, y, { part: { x: 0, y: row, w: pic.w, h: 1 } });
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
      if (d % 2 === 0 || d < reach * 0.3) s.tint(x, y + 22 + d, to - from, 1, [1, 1, d < reach * 0.5 ? 0 : 1]);
    }
  }
  if (!pic) return;
  s.blit(pic, -3, y);
  s.blit(pic, s.w - pic.w + 3, y, { flipX: true });
}

/** A captain, cut off at `floor`. The pictures look to the right; `right` turns them round. */
export function drawCaptain(ui: Ui, team: FactionId, x: number, y: number, floor: number, right = false): void {
  const pic = ui.art.get(teamLook(team).captain);
  if (!pic) return;
  const h = Math.min(pic.h, floor - y);
  if (h > 0) ui.s.blit(pic, x, y, { flipX: right, part: { x: 0, y: 0, w: pic.w, h } });
}

export const captainWidth = (ui: Ui, team: FactionId): number => ui.art.get(teamLook(team).captain)?.w ?? 190;

export const PLATE_W = 200;

/** Name plate with two lines and bones sticking out at the sides. */
export function drawNamePlate(ui: Ui, team: FactionId, x: number, y: number, h: 40 | 48, metal: Metal = 'iron', w = PLATE_W): void {
  const { s } = ui;
  const look = teamLook(team);
  s.blit(boneBar(w + 24, 19), x - 12, y + Math.floor(h / 2) - 10);
  drawFrame(s, x, y, w, h, { fill: 'pit', metal });
  const inner = w - RAIL * 2 - 6;
  const place = fitText(look.place, inner, h === 48 ? ['head', 'text'] : ['text']);
  const nick = fitText(look.nick, inner, ['head', 'text']);
  const gap = place.font === 'head' ? 3 : 4;
  const total = capHeight(place.font) + gap + capHeight(nick.font);
  const top = y + Math.floor((h - total) / 2);
  const mid = x + Math.floor(w / 2);
  const styleOf = (f: FontName): StyleName => (f === 'head' ? 'stone' : 'bone');
  drawText(s, look.place, mid, top, { font: place.font, style: styleOf(place.font), align: 'center' });
  drawText(s, look.nick, mid, top + capHeight(place.font) + gap, { font: nick.font, style: styleOf(nick.font), align: 'center' });
}

const SEGMENT = 11;
const SEGMENTS = 10;
export const METER_W = SEGMENT * SEGMENTS + 6;
export const METER_H = 16;
/** From one rating to the next. */
export const METER_STEP = METER_H + 1;

/** One rating: a small plate with the name and a bar of ten slanted cells. `fill` runs from 0 to 1. */
export function drawMeter(ui: Ui, team: FactionId, label: string, value: number, x: number, y: number, w: number, fill = 1): void {
  const { s } = ui;
  const labelW = w - METER_W + 1;
  drawPlaque(s, x, y, labelW, METER_H, 'iron', 1);
  drawText(s, label, x + Math.floor(labelW / 2), y + 3, { align: 'center' });
  const mx = x + labelW - 1;
  drawPlaque(s, mx, y, METER_W, METER_H, 'iron', 1);
  const { ramp, spark } = teamLook(team);
  const end = Math.round(value * SEGMENT * Math.max(0, Math.min(1, fill)));
  const rows = METER_H - 6;
  s.clip({ x: mx + 3, y: y + 3, w: METER_W - 6, h: rows }, () => {
    for (let row = 0; row < rows; row++) {
      // cells lean to the right, like speed
      const lean = Math.floor((rows - 1 - row) / 2);
      for (let c = -6; c < SEGMENT * SEGMENTS + 6; c++) {
        const line = ((c % SEGMENT) + SEGMENT) % SEGMENT === SEGMENT - 1;
        const edge = row === 0 || row === rows - 1;
        let color = line || edge ? BLACK : PIT;
        if (!line && !edge && c < end - 3) color = row < 3 ? ramp[3] : row < rows - 3 ? ramp[2] : ramp[1];
        else if (!edge && c >= end - 3 && c < end && end > 0) color = row < rows - 3 ? spark : shift(spark, -2);
        s.set(mx + 3 + c + lean - 2, y + 3 + row, color);
      }
    }
  });
}

/**
 * Lightning from `from` to `to`: long strokes to one side, short ones back, a few thin branches.
 * It runs down the picture along `line`, or across it when `across` is set.
 */
export function drawBolt(ui: Ui, line: number, from: number, to: number, version: number, across = false): void {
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
  const light = (side: number, on: number, reach: number, add: readonly [number, number, number]): void => {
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
export function drawTitle(ui: Ui, text: string, o: { mid?: number; y?: number; room?: number; metal?: Metal } = {}): Rect {
  const room = o.room ?? ui.w - 16;
  const font: FontName = textWidth('head', text) + 24 <= room ? 'head' : 'text';
  const w = Math.min(snap(room), snapUp(textWidth(font, text) + 28));
  const mid = o.mid ?? Math.floor((ui.w + ui.safe.left - ui.safe.right) / 2);
  const x = mid - Math.floor(w / 2);
  const y = o.y ?? ui.safe.top + KNOB + 1;
  drawFrame(ui.s, x, y, w, 32, { fill: 'pit', metal: o.metal });
  drawText(ui.s, text, mid, y + (font === 'head' ? 8 : 11), {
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
