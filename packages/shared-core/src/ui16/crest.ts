/** Team crests at 16, 32 and 64 pixels, and the round medallion that holds one. */
import type { FactionId } from '../factions/index';
import type { Art } from './art';
import { carve, grain } from './carve';
import { BLACK, IRON, type Ink } from './colors';
import { CREST16 } from './crest16';
import { cached } from './frame';
import type { BlitOptions, Bitmap, Surface } from './surface';
import { teamLook } from './teams';

export type CrestSize = 16 | 32 | 64;

export function drawCrest(
  s: Surface,
  art: Art,
  team: FactionId,
  size: CrestSize,
  x: number,
  y: number,
  o: Pick<BlitOptions, 'flipX' | 'flat'> = {},
): void {
  s.note('picture', x, y, size, size);
  const sheet = size === 16 ? null : art.get(`crests-${size}`);
  if (sheet) {
    s.blit(sheet, x, y, { ...o, part: { x: teamLook(team).crest * size, y: 0, w: size, h: size } });
  } else {
    // the small one stands in, centred, until the painted sheet has loaded
    const by = (size - 16) / 2;
    s.blit(CREST16[team], x + by, y + by, o);
  }
}

/** Oval iron ring around a team-coloured field. */
function medallion(team: FactionId, w: number, h: number, ramp: readonly Ink[]): Bitmap {
  return cached(`medal/${team}/${w}/${h}/${ramp[0]}`, () => {
    const ring = carve(
      w,
      h,
      [{ kind: 'ring', x: w / 2, y: h / 2, rx: w / 2 - 2.7, ry: h / 2 - 2.7, band: 3 }],
      { ramp, wear: 0.2, seed: 2 },
    );
    const back = teamLook(team).ramp;
    for (let y = 0; y < h; y++)
      for (let x = 0; x < w; x++) {
        const d = Math.hypot((x + 0.5 - w / 2) / (w / 2 - 3.6), (y + 0.5 - h / 2) / (h / 2 - 3.6));
        const i = y * w + x;
        if (d > 1 || (ring.data[i] && ring.data[i] !== BLACK)) continue;
        const up = (h / 2 - y) / h + (w / 2 - x) / (w * 1.4);
        const g = grain(x >> 1, y >> 1, 41) * 0.3;
        ring.data[i] = d > 0.9 ? BLACK : up + g > 0.38 ? back[1] : up + g > -0.1 ? back[0] : BLACK;
      }
    return ring;
  });
}

export const MEDAL = { w: 32, h: 26 } as const;

/** The score bar medallion: 32 by 26 pixels with the 16-pixel crest. */
export function drawMedallion(s: Surface, art: Art, team: FactionId, x: number, y: number): void {
  s.blit(medallion(team, MEDAL.w, MEDAL.h, IRON), x, y);
  drawCrest(s, art, team, 16, x + 8, y + 5);
}
