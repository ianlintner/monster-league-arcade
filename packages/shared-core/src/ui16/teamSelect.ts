/**
 * Choosing the teams, in the style of the match-up screen: a captain with his name plate on one
 * side, the crests and ratings on the other; in small windows the crests stand two by two.
 */
import { getArena, getFaction, type ArenaId, type FactionId } from '../factions/index';
import { ARENA_PROMPTS, postcard } from './arenaSelect';
import { drawCrest } from './crest';
import { capHeight, drawText, fitText, textWidth } from './font';
import { KNOB, RAIL, drawFrame, drawPlaque, snap, snapUp } from './frame';
import { drawNamePlate, plateMin, plateWidth, tagRows, type Plate } from './nameplate';
import { drawGlow } from './playcard';
import { drawFooter, stripHeight, type Prompt } from './prompt';
import {
  captainWidth,
  drawBackdrop,
  drawCaptain,
  drawFog,
  drawMeter,
  drawTitle,
  meterStep,
  splitColumns,
} from './scenery';
import type { Rect } from './surface';
import { TEAM_IDS, teamRatings } from './teams';
import { drawBust, drawNameTag, drawNumbers, numbersHeight, tagHeight, tagWidth } from './tight';
import { across, hot, type Hot, type Ui } from './ui';

export interface TeamSelectState {
  /** Your own team first, then the opponent. */
  step: 'home' | 'away';
  /** The highlighted team. */
  team: FactionId;
  /** The team that is already chosen and cannot play against itself. */
  taken?: FactionId | null;
  /** Seconds since the highlight moved. */
  moved: number;
  /** The teams there are to choose from; all of them when it is left out. */
  teams?: readonly FactionId[];
}

export const teamsOf = ({ teams = TEAM_IDS }: TeamSelectState): readonly FactionId[] => teams;

export const TEAM_PROMPTS: readonly Prompt[] = ARENA_PROMPTS;
const TITLES = { home: 'PICK YOUR TEAM', away: 'PICK A RIVAL' } as const;
const GAP = 8;
const TITLE_H = 32;
const RATINGS = 4;

export interface TeamSelectLayout {
  hero: { x: number; y: number; right: boolean };
  plate: Plate;
  title: { mid: number; y: number; w: number };
  cards: Rect[];
  bars: { x: number; y: number; w: number };
  /** The star players; only spoken where a low window has no room for them. */
  stars: Rect | null;
  /** The home field, where a tall screen has room for it. */
  home: Rect | null;
}

/** Three star players on their plate. */
const starsHeight = (ui: Ui): number => snapUp((capHeight(ui.plain) + 3) * 3 - 3 + RAIL * 2 + 1);

/** The crest cards around `mid`: six tiles large, five where the column is narrow or low. */
function crestRow(count: number, mid: number, y: number, room: number, low = false): Rect[] {
  const [size, gap] = !low && room >= 48 * 4 + GAP * 3 + 6 ? [48, GAP] : [40, 4];
  // fewer than four stand further apart, so each one has its own place under the title
  const step = size + (count < 4 ? gap * 3 : gap);
  const x = mid - Math.floor((step * (count - 1) + size) / 2);
  return Array.from({ length: count }, (_, i) => ({ x: x + i * step, y, w: size, h: size }));
}

const footerTop = (ui: Ui): number => ui.h - ui.safe.bottom - stripHeight(ui) - 10;

/** Places for the hero, the four crests, the ratings and the star players. */
export function layoutTeamSelect(
  ui: Ui,
  step: 'home' | 'away',
  team: FactionId,
  count = TEAM_IDS.length,
): TeamSelectLayout {
  const footer = footerTop(ui);
  const top = ui.safe.top + KNOB + 1;
  const right = step === 'away';
  const cw = captainWidth(ui, team);
  const bars = RATINGS * meterStep(ui);
  const starsH = starsHeight(ui);
  if (!ui.portrait) {
    const { hero, heroW, side, sideW } = splitColumns(ui, right, 224);
    const [plateW, barsW] = [plateWidth(heroW), plateWidth(sideW)];
    const plateY = footer - 48 - 27;
    const all = footer - top - TITLE_H - bars - 4;
    const starred = all - starsH >= 40;
    const spare = all - (starred ? starsH : 0);
    const low = spare < 48 + 4 * 2;
    const gap = Math.max(0, Math.min(14, Math.floor((spare - (low ? 40 : 48)) / 4)));
    const cards = crestRow(count, side, top + TITLE_H + gap + 4, sideW, low);
    const barsY = cards[0]!.y + cards[0]!.h + gap;
    const x = side - barsW / 2;
    return {
      hero: { x: hero - Math.floor(cw / 2), y: Math.max(1, plateY + 14 - 150), right },
      plate: { x: hero - plateW / 2, y: plateY, w: plateW, h: 48 },
      title: { mid: side, y: top, w: sideW - 12 },
      cards,
      bars: { x, y: barsY, w: barsW },
      stars: starred ? { x, y: barsY + bars + gap, w: barsW, h: starsH } : null,
      home: null,
    };
  }
  const { mid, w: free } = across(ui);
  const w = plateWidth(free);
  const fixed = TITLE_H + 48 + 48 + bars + starsH;
  const seen = Math.min(136, footer - top - fixed - 30);
  let spare = footer - top - fixed - seen;
  const homeH = spare >= 120 ? Math.min(96, snap(spare - 60)) : 0;
  spare -= homeH;
  const gap = Math.max(6, Math.min(24, Math.floor(spare / (homeH ? 6 : 5))));
  const plateY = top + TITLE_H + gap + seen;
  const cards = crestRow(count, mid, plateY + 40 + gap + 4, free);
  const barsY = cards[0]!.y + 48 + gap;
  const starsY = barsY + bars + gap - 4;
  return {
    hero: { x: mid - Math.floor(cw / 2), y: plateY - seen, right },
    plate: { x: mid - w / 2, y: plateY, w, h: 40 },
    title: { mid, y: top, w: free - 16 },
    cards,
    bars: { x: mid - w / 2, y: barsY, w },
    stars: { x: mid - w / 2, y: starsY, w, h: starsH },
    home: homeH ? { x: mid - 76, y: starsY + starsH + gap, w: 152, h: homeH } : null,
  };
}

