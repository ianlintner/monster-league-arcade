/**
 * The score bar: crests, scores, quarter or period, clock, and a tab for down and distance (or a
 * power play). At most 26 pixels tall, and the only thing on screen while the ball is in play.
 */
import type { FactionId } from '../factions/index';
import { BLACK, BONE, IRON, PLUM } from './colors';
import { carve, grain } from './carve';
import { MEDAL, drawCrest, drawMedallion } from './crest';
import { drawLed, drawText, ledWidth, textWidth, type FontName, type StyleName } from './font';
import { FINIAL, boneUpright, cached, pit } from './frame';
import { BALL_MARK } from './icons';
import { bitmap, type Bitmap, type Rect } from './surface';
import { teamLook } from './teams';
import type { Ui } from './ui';

export interface BarSide {
  team: FactionId;
  score: number;
  /** 0 to 1 while a new score flashes. */
  flash?: number;
}

export interface BarState {
  home: BarSide;
  away: BarSide;
  /** Who has the ball; left out in hockey. */
  ball?: 'home' | 'away' | null;
  /** 1ST, 2ND, OT. */
  period: string;
  /** 1:47 */
  clock: string;
  /** 3RD & 6, POWER PLAY. An empty tab is not drawn. */
  tab?: string;
}

export const BAR_H = 26;
const RAIL_H = 5;
const TOP = 1;
const BOX_H = 24;

/** Rail for the bar: outline, broken highlight, face, dark underside, outline. */
function thinRail(version: number, low: boolean): Bitmap {
  return cached(`thin/${version}/${low}`, () => {
    const out = bitmap(8, RAIL_H);
    for (let x = 0; x < 8; x++) {
      const g = grain(x, version, low ? 8 : 7);
      out.data[x] = BLACK;
      out.data[8 + x] = IRON[g > 0.8 ? 0 : g < 0.3 ? 3 : 2]!;
      out.data[16 + x] = IRON[g < 0.2 ? 5 : g > 0.7 ? 3 : 4]!;
      out.data[24 + x] = IRON[low ? 6 : 5]!;
      out.data[32 + x] = BLACK;
    }
    return out;
  });
}

function box(ui: Ui, x: number, w: number, y: number): void {
  const { s } = ui;
  s.shade(x + 2, y + TOP + BOX_H, w - 2, 1, 3);
  pit(s, x + 3, y + TOP + RAIL_H, w - 6, BOX_H - RAIL_H * 2);
  s.clip({ x: x + 2, y, w: w - 4, h: BAR_H }, () => {
    for (let n = 0; n * 8 < w; n++) {
      s.blit(thinRail(Math.floor(grain(n, 1, 9) * 5), false), x + n * 8, y + TOP);
      s.blit(thinRail(Math.floor(grain(n, 2, 9) * 5), true), x + n * 8, y + TOP + BOX_H - RAIL_H);
    }
  });
  // clipped end walls
  for (const [ex, dir] of [
    [x, 1],
    [x + w - 1, -1],
  ] as const) {
    for (let row = 2; row < BOX_H - 2; row++) {
      s.set(ex, y + TOP + row, BLACK);
      s.set(ex + dir, y + TOP + row, IRON[row < 8 ? 2 : 4]!);
      s.set(ex + dir * 2, y + TOP + row, IRON[5]!);
      s.set(ex + dir * 3, y + TOP + row, BLACK);
    }
    s.set(ex + dir, y + TOP + 1, BLACK);
    s.set(ex + dir, y + TOP + BOX_H - 2, BLACK);
  }
  // bone caps on the four corners
  const cap = (low: boolean): Bitmap =>
    cached(`cap/${low}`, () =>
      carve(9, 9, [{ kind: 'knob', x: 4.5, y: 4.5, rx: 3.4, ry: 3 }], {
        ramp: BONE,
        seed: low ? 3 : 4,
      }),
    );
  for (const cx of [x - 1, x + w - 8]) {
    s.blit(cap(false), cx, y - 1);
    s.blit(cap(true), cx, y + BAR_H - 8);
  }
}

interface Plan {
  finials: boolean;
  rings: boolean;
  /** Bones between the parts; thin lines on the smallest phones. */
  bones: boolean;
  /** Shorter words, in the smallest letters that are still easy to read on this screen. */
  brief: boolean;
  pad: number;
}
/** From roomy to tight; the first one that fits is taken. */
const PLANS: readonly Plan[] = [
  { finials: true, rings: true, bones: true, brief: false, pad: 12 },
  { finials: true, rings: true, bones: true, brief: false, pad: 6 },
  { finials: false, rings: true, bones: true, brief: false, pad: 4 },
  { finials: false, rings: true, bones: true, brief: false, pad: 2 },
  { finials: false, rings: false, bones: true, brief: false, pad: 2 },
  { finials: false, rings: false, bones: false, brief: false, pad: 4 },
  { finials: false, rings: false, bones: false, brief: true, pad: 6 },
  { finials: false, rings: false, bones: false, brief: true, pad: 2 },
];
const BRIEF: readonly (readonly [string, string])[] = [
  ['INCHES', 'IN'],
  ['POWER PLAY', 'PWR PLAY'],
];

