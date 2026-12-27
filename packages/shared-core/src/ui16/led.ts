/** The stadium clock: digits of small lamps, dark ones included. */
import { ink, type Ink } from './colors';
import { LED_DIGITS, LED_LAMPS, LED_ROWS, LED_WIDTH } from './fonts/led';
import type { Surface } from './surface';

export interface LedInk {
  hot: Ink;
  lit: Ink;
}
export const LED_AMBER: LedInk = { hot: ink('776'), lit: ink('762') };
export const LED_RED: LedInk = { hot: ink('765'), lit: ink('721') };
const LED_OFF = ink('100');
const LED_STEP = LED_WIDTH + 2;
const LED_COLON = 4;

/** The digits with these rows drawn twice: the lamps grow, their shape stays. */
const grown = (...twice: number[]): readonly string[] =>
  LED_LAMPS.flatMap((row, y) => (twice.includes(y) ? [row, row] : [row]));
const LED_SIZES = [LED_LAMPS, grown(3, 7), grown(3, 5, 7)];

/** 11, 13 and 14 rows: a clock is one of these heights. */
export const LED_HEIGHTS: readonly number[] = LED_SIZES.map((lamps) => lamps.length);

/** Stadium clock digits, `rows` tall. Returns the width drawn; dark lamps stay visible. */
export function drawLed(
  s: Surface,
  text: string,
  x: number,
  y: number,
  c: LedInk = LED_AMBER,
  rows: number = LED_ROWS,
): number {
  const lampRows = LED_SIZES.find((lamps) => lamps.length >= rows) ?? LED_SIZES[2]!;
  const high = lampRows.length;
  const mid = high >> 1;
  s.note('text', x, y, ledWidth(text), high, text);
  let cx = x;
  for (const sign of text) {
    if (sign === ':') {
      s.rect(cx, y + mid - 3, 2, 2, c.hot);
      s.rect(cx, y + high - mid + 1, 2, 2, c.lit);
      cx += LED_COLON;
      continue;
    }
    const lamps = LED_DIGITS[sign] ?? '';
    lampRows.forEach((row, py) =>
      [...row].forEach((lamp, px) => {
        if (lamp !== '.')
          s.set(cx + px, y + py, !lamps.includes(lamp) ? LED_OFF : py < mid ? c.hot : c.lit);
      }),
    );
    cx += LED_STEP;
  }
  return cx - x - 2;
}

export function ledWidth(text: string): number {
  return [...text].reduce((w, c) => w + (c === ':' ? LED_COLON : LED_STEP), -2);
}