export interface TightTeamSelect {
  /** Two by two. */
  cards: Rect[];
  bust: Rect | null;
  tag: Rect;
  numbers: Rect;
  stars: Rect | null;
}

const CARD = 40;
const BLOCK = CARD * 2 + KNOB * 2;

/** The form for windows too small for the big one; null where that one fits. */
export function tightTeamSelect(ui: Ui, count = TEAM_IDS.length): TightTeamSelect | null {
  const footer = footerTop(ui);
  const top = ui.safe.top + KNOB + 1 + TITLE_H;
  const bars = RATINGS * meterStep(ui);
  const starsH = starsHeight(ui);
  if (ui.portrait) {
    if (footer - top - 48 - 48 - bars - starsH - 30 >= 60) return null;
  } else {
    const { heroW, sideW } = splitColumns(ui, false, 224);
    const wide = sideW >= CARD * 4 + 20 && plateWidth(heroW) >= plateMin(ui);
    if (wide && footer - top - bars - 4 >= CARD + 4) return null;
  }
  const y = top + KNOB + 5;
  const numbersH = numbersHeight(ui, RATINGS);
  const tagH = tagHeight(ui);
  const x = ui.safe.left + KNOB + 1;
  const side = x + BLOCK + KNOB + 1;
  const sideW = ui.w - ui.safe.right - 2 - side;
  // the star players only where a captain keeps 56 rows, too
  const starred = footer - starsH - 6 - y - tagH - 3 >= 56 + numbersH;
  const end = starred ? footer - starsH - 6 : footer;
  const under = end - y >= BLOCK + 8 + numbersH;
  const numbers = under
    ? { x: x - 1, y: end - numbersH, w: BLOCK + 2, h: numbersH }
    : { x: side, y: end - numbersH, w: sideW, h: numbersH };
  const tagY = (under ? end : numbers.y - 3) - tagH;
  const tagW = Math.min(sideW, Math.max(tagWidth(ui), 128));
  const room = tagY + 8 - (y - 4);
  const { mid, w: free } = across(ui);
  const starsW = snap(Math.min(240, free - 12));
  return {
    cards: Array.from({ length: count }, (_, i) => ({
      x: x + (i % 2) * (CARD + KNOB * 2),
      y: y + (i >> 1) * (CARD + KNOB * 2),
      w: CARD,
      h: CARD,
    })),
    bust: room >= 56 ? { x: side, y: y - 4, w: sideW, h: room } : null,
    tag: { x: side + ((sideW - tagW) >> 1), y: tagY, w: tagW, h: tagH },
    numbers,
    stars: starred ? { x: mid - starsW / 2, y: end + 6, w: starsW, h: starsH } : null,
  };
}

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

export function drawTeamSelect(
  ui: Ui,
  st: TeamSelectState,
  t: number,
  prompts: readonly Prompt[] = TEAM_PROMPTS,
): Hot[] {
  const tight = tightTeamSelect(ui, teamsOf(st).length);
  drawBackdrop(ui, Math.round(ui.h * 0.295), 1);
  const hots = tight ? small(ui, st, tight) : large(ui, st, t);
  return [...hots, ...drawFooter(ui, prompts)];
}

function small(ui: Ui, st: TeamSelectState, at: TightTeamSelect): Hot[] {
  const right = st.step === 'away';
  const slide = ui.calm ? 0 : Math.round((1 - ease(st.moved / 0.22)) * ui.w * 0.5);
  if (at.bust) drawBust(ui, st.team, at.bust, right, slide);
  drawTitle(ui, TITLES[st.step]);
  drawNameTag(ui, st.team, at.tag.x, at.tag.y, at.tag.w);
  drawNumbers(ui, at.numbers, [st.team], RATINGS);
  if (at.stars) stars(ui, st.team, at.stars);
  // the tag on your own team hangs into the gap below its card, so its face stays free
  const teams = teamsOf(st);
  return at.cards.flatMap((box, i) => crestCard(ui, st, teams[i]!, box, 0, box.y + CARD + 4));
}

