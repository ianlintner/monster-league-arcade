/** Words over the field are read as a whole, wherever on the field something has happened. */
import { describe, expect, it } from 'vitest';
import { noArt } from '../../../shared-core/src/stage/testWindows';
import { BAR_H } from '@monster-league/shared-core/ui16';
import { KEYS, SWEEP, uiFor } from '../../../shared-core/src/ui16/testKit';
import type { Label } from './fieldWords';
import { PlayWords } from './playWords';
import { quietMatch } from './testMatch';

const LABELS: readonly Pick<Label, 'text' | 'style' | 'large'>[] = [
  { text: 'LURCH LIQUIDATED!', style: 'blood', large: false },
  { text: 'INCOMPLETE', style: 'stone', large: true },
  { text: '+12', style: 'goldStone', large: true },
];

describe('a word over the field', () => {
  it('is inside the picture and below the score, at every edge and in every window', () => {
    for (const size of SWEEP) {
      const ui = uiFor(size, noArt(), KEYS);
      const words = new PlayWords(
        quietMatch() as never,
        { pad: { on: false }, cover: { bottom: 0 } } as never,
      );
      for (const label of LABELS) {
        for (const [x, y] of [
          [-40, ui.h / 2],
          [ui.w + 40, ui.h / 2],
          [ui.w / 2, -30],
          [ui.w / 2, ui.h + 30],
        ] as const) {
          ui.s.notes = [];
          words.draw(ui, 1 / 60, false, [{ ...label, x, y }]);
          const [box] = ui.s.notes.filter(({ kind }) => kind === 'text');
          expect(box!.text).toBe(label.text);
          expect(box!.x).toBeGreaterThanOrEqual(0);
          expect(box!.x + box!.w).toBeLessThanOrEqual(ui.w);
          expect(box!.y).toBeGreaterThanOrEqual(BAR_H);
          expect(box!.y + box!.h).toBeLessThanOrEqual(ui.h);
        }
      }
    }
  });
});
