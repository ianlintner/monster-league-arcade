/**
 * Small capitals, five pixels wide and seven tall, for words inside the picture: badge letters,
 * "BOOM!" over a hit, the plain score line that stands in until the real interface arrives.
 *
 * Each letter is seven characters, one per row, each a base-32 digit whose five bits are the pixels.
 */
import type { Picture } from './picture';

const LETTERS: Readonly<Record<string, string>> = {
  A: 'ehhvhhh',
  B: 'uhhuhhu',
  C: 'ehggghe',
  D: 'uhhhhhu',
  E: 'vgguggv',
  F: 'vgguggg',
  G: 'ehgnhhe',
  H: 'hhhvhhh',
  I: 'e44444e',
  J: '72222ic',
  K: 'hikokih',
  L: 'ggggggv',
  M: 'hrllhhh',
  N: 'hpljhhh',
  O: 'ehhhhhe',
  P: 'uhhuggg',
  Q: 'ehhhlid',
  R: 'uhhukih',
  S: 'fgge11u',
  T: 'v444444',
  U: 'hhhhhhe',
  V: 'hhhhha4',
  W: 'hhhllla',
  X: 'hha4ahh',
  Y: 'hha4444',
  Z: 'v1248gv',
  '0': 'ehjlphe',
  '1': '4c4444e',
  '2': 'eh168gv',
  '3': 'eh161he',
  '4': '26aiv22',
  '5': 'vgu11he',
  '6': 'egguhhe',
  '7': 'v124888',
  '8': 'ehhehhe',
  '9': 'ehhf11e',
  ':': '0440440',
  '.': '0000044',
  ',': '0000448',
  '-': '000e000',
  '!': '4444404',
  '&': 'cik8lid',
  "'": '4480000',
  '/': '11248gg',
  '+': '044v440',
  '(': '2488842',
  ')': '8422248',
  '?': 'eh12404',
};

export const TEXT_HEIGHT = 7;
const ADVANCE = 6;

export function textWidth(text: string): number {
  return Math.max(0, text.length * ADVANCE - 1);
}

/** The five-by-seven pixels of one letter, row by row; unknown letters are blank. */
export function letterRows(letter: string): number[] {
  return [...(LETTERS[letter.toUpperCase()] ?? '0000000')].map((digit) => parseInt(digit, 32));
}

/** Write a word with its top left corner on a pixel, over a dark drop shadow if given. */
export function drawText(
  picture: Picture,
  text: string,
  x: number,
  y: number,
  colour: number,
  shadow?: number,
): void {
  [...text].forEach((letter, i) => {
    letterRows(letter).forEach((bits, row) => {
      for (let column = 0; column < 5; column++) {
        if ((bits & (16 >> column)) === 0) continue;
        const [px, py] = [x + i * ADVANCE + column, y + row];
        if (shadow !== undefined) {
          picture.dot(px + 1, py + 1, shadow);
        }
        picture.dot(px, py, colour);
      }
    });
  });
}
