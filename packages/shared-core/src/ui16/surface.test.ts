import { describe, expect, it } from 'vitest';
import { randomSource } from '../stage/groundBrush';
import { ink, shift, tinted } from './colors';
import { Surface, type BlitOptions, type Rect } from './surface';

const random = randomSource(3);
const pick = (from: number, to: number): number => from + Math.floor(random() * (to - from));
const maybe = (): boolean => random() < 0.5;
const COLOURS = ['077', '700', '555', '012', '631'].map(ink);

function speckled(w: number, h: number, clear: number): Surface {
  const s = new Surface(w, h);
  for (let i = 0; i < s.data.length; i++) {
    s.data[i] = random() < clear ? 0 : COLOURS[pick(0, COLOURS.length)]!;
  }
  return s;
}

const holds = ({ x, y, w, h }: Rect, px: number, py: number): boolean =>
  px >= x && py >= y && px < x + w && py < y + h;

/** What a picture looks like when `change` is asked about every single pixel of it. */
function byHand(s: Surface, change: (x: number, y: number, was: number) => number): Uint32Array {
  return s.data.map((was, i) => change(i % s.w, Math.floor(i / s.w), was));
}

describe('drawing on whole pixels, against asking for every single one', () => {
  const box = (): Rect => ({ x: pick(-12, 40), y: pick(-12, 30), w: pick(0, 30), h: pick(0, 24) });

  it('fills, darkens and lights a box, inside the clip only', () => {
    for (let round = 0; round < 80; round++) {
      const s = speckled(40, 30, 0);
      const [clip, at] = [box(), box()];
      const how = pick(0, 3);
      const wanted = byHand(s, (x, y, was) => {
        if (!holds(clip, x, y) || !holds(at, x, y)) return was;
        return how === 0 ? ink('404') : how === 1 ? shift(was, -2) : tinted(was, [2, 1, 0]);
      });
      s.clip(clip, () => {
        if (how === 0) s.rect(at.x, at.y, at.w, at.h, ink('404'));
        else if (how === 1) s.shade(at.x, at.y, at.w, at.h);
        else s.tint(at.x, at.y, at.w, at.h, [2, 1, 0]);
      });
      expect(s.data, `round ${round}`).toEqual(wanted);
    }
  });

  it('lays a picture over another one: turned, in part, in one colour and cut off', () => {
    const pic = speckled(19, 13, 0.4);
    for (let round = 0; round < 120; round++) {
      const s = speckled(40, 30, 0.2);
      const clip = maybe() ? box() : { x: 0, y: 0, w: 40, h: 30 };
      const part = maybe() ? { x: 4, y: 2, w: 11, h: 7 } : undefined;
      const o: BlitOptions = {
        flipX: maybe(),
        flipY: maybe(),
        ...(part && { part }),
        ...(maybe() && { flat: ink('777') }),
      };
      const { x, y } = box();
      const from = part ?? { x: 0, y: 0, w: pic.w, h: pic.h };
      const wanted = byHand(s, (px, py, was) => {
        if (!holds(clip, px, py) || !holds({ ...from, x, y }, px, py)) return was;
        const [dx, dy] = [px - x, py - y];
        const colour = pic.get(
          from.x + (o.flipX ? from.w - 1 - dx : dx),
          from.y + (o.flipY ? from.h - 1 - dy : dy),
        );
        return colour === 0 ? was : (o.flat ?? colour);
      });
      s.clip(clip, () => s.blit(pic, x, y, o));
      expect(s.data, `round ${round}: ${JSON.stringify(o)}`).toEqual(wanted);
    }
  });
});
