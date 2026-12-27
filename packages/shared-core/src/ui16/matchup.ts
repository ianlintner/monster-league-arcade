/** The match-up screen: two captains, lightning, names and three ratings each. */
import type { FactionId } from '../factions/index';
import { drawText } from './font';
import { snap } from './frame';
import { PLATE_W, drawNamePlate, plateMin, plateWidth } from './nameplate';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import {
  captainWidth,
  drawBackdrop,
  drawBolt,
  drawCaptain,
  drawFog,
  drawMeter,
  meterStep,
} from './scenery';
import type { Rect } from './surface';
import { teamRatings } from './teams';
import { drawBust, drawNameTag, drawNumbers, numbersHeight, tagHeight, tagWidth } from './tight';
import { across, type Hot, type Ui } from './ui';

export interface MatchUp {
  home: FactionId;
  away: FactionId;
  prompts?: readonly Prompt[];
}

export const MATCHUP_PROMPTS: readonly Prompt[] = [
  { button: 'A', label: 'KICK OFF' },
  { button: 'B', label: 'BACK' },
];
/** Ratings shown here; team select shows all four. */
const SHOWN = 3;
const CAPTAIN_H = 150;
/** The plate covers the last rows of a captain. */
const TUCK = 14;
const VS_H = 66;

export interface Half {
  /** Captain's top left. */
  cx: number;
  cy: number;
  plate: { x: number; y: number; w: number; h: 40 | 48 };
  bars: { x: number; y: number; w: number };
}

export interface MatchUpLayout {
  home: Half;
  away: Half;
  /** Top row of the letters VS. */
  vs: number;
}

/** Places for both teams. Side by side on wide screens, one above the other on upright phones. */
export function layoutMatchUp(ui: Ui, home: FactionId, away: FactionId): MatchUpLayout {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  return ui.portrait ? upright(ui, home, away, footer) : sideways(ui, home, away, footer);
}

function sideways(ui: Ui, home: FactionId, away: FactionId, footer: number): MatchUpLayout {
  const { x: left, w: free } = across(ui);
  const half = Math.floor(free / 2);
  const h: 40 | 48 = ui.h >= 264 ? 48 : 40;
  const barsY = footer - SHOWN * meterStep(ui);
  const plateY = barsY - h - 4;
  const cy = Math.max(1, plateY + TUCK - CAPTAIN_H);
  // plates sit in the middle of their half but never under the lightning
  const w = Math.min(PLATE_W, snap(half - 18));
  const inset = Math.max(10, Math.floor((half - 10 - w) / 2));
  const place = (team: FactionId, right: boolean): Half => {
    const px = left + (right ? free - inset - w : inset);
    const cw = captainWidth(ui, team);
    const cx = Math.max(-6, Math.floor((half - 24 - cw) / 2));
    return {
      cx: left + (right ? free - cw - cx : cx),
      cy,
      plate: { x: px, y: plateY, w, h },
      bars: { x: px, y: barsY, w },
    };
  };
  return { home: place(home, false), away: place(away, true), vs: plateY - VS_H - 1 };
}

function upright(ui: Ui, home: FactionId, away: FactionId, footer: number): MatchUpLayout {
  const top = ui.safe.top + 4;
  const bars = SHOWN * meterStep(ui);
  const under = 40 + 5 + bars;
  const full = CAPTAIN_H - TUCK;
  const spare = footer - top - 2 * (under + full);
  // the letters get their own row; captains give up rows only when the screen is short
  const row = Math.max(46, Math.min(VS_H + 6, spare));
  const seen = Math.min(full, Math.floor((footer - top - row) / 2) - under);
  const rest = Math.max(0, footer - top - row - 2 * (under + seen));
  const { mid, w: free } = across(ui);
  const w = plateWidth(free);
  const at = { x: mid - w / 2, w };
  const place = (team: FactionId, y: number, low: boolean): Half => ({
    cx: low ? ui.w - captainWidth(ui, team) - 4 : 4,
    cy: y,
    plate: { ...at, y: y + seen, h: 40 },
    bars: { ...at, y: y + seen + 45 },
  });
  const first = place(home, top + Math.floor(rest / 2), false);
  const end = first.bars.y + bars;
  return {
    home: first,
    away: place(away, end + row + Math.ceil(rest / 2), true),
    vs: end + 3 + Math.floor(rest / 4),
  };
}

export interface TightMatchUp {
  busts: readonly [Rect, Rect];
  tags: readonly [Rect, Rect];
  numbers: Rect;
  /** Row of the letters VS, and whether there is room for the painted ones. */
  vs: number;
  painted: boolean;
}

