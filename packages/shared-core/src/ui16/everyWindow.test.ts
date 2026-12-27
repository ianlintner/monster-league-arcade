/**
 * The promise of docs/ui16.md about text, held all over the range of windows and pixel ratios, not
 * only in the sizes somebody thought of: whatever a player has to read is there, inside the window,
 * not covered, and large enough. `bounds.test.ts` does the same for boxes.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import type { Art } from './art';
import { HUD_ART } from './hud';
import { MENU_ART } from './menus';
import type { Note, Rect } from './surface';
import {
  KEYS,
  PAD,
  SWEEP,
  SWEEP_TIME,
  TOUCH,
  WINDOWS,
  apart,
  notched,
  sizeName,
  testArt,
  uiFor,
  unseen,
  within,
} from './testKit';
import { SAMPLES } from './testScreens';
import { TITLE_ART } from './titleScreen';
import { TEXT_CSS, type Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
});

/** Short forms of the score bar in narrow windows. */
const SHORT: Readonly<Record<string, string>> = { INCHES: 'IN', GOAL: 'G', PLAY: 'PP' };

/** The letters with their outline. */
const inked = (n: Note): Rect => ({ x: n.x - 1, y: n.y - 1, w: n.w + 2, h: n.h + 2 });

/** What a line of text runs into: the edge of a frame or button, a picture, or other text. */
function hits(notes: readonly Note[], at: number): string[] {
  const text = notes[at]!;
  const box = inked(text);
  // the last frame it was written into; whatever that covers does not matter any more
  let on = at - 1;
  while (on >= 0 && !(notes[on]!.kind === 'room' && within(notes[on]!, box))) on--;
  return notes.flatMap((n, i) => {
    if (i <= on || i === at || (n.kind === 'text' && i < at)) return [];
    if (apart(n.kind === 'text' ? n : box, n.kind === 'text' ? text : n)) return [];
    // written again in the same place by a light that runs over it
    if (n.kind === 'text' && n.text === text.text && n.x === text.x && n.y === text.y) return [];
    const what = n.kind === 'text' ? `"${n.text}"` : `a ${n.kind}`;
    return [
      `"${text.text}" at ${text.x}, ${text.y} runs into ${what} at ${n.x}, ${n.y}, ${n.w}x${n.h}`,
    ];
  });
}

function faults(ui: Ui, notes: readonly Note[], must: readonly string[]): string[] {
  const out: string[] = [];
  const words = notes.filter((n) => n.kind === 'text');
  // a long word may be broken at its hyphen
  const all = words.map((w) => w.text).join(' ');
  const whole = all.replace(/([A-Z]-) (?=[A-Z])/g, '$1').replace(/&/g, ' & ');
  const said = new Set(whole.split(/ +/));
  for (const word of must.flatMap((m) => m.split(' ')))
    if (!said.has(word) && !said.has(SHORT[word] ?? '')) out.push(`${word} is missing`);
  for (const w of words) {
    if (w.h < 8 || w.h * ui.css < TEXT_CSS)
      out.push(`"${w.text}" is ${(w.h * ui.css).toFixed(1)} CSS pixels tall`);
    if (!within({ x: 0, y: 0, w: ui.w, h: ui.h }, inked(w)))
      out.push(`"${w.text}" is cut off: ${w.x}, ${w.y}, ${w.w} wide in ${ui.w}x${ui.h}`);
    out.push(...hits(notes, notes.indexOf(w)));
  }
  for (const p of notes)
    if (p.kind === 'picture' && !within({ x: 0, y: 0, w: ui.w, h: ui.h }, p))
      out.push(`a picture is cut off: ${p.x}, ${p.y}, ${p.w}x${p.h} in ${ui.w}x${ui.h}`);
  return out;
}

describe('text beside a notch', () => {
  it.each(SAMPLES.map((s) => [s.name, s] as const))(
    '%s: all there and whole on every phone, whatever the notch covers',
    (_, { draw, must }) => {
      const bad: string[] = [];
      for (const { size, safe } of notched([...WINDOWS, ...SWEEP])) {
        const ui = uiFor(size, art, TOUCH, { safe });
        ui.s.notes = [];
        unseen(ui, () => draw(ui, 9));
        for (const f of faults(ui, ui.s.notes, must))
          bad.push(`${sizeName(size)} beside ${Math.max(safe.top, safe.left)}: ${f}`);
      }
      expect(bad.slice(0, 6), `${bad.length} faults`).toEqual([]);
    },
    SWEEP_TIME,
  );
});

describe('text in every window', () => {
  it.each(SAMPLES.map((s) => [s.name, s] as const))(
    '%s: all there, whole, clear of frames, pictures and other text, 12 CSS pixels tall',
    (_, { draw, must }) => {
      const bad: string[] = [];
      for (const size of [...WINDOWS, ...SWEEP])
        for (const hands of [KEYS, TOUCH, PAD]) {
          const ui = uiFor(size, art, hands);
          ui.s.notes = [];
          unseen(ui, () => draw(ui, 9));
          for (const f of faults(ui, ui.s.notes, must))
            bad.push(`${sizeName(size)} ${hands.device}: ${f}`);
        }
      expect(bad.slice(0, 6), `${bad.length} faults`).toEqual([]);
    },
    SWEEP_TIME,
  );
});
