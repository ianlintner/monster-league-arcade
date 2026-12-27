/**
 * What the menu screens share with the match-up picture: the night stadium, the captains, name
 * plates with bones, rating bars and the lightning between two teams.
 */
import type { FactionId } from '../factions/index';
import { grain } from './carve';
import { BLACK, IRON, PIT, PLUM, ink, shift, type Ink } from './colors';
import { capHeight, drawText, fitText, textWidth, type FontName, type StyleName } from './font';
import { KNOB, RAIL, boneBar, cached, drawFrame, drawPlaque, type Metal } from './frame';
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

export const PLATE_W = 192;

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

/** Lightning from top to bottom: long strokes to the left, short ones back, two thin branches. */
export function drawBolt(ui: Ui, x: number, y0: number, y1: number, version: number): void {
  const { s } = ui;
  const dice = (n: number, seed: number): number => grain(n, version, seed);
  const points: [number, number][] = [[x + 10, y0]];
  for (let n = 0, [px, py] = points[0]!; py < y1; n++) {
    const line = x + 10 - (18 * (py - y0)) / (y1 - y0);
    const left = n % 2 === 0;
    px += (left ? -7 - dice(n, 81) * 7 : 4 + dice(n, 81) * 5) + (line - px) * 0.3;
    py += left ? 12 + dice(n, 82) * 12 : 6 + dice(n, 82) * 8;
    points.push([Math.round(px), Math.min(y1, Math.round(py))]);
  }
  const stroke = (thick: number, c: Ink): void => {
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1]!;
      const [bx, by] = points[i]!;
      const dx = -Math.floor(thick / 2);
      s.line(ax + dx, ay, bx + dx, by, c, thick);
    }
  };
  // warm light on whatever is behind, row by row
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    for (let y = ay; y < by; y++) {
      const at = Math.round(ax + ((bx - ax) * (y - ay)) / (by - ay));
      s.tint(at - 10, y, 20, 1, [1, 0, 0]);
      s.tint(at - 6, y, 12, 1, [1, 1, 0]);
    }
    // a thin branch from some of the outer corners
    if (i % 4 === 3) {
      const reach = 8 + Math.floor(dice(i, 86) * 9);
      s.line(ax, ay, ax - Math.floor(reach * 0.7), ay + reach, ink('610'), 2);
      s.line(ax, ay, ax - Math.floor(reach * 0.35), ay + Math.floor(reach / 2), ink('750'), 1);
    }
  }
  stroke(5, ink('610'));
  stroke(3, ink('740'));
  stroke(2, ink('775'));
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

/** Headline on a hanging plate at the top middle. Returns its box. */
export function drawTitle(ui: Ui, text: string, dy = 0): Rect {
  const font: FontName = textWidth('head', text) + 40 <= ui.w ? 'head' : 'text';
  const w = Math.ceil((textWidth(font, text) + 28) / 8) * 8;
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  const y = ui.safe.top + KNOB + 1 + dy;
  drawFrame(ui.s, x, y, w, 32, { fill: 'pit' });
  drawText(ui.s, text, x + Math.floor(w / 2), y + RAIL + (font === 'head' ? 3 : 6), {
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
