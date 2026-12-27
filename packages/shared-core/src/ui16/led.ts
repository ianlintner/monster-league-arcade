/** The stadium clock: digits of small lamps, dark ones included. */
import { ink, type Ink } from './colors';
import { LED_DIGITS, LED_LAMPS, LED_ROWS, LED_WIDTH } from './fonts/led';
import type { Surface } from './surface';

export { LED_ROWS };

export interface LedInk {
  hot: Ink;
  lit: Ink;
}
export const LED_AMBER: LedInk = { hot: ink('776'), lit: ink('762') };
export const LED_RED: LedInk = { hot: ink('765'), lit: ink('721') };
const LED_OFF = ink('100');
const LED_STEP = LED_WIDTH + 2;
const LED_COLON = 4;

const LED_TALL = LED_LAMPS.flatMap((row, y) => (y === 3 || y === 7 ? [row, row] : [row]));

/** Stadium clock digits, `rows` 11 or 13 tall. Returns the width drawn; dark lamps stay visible. */
export function drawLed(
  s: Surface,
  text: string,
  x: number,
  y: number,
  c: LedInk = LED_AMBER,
  rows: number = LED_ROWS,
): number {
  const lampRows = rows > LED_ROWS ? LED_TALL : LED_LAMPS;
  const mid = lampRows.length >> 1;
  s.note('text', x, y, ledWidth(text), lampRows.length, text);
  let cx = x;
  for (const sign of text) {
    if (sign === ':') {
      s.rect(cx, y + mid - 3, 2, 2, c.hot);
      s.rect(cx, y + mid + 2, 2, 2, c.lit);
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