function large(ui: Ui, st: TeamSelectState, t: number): Hot[] {
  const teams = teamsOf(st);
  const at = layoutTeamSelect(ui, st.step, st.team, teams.length);
  const faction = getFaction(st.team);
  const slide = ui.calm
    ? 0
    : Math.round((1 - ease(st.moved / 0.22)) * ui.w * 0.5) * (at.hero.right ? 1 : -1);
  drawCaptain(ui, st.team, at.hero.x + slide, at.hero.y, at.plate.y + 24, at.hero.right);
  drawFog(ui, at.plate.y - 6, 40, t);
  const { plate } = at;
  drawNamePlate(ui, st.team, plate, 'steel', Math.round(slide / 3));
  if (!ui.portrait) {
    const kind = faction.species.toUpperCase();
    const font = ui.plain;
    const w = textWidth(font, kind) + 26;
    const x = plate.x + Math.floor((plate.w - w) / 2);
    const h = tagRows(ui);
    drawPlaque(ui.s, x, plate.y + plate.h + 4, w, h);
    const y = plate.y + plate.h + 4 + ((h - capHeight(font)) >> 1);
    drawText(ui.s, kind, x + 13, y, { font, style: 'gold' });
  }
  drawTitle(ui, TITLES[st.step], { mid: at.title.mid, y: at.title.y, room: at.title.w });
  const hots = at.cards.flatMap((box, i) => crestCard(ui, st, teams[i]!, box, 4, at.bars.y));
  teamRatings(st.team).forEach((r, i) => {
    const fill = ui.calm ? 1 : ease((st.moved - i * 0.04) / 0.3);
    const y = at.bars.y + i * meterStep(ui);
    drawMeter(ui, st.team, r.label, r.value, at.bars.x, y, at.bars.w, fill);
  });
  if (at.stars) stars(ui, st.team, at.stars);
  if (at.home) homeField(ui, faction.homeArena, at.home);
  return hots;
}

/** One team's crest. The chosen card stands out by `lift`; a tag on it ends above row `below`. */
function crestCard(
  ui: Ui,
  st: TeamSelectState,
  id: FactionId,
  box: Rect,
  lift: number,
  below: number,
): Hot[] {
  const { s } = ui;
  const on = id === st.team;
  const taken = id === st.taken;
  const y = box.y - (on ? lift : 0);
  if (on) drawGlow(ui, { ...box, y });
  drawFrame(s, box.x, y, box.w, box.h, { metal: on ? 'gold' : 'iron', fill: 'pit' });
  const inset = Math.floor((box.w - 32) / 2);
  drawCrest(s, ui.art, id, 32, box.x + inset, y + inset - 1);
  if (!on) s.shade(box.x + RAIL, y + RAIL, box.w - RAIL * 2, box.h - RAIL * 2, taken ? 3 : 1);
  if (taken) {
    // a tag that hangs below the card, clear of the face and of the ratings
    const font = ui.plain;
    const h = capHeight(font) + 8;
    const w = textWidth(font, 'YOU') + 14;
    const tag = Math.min(y + box.h - 7, below - h - 1);
    const mid = box.x + Math.floor(box.w / 2);
    drawPlaque(s, mid - (w >> 1), tag, w, h);
    drawText(s, 'YOU', mid, tag + 4, { font, align: 'center', style: 'gold' });
  }
  // nobody plays against himself: your own team is on show there, not on offer
  return taken ? [] : hot(ui, `team:${id}`, { ...box, y });
}

function stars(ui: Ui, id: FactionId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const step = capHeight(ui.plain) + 3;
  const top = box.y + Math.floor((box.h - step * 3 + 3) / 2);
  getFaction(id).stars.forEach((p, i) => {
    const { font } = fitText(p.name, box.w - 46, [ui.plain, ui.fine]);
    const y = top + i * step;
    drawText(ui.s, p.position, box.x + 12, y, { font: ui.plain, style: 'gold' });
    const low = (capHeight(ui.plain) - capHeight(font)) >> 1;
    drawText(ui.s, p.name, box.x + 36, y + low, { font });
  });
}

function homeField(ui: Ui, id: ArenaId, box: Rect): void {
  drawFrame(ui.s, box.x, box.y, box.w, box.h, { fill: 'pit' });
  const [w, h] = [box.w - RAIL * 2, box.h - RAIL * 2];
  postcard(ui, id, { x: box.x + RAIL, y: box.y + RAIL, w, h }, 0);
  const name = getArena(id).name.toUpperCase();
  const font = ui.plain;
  const plate = textWidth(font, name) + 24;
  const x = box.x + Math.floor((box.w - plate) / 2);
  const [y, high] = [box.y + box.h - 13, tagRows(ui)];
  drawPlaque(ui.s, x, y, plate, high);
  drawText(ui.s, name, x + 12, y + ((high - capHeight(font)) >> 1), { font });
}
