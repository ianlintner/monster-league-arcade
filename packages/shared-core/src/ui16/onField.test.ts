/** Prompts, news and the kick meter over a running play: inside the picture in every window. */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import type { Hands } from './device';
import { drawHints, drawKickMeter, drawNotice, hintsHeight } from './onField';
import type { Prompt } from './prompt';
import { BAR_H } from './scorebar';
import { KEYS, PAD, TOUCH, WINDOWS, testArt, uiFor } from './testKit';

let art: Art;
beforeAll(() => {
  art = testArt();
});

const P2: Hands = { ...KEYS, player: 1 };
/** Two people on one keyboard have the most to read. */
const BOTH: readonly Prompt[] = [
  { button: 'A', label: 'SHOOT' },
  { button: 'B', label: 'PASS' },
  { button: 'C', label: 'TURBO' },
  { button: 'B', label: 'SWITCH', hands: P2 },
  { button: 'C', label: 'CHECK', hands: P2 },
];

describe.each(WINDOWS)('in a window of %i x %i at %f', (width, height, dpr) => {
  const size = [width, height, dpr] as const;

  it.each([KEYS, PAD, TOUCH])('prompts are inside, apart, and low: $device', (hands) => {
    const ui = uiFor(size, art, hands);
    ui.s.notes = [];
    drawHints(ui, BOTH);
    const words = ui.s.notes.filter(({ kind, text }) => kind === 'text' && text.length > 2);
    expect(words.map(({ text }) => text)).toEqual(BOTH.map(({ label }) => label));
    words.forEach((word, i) => {
      expect(word.x, word.text).toBeGreaterThanOrEqual(0);
      expect(word.x + word.w, word.text).toBeLessThanOrEqual(ui.w);
      expect(word.y + word.h, word.text).toBeLessThanOrEqual(ui.h);
      // never more than two rows, so most of the field stays free
      expect(ui.h - word.y, word.text).toBeLessThanOrEqual(hintsHeight(ui) * 2);
      const next = words[i + 1];
      if (next && next.y === word.y) expect(next.x).toBeGreaterThan(word.x + word.w + 10);
    });
  });

  it('news stay below the score, and the meter above the prompts', () => {
    const ui = uiFor(size, art);
    ui.s.notes = [];
    const news = 'THE DEMON REF CANNOT BE BOUGHT';
    const plate = drawNotice(ui, news, 1);
    const said = ui.s.notes.filter(({ kind }) => kind === 'text').map(({ text }) => text);
    expect(said.join(' ')).toBe(news);
    expect(plate.x).toBeGreaterThanOrEqual(0);
    expect(plate.x + plate.w).toBeLessThanOrEqual(ui.w);
    expect(plate.y).toBeGreaterThanOrEqual(BAR_H);
    const meter = drawKickMeter(ui, { at: 0.5, from: 0.4, to: 0.6, locked: false });
    expect(meter.x).toBeGreaterThanOrEqual(0);
    expect(meter.x + meter.w).toBeLessThanOrEqual(ui.w);
    expect(meter.y + meter.h).toBeLessThanOrEqual(ui.h - hintsHeight(ui));
  });
});

describe('three buttons with one word', () => {
  it('stand close together before it', () => {
    const ui = uiFor([1366, 768, 1], art);
    ui.s.notes = [];
    const say = (label: string, button: 'A' | 'B' | 'C'): Prompt => ({ button, label });
    drawHints(ui, [say('', 'A'), say('', 'B'), say('THROW', 'C')]);
    const letters = ui.s.notes.filter(({ kind }) => kind === 'text').map(({ text }) => text);
    expect(letters).toEqual(['J', 'K', 'L', 'THROW']);
    const at = ui.s.notes.filter(({ kind }) => kind === 'text').map(({ x }) => x);
    expect(at[2]! - at[0]!).toBeLessThan(50);
  });
});
