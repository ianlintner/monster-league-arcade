/**
 * Clock digits as lamp segments, 11 pixels tall. Every digit is seven lamps; lamps that are off
 * stay faintly visible, like a stadium clock. Letters name the lamp: a top, b/c right, d bottom,
 * e/f left, g middle.
 */
export const LED_ROWS = 11;
export const LED_WIDTH = 7;

export const LED_LAMPS: readonly string[] = [
  '.aaaaa.',
  'faaaaab',
  'ff...bb',
  'ff...bb',
  'ff...bb',
  '.ggggg.',
  'ee...cc',
  'ee...cc',
  'ee...cc',
  'edddddc',
  '.ddddd.',
];

export const LED_DIGITS: Readonly<Record<string, string>> = {
  '0': 'abcdef',
  '1': 'bc',
  '2': 'abdeg',
  '3': 'abcdg',
  '4': 'bcfg',
  '5': 'acdfg',
  '6': 'acdefg',
  '7': 'abc',
  '8': 'abcdefg',
  '9': 'abcdfg',
  '-': 'g',
  ' ': '',
};
