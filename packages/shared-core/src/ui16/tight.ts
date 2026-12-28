/**
 * Pieces for small windows, where big plates, rating bars and whole captains do not fit: a captain
 * from the chest up, a name on a small plate, and ratings as numbers.
 */
import type { FactionId } from '../factions/index';
import { capHeight, drawText, textWidth } from './font';
import { drawPlaque, type Metal } from './frame';
import { sinking } from './scenery';
import type { Rect } from './surface';
import { TEAM_IDS, teamLook, teamRatings } from './teams';
import type { Ui } from './ui';

/** Where the face is in every captain's picture, counted from the side he does not look to. */
export const FACE_X = 128;

/** A captain cut to `box`, with his face in the middle of it. `right` turns him round. */
export function drawBust(ui: Ui, team: FactionId, box: Rect, right: boolean, dx = 0): void {
  const rows = ui.art.get(teamLook(team).captain)?.h ?? 0;
  const pic = sinking(ui, team, Math.min(rows, box.h), right);
  if (!pic) return;
  const x = box.x + Math.floor(box.w / 2) - (right ? pic.w - FACE_X : FACE_X) + dx;
  ui.s.clip(box, () => ui.s.blit(pic, x, box.y + box.h - pic.h));
}

const LINE = 3;
/** Rim and air of a plate, on both sides together. */
const RIM = 12;
export const tagHeight = (ui: Ui): number => capHeight(ui.fine) * 2 + LINE + RIM;

/** Widest line that a team's name needs in small print, with the rims of its plate. */
export const tagWidth = (ui: Ui): number =>
  Math.max(
    ...TEAM_IDS.flatMap((id) => [teamLook(id).place, teamLook(id).nick]).map((t) =>
      textWidth(ui.fine, t),
    ),
  ) + 8;

/** A team's name on two lines on a small plate. */
export function drawNameTag(
  ui: Ui,
  team: FactionId,
  x: number,
  y: number,
  w: number,
  metal: Metal = 'iron',
): void {
  const { place, nick } = teamLook(team);
  const font = ui.fine;
  drawPlaque(ui.s, x, y, w, tagHeight(ui), metal);
  const mid = x + Math.floor(w / 2);
  drawText(ui.s, place, mid, y + RIM / 2, { font, align: 'center' });
  const low = y + RIM / 2 + capHeight(font) + LINE;
  drawText(ui.s, nick, mid, low, { font, align: 'center', style: 'gold' });
}

export const numberStep = (ui: Ui): number => capHeight(ui.fine) + 4;
export const numbersHeight = (ui: Ui, rows: number): number => rows * numberStep(ui) + RIM - 2;

/**
 * Ratings as numbers on a plate: one team's behind each word, or two teams' on both sides of it with
 * the better one in gold.
 */
export function drawNumbers(
  ui: Ui,
  box: Rect,
  teams: readonly [FactionId, FactionId?],
  rows: number,
): void {
  const font = ui.fine;
  drawPlaque(ui.s, box.x, box.y, box.w, numbersHeight(ui, rows));
  const [one, two] = teams;
  const rival = two && teamRatings(two);
  teamRatings(one)
    .slice(0, rows)
    .forEach((r, i) => {
      const y = box.y + (RIM + 2) / 2 + i * numberStep(ui);
      const other = rival?.[i]?.value;
      const [left, right] = [box.x + 9, box.x + box.w - 9];
      const gold = (a: number, b: number): 'gold' | 'bone' => (a > b ? 'gold' : 'bone');
      if (other === undefined) {
        drawText(ui.s, r.label, left, y, { font });
        drawText(ui.s, String(r.value), right, y, { font, align: 'right', style: 'gold' });
        return;
      }
      drawText(ui.s, String(r.value), left, y, { font, style: gold(r.value, other) });
      drawText(ui.s, r.label, box.x + Math.floor(box.w / 2), y, { font, align: 'center' });
      const style = gold(other, r.value);
      drawText(ui.s, String(other), right, y, { font, align: 'right', style });
    });
}
