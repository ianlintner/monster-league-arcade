/** The match-up screen: two captains, lightning, names and three ratings each. */
import type { FactionId } from '../factions/index';
import { snap } from './frame';
import { PLATE_W, drawNamePlate } from './nameplate';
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
import { teamRatings } from './teams';
import type { Hot, Ui } from './ui';

export interface MatchUp {
  home: FactionId;
  away: FactionId;
  prompts?: readonly Prompt[];
}

const PROMPTS: readonly Prompt[] = [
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
  const half = Math.floor(ui.w / 2);
  const h: 40 | 48 = ui.h >= 264 ? 48 : 40;
  const barsY = footer - SHOWN * meterStep(ui);
  const plateY = barsY - h - 4;
  const cy = Math.max(1, plateY + TUCK - CAPTAIN_H);
  // plates sit in the middle of their half but never under the lightning
  const w = Math.min(PLATE_W, snap(half - 18));
  const inset = Math.max(10, Math.floor((half - 10 - w) / 2));
  const place = (team: FactionId, right: boolean): Half => {
    const px = right ? ui.w - inset - w : inset;
    const cw = captainWidth(ui, team);
    const cx = Math.max(-6, Math.floor((half - 24 - cw) / 2));
    return {
      cx: right ? ui.w - cw - cx : cx,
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
  const at = { x: Math.floor((ui.w - PLATE_W) / 2), w: PLATE_W };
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

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

export function drawMatchUp(ui: Ui, m: MatchUp, t: number): Hot[] {
  const at = layoutMatchUp(ui, m.home, m.away);
  const midX = Math.floor(ui.w / 2);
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
  }
  return drawFooter(ui, m.prompts ?? PROMPTS);
}
