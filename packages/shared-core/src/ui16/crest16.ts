/**
 * Team heads at 16 pixels, drawn dot by dot: at this size a shrunk painting turns to mud.
 * The 32 and 64 pixel heads are painted (`public/assets/ui16/crests-*.png`).
 */
import type { FactionId } from '../factions/index';
import { PLUM, ink } from './colors';
import { fromRows, type Bitmap } from './surface';

const REAPERS = fromRows(
  [
    '.....k...k......',
    '...kkIk.kIkkk...',
    '..kIkIkkkIkkIk..',
    '..kkkkkkkkkkkk..',
    '.kIWWWWWWIIlkk..',
    '.kWWWWWWWWIIlk..',
    'kIWWWWWWWWIIlmk.',
    'kIWkkkWWkkkWlmk.',
    'kIkkkkkWkkkkkmk.',
    'kIkkCCkWkCCkkmk.',
    '.kWkkkIkIkkkImk.',
    '.klIIWkkkWIIlk..',
    '..kklWWWWWlmk...',
    '...kIkWkWkIk....',
    '...klkIkIklk....',
    '....kkkkkkk.....',
  ],
  { k: PLUM, W: ink('777'), I: ink('776'), l: ink('654'), m: ink('432'), C: ink('077') },
);

const STIFFS = fromRows(
  [
    '....kkkkkkk.....',
    '..kkGGGGGggkk...',
    '.kGGLLLGGGggdk..',
    '.kGLLGGGrGGgdk..',
    'kGGGGGGrkrGggdk.',
    'kkkkGGGGGrkkkdk.',
    'kGkkkkGGkkkkGdk.',
    'kGkYYkGGkYYkgdk.',
    'kgGkkGGGGkkGgdk.',
    'kggGGGkkGGGggdk.',
    '.kgkkkkkkkkkgk..',
    '.kkTkTTkTTkTkk..',
    '.kgkkkkkkkkkdk..',
    '.kgTkTTkTkTkdk..',
    '..kkggggggdkk...',
    '....kkkkkkk.....',
  ],
  {
    k: PLUM,
    L: ink('563'),
    G: ink('452'),
    g: ink('341'),
    d: ink('221'),
    r: ink('411'),
    Y: ink('760'),
    T: ink('764'),
  },
);

const NIGHTSTALKERS = fromRows(
  [
    '.....kkkkkk.....',
    '...kkHhHHHHkk...',
    '..kHhHHHHHHHHk..',
    '..kHHHHHHHHHHk..',
    '.kkHPkHHHHkPHkk.',
    'kPkPPPkHHkPPPkPk',
    'kpkPPPPkkPPPpkpk',
    '.kkkkkPPPPkkkkk.',
    '..kRRkPPPPkRRk..',
    '..kPPPPkpPPPpk..',
    'kkkPPkkkkkkPpkkk',
    'kRRkPkWkkWkpkRRk',
    'kRRkPkWkkWkpkRRk',
    'kRRRkPkkkkpkRRRk',
    '.kRRRkkppkkRRRk.',
    '..kkkk.kk.kkkk..',
  ],
  {
    k: ink('000'),
    H: ink('112'),
    h: ink('334'),
    P: ink('767'),
    p: ink('535'),
    R: ink('601'),
    W: ink('777'),
  },
);

const GHOULS = fromRows(
  [
    '..........kkk...',
    '........kkLGgk..',
    '......kkLGGgdk..',
    '.....kLGGGgkk...',
    '....kLGGGggdk...',
    '....kOOOOooodk..',
    '.kkkkkkkkkkkkkk.',
    'kLGGGGGGGGGGggdk',
    '.kkkkkkkkkkkkkk.',
    '..kFkkkFkkkFfk..',
    '..kFkOkFkOkFfk..',
    '..kFFFFfkFFfffk.',
    '..kfFFFfkkFfkk..',
    '..kkWkWkWkWkk...',
    '...kkkkkkkkk....',
    '.....kfffk......',
  ],
  {
    k: PLUM,
    L: ink('142'),
    G: ink('131'),
    g: ink('021'),
    d: ink('010'),
    O: ink('740'),
    o: ink('520'),
    F: ink('461'),
    f: ink('241'),
    W: ink('775'),
  },
);

export const CREST16: Record<FactionId, Bitmap> = {
  reapers: REAPERS,
  deadskins: STIFFS,
  nightstalkers: NIGHTSTALKERS,
  ghouls: GHOULS,
};