/** Both captains from the chest up, side by side, for windows too small for the rest; else null. */
export function tightMatchUp(ui: Ui): TightMatchUp | null {
  const footer = ui.h - ui.safe.bottom - stripHeight(ui) - 10;
  const { x: left, mid, w: free } = across(ui);
  const half = Math.floor(free / 2);
  if (ui.portrait) {
    const two = 2 * (45 + SHOWN * meterStep(ui));
    if (footer - ui.safe.top - 4 - two - 46 >= 2 * 48) return null;
  } else if (snap(half - 18) >= plateMin(ui)) return null;
  const numbersY = footer - numbersHeight(ui, SHOWN);
  const tagY = numbersY - tagHeight(ui) - 3;
  const top = ui.safe.top + 2;
  const bust = (x: number): Rect => ({ x, y: top, w: half - 1, h: tagY + 8 - top });
  const w = Math.min(half - 1, Math.max(tagWidth(ui), 120));
  const tag = (x: number): Rect => ({ x: x - (w >> 1), y: tagY, w, h: tagHeight(ui) });
  const painted = tagY - top >= VS_H + 40;
  const wide = Math.min((free - 4) & ~1, 240);
  return {
    busts: [bust(left), bust(left + free - half + 1)],
    tags: [tag(left + (half >> 1)), tag(left + free - (half >> 1))],
    numbers: { x: mid - wide / 2, y: numbersY, w: wide, h: footer - numbersY },
    vs: painted ? tagY - VS_H - 2 : tagY - 20,
    painted,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

function drawTight(ui: Ui, m: MatchUp, at: TightMatchUp, t: number): Hot[] {
  drawBackdrop(ui, Math.round(ui.h * 0.295));
  const midX = across(ui).mid;
  const from = ui.calm ? 0 : Math.round((1 - ease(t / 0.35)) * ui.w * 0.6);
  drawBust(ui, m.home, at.busts[0], false, -from);
  drawBust(ui, m.away, at.busts[1], true, from);
  if (ui.calm || t > 0.32) drawBolt(ui, midX - 2, 0, at.tags[0].y + 10, 2);
  drawNameTag(ui, m.home, at.tags[0].x - from, at.tags[0].y, at.tags[0].w);
  drawNameTag(ui, m.away, at.tags[1].x + from, at.tags[1].y, at.tags[1].w);
  drawNumbers(ui, at.numbers, [m.home, m.away], SHOWN);
  const vs = at.painted ? ui.art.get('vs') : null;
  if (vs) {
    ui.s.blit(vs, midX - Math.floor(vs.w / 2), at.vs);
    ui.s.note('picture', midX - Math.floor(vs.w / 2), at.vs, vs.w, vs.h);
  } else drawText(ui.s, 'VS', midX, at.vs, { font: 'head', style: 'goldStone', align: 'center' });
  return drawFooter(ui, m.prompts ?? MATCHUP_PROMPTS);
}

export function drawMatchUp(ui: Ui, m: MatchUp, t: number): Hot[] {
  const tight = tightMatchUp(ui);
  if (tight) return drawTight(ui, m, tight, t);
  const at = layoutMatchUp(ui, m.home, m.away);
  const midX = across(ui).mid;
  const sides = [
    { team: m.home, half: at.home, right: false },
    { team: m.away, half: at.away, right: true },
  ];
  /** Everything slides in from its own side. */
  const slide = (right: boolean, from: number, length: number): number =>
    ui.calm ? 0 : Math.round((1 - ease((t - from) / length)) * ui.w * 0.6) * (right ? 1 : -1);
  drawBackdrop(ui, Math.round(ui.h * 0.295));
  const strike = ui.calm || t > 0.32;
  const flicker = !ui.calm && Math.floor(t * 7) % 6 === 0;
  const shape = flicker ? 5 : 2;
  if (strike && !ui.portrait) drawBolt(ui, midX - 2, 0, ui.h - stripHeight(ui) - 6, shape);
  for (const { team, half, right } of sides)
    drawCaptain(ui, team, half.cx + slide(right, 0, 0.35), half.cy, half.plate.y + 24, right);
  for (const half of ui.portrait ? [at.home, at.away] : [at.home])
    drawFog(ui, half.plate.y - 6, half.bars.y - half.plate.y - 16, t + half.cy);
  // one above the other: the lightning runs across, between the two
  if (strike && ui.portrait) drawBolt(ui, at.vs + Math.floor(VS_H / 2), 0, ui.w, shape, true);
  for (const { team, half, right } of sides) {
    const { x: px, y: py, w, h } = half.plate;
    drawNamePlate(ui, team, px + slide(right, 0.12, 0.3), py, h, 'steel', w);
    teamRatings(team)
      .slice(0, SHOWN)
      .forEach((r, i) => {
        const x = half.bars.x + slide(right, 0.2 + i * 0.05, 0.3);
        const fill = ui.calm ? 1 : ease((t - 0.5 - i * 0.08) / 0.5);
        drawMeter(
          ui,
          team,
          r.label,
          r.value,
          x,
          half.bars.y + i * meterStep(ui),
          half.bars.w,
          fill,
        );
      });
  }
  const vs = ui.art.get('vs');
  if (vs && strike) {
    // the letters land with a short knock
    const knock = ui.calm ? 0 : Math.max(0, Math.round((0.42 - t) * 60));
    if (!ui.calm && t < 0.46) ui.s.tint(0, 0, ui.w, ui.h, [2, 2, 2]);
    ui.s.blit(vs, midX - Math.floor(vs.w / 2), at.vs - knock);
    ui.s.note('picture', midX - Math.floor(vs.w / 2), at.vs - knock, vs.w, vs.h);
  }
  return drawFooter(ui, m.prompts ?? MATCHUP_PROMPTS);
}
