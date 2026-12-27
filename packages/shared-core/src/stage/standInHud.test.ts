import { describe, expect, it } from 'vitest';
import { toPicture } from './colour9';
import { Picture } from './picture';
import { SCORE_HEIGHT, drawStandInHud, standInInsets, type HudLines } from './standInHud';

/** The longest names and numbers a football match can have. */
const WORDS: HudLines = {
  score: ['STALKERS 21', 'REAPERS 14', 'Q4 2:31', '3RD & GOAL'],
  headline: '',
  prompts: [],
  meter: null,
};
const LETTERS = toPicture(0xffffdb);

function drawn(width: number): Picture {
  const picture = new Picture(width, 270);
  drawStandInHud(picture, WORDS, standInInsets({ bottom: 0 }));
  return picture;
}

/** The letters of the score line, as columns of the picture that hold a part of one. */
function scoreColumns(picture: Picture): number[] {
  const { width, pixels } = picture;
  return Array.from({ length: width }, (_, x) => x).filter((x) =>
    Array.from({ length: SCORE_HEIGHT }, (_, y) => pixels[y * width + x]).includes(LETTERS),
  );
}

describe('the score line', () => {
  it('shows every letter, also in the narrowest picture of an upright phone', () => {
    const letters = scoreColumns(drawn(480)).length;
    for (const width of [240, 250, 270, 293]) {
      const columns = scoreColumns(drawn(width));
      expect(columns, `${width} wide`).toHaveLength(letters);
      expect(columns[0]).toBeGreaterThan(0);
      expect(columns.at(-1)).toBeLessThan(width - 1);
    }
  });
});