const DIVIDER = 9;
const digits = (n: number): string => String(Math.max(0, Math.floor(n)));

interface Piece {
  w: number;
  draw: (x: number) => void;
}

function pieces(ui: Ui, st: BarState, plan: Plan, y: number): Piece[] {
  const { s, art } = ui;
  const textY = y + 8;
  const thin: Piece = {
    w: 4,
    draw: (x) => {
      s.rect(x, y + 7, 1, 12, BLACK);
      s.rect(x + 1, y + 7, 1, 12, IRON[2]!);
      s.rect(x + 2, y + 7, 1, 12, IRON[5]!);
      s.rect(x + 3, y + 7, 1, 12, PLUM);
    },
  };
  const bone: Piece = plan.bones
    ? { w: DIVIDER, draw: (x) => s.blit(boneUpright(BAR_H, DIVIDER), x, y) }
    : thin;
  const side = (who: 'home' | 'away'): Piece[] => {
    const t = st[who];
    const crest: Piece = plan.rings
      ? { w: MEDAL.w, draw: (x) => drawMedallion(s, art, t.team, x, y) }
      : {
          w: 20,
          draw: (x) => {
            s.rect(x, y + 5, 20, 16, teamLook(t.team).ramp[0]);
            drawCrest(s, art, t.team, 16, x + 2, y + 5);
          },
        };
    const text = digits(t.score);
    const room = Math.max(textWidth('text', '00'), textWidth('text', text)) + plan.pad;
    const style: StyleName =
      (t.flash ?? 0) > 0 && Math.floor((t.flash ?? 0) * 10) % 2 === 0 ? 'gold' : 'bone';
    const score: Piece = {
      w: room,
      draw: (x) => {
        drawText(s, text, x + Math.floor(room / 2), textY, { align: 'center', style });
        if (st.ball === who) s.blit(BALL_MARK, x - (plan.rings ? 9 : 8), y + BAR_H - 7);
      },
    };
    return [crest, score];
  };
  const font: FontName = plan.brief ? ui.fine : 'text';
  const words = (text: string): Piece => ({
    w: textWidth(font, text) + plan.pad,
    draw: (x) =>
      drawText(s, text, x + Math.floor(plan.pad / 2), textY + (font === 'small' ? 1 : 0), { font }),
  });
  const clock: Piece = {
    w: Math.max(ledWidth('0:00'), ledWidth(st.clock)) + Math.max(6, plan.pad),
    draw: (x) => {
      const room = Math.max(6, plan.pad);
      const lamp = ledWidth(st.clock);
      const at = x + Math.floor(room / 2);
      s.rect(at - 3, y + 6, lamp + 6, 14, BLACK);
      drawLed(s, st.clock, at, y + 7);
    },
  };
  const out = [...side('home'), bone, ...side('away'), bone, words(st.period), thin, clock];
  const tab = plan.brief
    ? BRIEF.reduce((t, [long, short]) => t.replace(long, short), st.tab ?? '')
    : st.tab;
  if (tab) out.push(bone, words(tab));
  return out;
}

/** Draw the bar at the top middle. Returns the box it takes. */
export function drawScoreBar(ui: Ui, st: BarState, dy = 0): Rect {
  const y = ui.safe.top + 2 + dy;
  const edge = 5;
  const room = ui.w - ui.safe.left - ui.safe.right - 2;
  let plan = PLANS[0]!;
  let list: Piece[] = [];
  let width = 0;
  for (plan of PLANS) {
    list = pieces(ui, st, plan, y);
    width = list.reduce((n, p) => n + p.w, 0) + edge * 2;
    if (width + (plan.finials ? 18 : 0) <= room) break;
  }
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - width) / 2);
  if (plan.finials) {
    ui.s.blit(FINIAL, x - 9, y + 6);
    ui.s.blit(FINIAL, x + width - 1, y + 6, { flipX: true });
  }
  box(ui, x, width, y);
  let cx = x + edge;
  for (const p of list) {
    p.draw(cx);
    cx += p.w;
  }
  return { x, y, w: width, h: BAR_H };
}

const PERIODS = ['', '1ST', '2ND', '3RD', '4TH'];
export const periodName = (n: number, last = 4): string =>
  n > last ? 'OT' : (PERIODS[n] ?? `${n}TH`);

/** 107 seconds is 1:47. */
export function clockText(seconds: number): string {
  const t = Math.max(0, Math.ceil(seconds - 1e-6));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** 3RD & 6, 1ST & GOAL, 4TH & INCHES. */
export function downText(down: number, toGo: number, los = 0): string {
  const where = los + toGo >= 100 ? 'GOAL' : toGo < 1 ? 'INCHES' : String(Math.round(toGo));
  return `${PERIODS[down] ?? `${down}TH`} & ${where}`;
}
