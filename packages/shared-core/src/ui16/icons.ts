/** Small signs drawn dot by dot: bomb, skull, football, star, direction pad. */
import { BLACK, PLUM, ink } from './colors';
import { fromRows, type Bitmap } from './surface';

export const BOMB = fromRows(
  [
    '...............Y....',
    '............kk.YWY..',
    '...........klmkWWWY.',
    '..........klkkOYWYO.',
    '..........kmk..OYO..',
    '.......kkkkmkk..O...',
    '......kmllmmdk......',
    '....kkkkddddkkkk....',
    '...kppqqkkkkpnnkk...',
    '..kpqWWqppnnnnnnkk..',
    '..kqWWqppnnnnnnnnk..',
    '.kpqqqppnnnnnnnnnkk.',
    '.kppqppnnnnnnnnnnkk.',
    '.knpppnnnnnnnnnnnkk.',
    '.knnnnnnnnnnnnnnkkk.',
    '..knnnnnnnnnnnnkkk..',
    '..kknnnnnnnnnnkkkk..',
    '...kkknnnnnnkkkkk...',
    '....kkkkkkkkkkk.....',
    '......kkkkkkk.......',
  ],
  {
    k: BLACK,
    n: ink('112'),
    p: ink('223'),
    q: ink('445'),
    W: ink('777'),
    l: ink('654'),
    m: ink('433'),
    d: ink('322'),
    Y: ink('760'),
    O: ink('720'),
  },
);

/** One casualty. */
export const SKULL = fromRows(
  [
    '..kkkkkk..',
    '.kWWWWIlk.',
    'kWWWWWWIlk',
    'kWkkWkkIlk',
    'kWkkWkkIlk',
    '.kWWkWIlk.',
    '..kWWWlk..',
    '..kWkWkk..',
    '...kkkk...',
  ],
  { k: PLUM, W: ink('777'), I: ink('776'), l: ink('543') },
);

/** A casualty that has not happened yet: the empty socket of the skull. */
export const SKULL_EMPTY = fromRows(
  [
    '..kkkkkk..',
    '.kdddddsk.',
    'kdddddddsk',
    'kdkkdkkdsk',
    'kdkkdkkdsk',
    '.kddkddsk.',
    '..kdddsk..',
    '..kdkdkk..',
    '...kkkk...',
  ],
  { k: PLUM, d: ink('333'), s: ink('222') },
);

export const FOOTBALL = fromRows(
  [
    '....kkkkk....',
    '..kkLLllmkk..',
    '.kLLWlWlWmmk.',
    'kLllWWWWWmmdk',
    '.kllWmWmWmdk.',
    '..kkmmmddkk..',
    '....kkkkk....',
  ],
  { k: PLUM, L: ink('643'), l: ink('531'), m: ink('420'), d: ink('310'), W: ink('777') },
);

/** The ball that marks who has it, small enough to hang on a medallion. */
export const BALL_MARK = fromRows(
  ['..kkkkk..', '.kLlllmk.', 'kLWlWlWmk', 'kllllmmdk', '.kmmmmdk.', '..kkkkk..'],
  { k: PLUM, L: ink('643'), l: ink('531'), m: ink('420'), d: ink('310'), W: ink('777') },
);

export const STAR = fromRows(
  [
    '....k....',
    '...kYk...',
    'kkkYYYkkk',
    'kYYYYYOOk',
    '.kYYYOOk.',
    '..kYYOk..',
    '.kYOkOOk.',
    '.kOk.kOk.',
    '..k...k..',
  ],
  { k: PLUM, Y: ink('762'), O: ink('640') },
);

/** Direction pad with one lit arm. Built from the plain cross. */
const PAD_ROWS = [
  '....kkkkk....',
  '....kuuuk....',
  '....kuuuk....',
  '....kuuuk....',
  'kkkkkcckkkkkk',
  'klllccccrrrrk',
  'klllccccrrrrk',
  'klllccccrrrrk',
  'kkkkkcckkkkkk',
  '....kdddk....',
  '....kdddk....',
  '....kdddk....',
  '....kkkkk....',
];
export type Direction = 'up' | 'down' | 'left' | 'right';
const pads = new Map<string, Bitmap>();
export function padIcon(dir: Direction): Bitmap {
  const known = pads.get(dir);
  if (known) return known;
  const off = ink('333');
  const on = ink('762');
  const made = fromRows(PAD_ROWS, {
    k: BLACK,
    c: off,
    u: dir === 'up' ? on : off,
    d: dir === 'down' ? on : off,
    l: dir === 'left' ? on : off,
    r: dir === 'right' ? on : off,
  });
  pads.set(dir, made);
  return made;
}
