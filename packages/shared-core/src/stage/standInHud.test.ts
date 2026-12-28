import { describe, expect, it } from 'vitest';
import { toPicture } from './colour9';
import { Picture } from './picture';
import { SCORE_HEIGHT, drawStandInHud, standInInsets, type HudLines } from './standInHud';
import { NO_COVER, type Cover } from './stageScreen';

/** The longest names, numbers and messages a football match can have. */
const WORDS: HudLines = {
  score: ['STALKERS 21', 'REAPERS 14', 'Q4 2:31', '3RD & GOAL'],
  headline: 'NASTY REFUSED - THE DEMON REF CANNOT BE BOUGHT',
  detail: 'STALKERS WIN - REAPERS LOST TOO MANY MONSTERS',
  prompts: [],
  meter: null,
};
const BONE = toPicture(0xffffdb);
const GOLD = toPicture(0xffdb49);

/** The columns that hold a part of a letter, one entry for each pixel of it. */
function letters(width: number, colour: number, below: number, above = 270): number[] {
  const picture = new Picture(width, 270);
  drawStandInHud(picture, WORDS, standInInsets(NO_COVER, width));
  return [...picture.pixels.keys()]
    .filter((at) => picture.pixels[at] === colour && at >= below * width && at < above * width)
    .map((at) => at % width);
}

describe('the words of the interface', () => {
  const PARTS = {
    'the score line': (width: number) => letters(width, BONE, 0, SCORE_HEIGHT),
    'a long headline': (width: number) => letters(width, GOLD, SCORE_HEIGHT),
    'the line below it': (width: number) => letters(width, BONE, SCORE_HEIGHT),
  };

  it.each(Object.entries(PARTS))(
    'show every letter, also in the narrowest picture of an upright phone: %s',
    (_, part) => {
      const all = part(480);
      expect(all.length).toBeGreaterThan(200);
      for (const width of [240, 250, 270, 293]) {
        const seen = part(width);
        expect(seen, `${width} wide`).toHaveLength(all.length);
        expect(Math.min(...seen)).toBeGreaterThan(0);
        expect(Math.max(...seen)).toBeLessThan(width - 1);
      }
    },
  );

  it.each<[string, number, Cover]>([
    ['on a laptop', 480, NO_COVER],
    ['in half of a desktop', 240, NO_COVER],
    ['on a small upright phone', 250, { bottom: 107 }],
    [
      'between the thumbs of a small sideways phone',
      445,
      { bottom: 0, left: { width: 102, height: 102 }, right: { width: 122, height: 75 } },
    ],
  ])('keep the prompts of two players in the strip that is kept for them %s', (_, width, cover) => {
    const height = 445;
    const picture = new Picture(width, height);
    const insets = standInInsets(cover, width);
    const prompts = ['SHOOT', 'PASS', 'TURBO', 'SWITCH', 'CHECK'].map((text) => ({
      button: 'J',
      text,
    }));
    drawStandInHud(picture, { ...WORDS, headline: '', detail: '', prompts }, insets);
    const lit = [...picture.pixels.keys()].filter((at) => picture.pixels[at] === GOLD);
    expect(lit.length).toBeGreaterThan(5 * 80);
    const rows = lit.map((at) => Math.floor(at / width));
    expect(Math.min(...rows)).toBeGreaterThanOrEqual(height - insets.bottom);
    expect(Math.max(...rows)).toBeLessThan(height - cover.bottom);
  });
});
