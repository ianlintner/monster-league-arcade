/** Stick and buttons for thumbs. */
import { beforeEach, describe, expect, it } from 'vitest';
import { InputManager } from '../input/InputManager';
import { pickGrid } from './grid';
import { BAR_H } from './scorebar';
import { Surface } from './surface';
import { WINDOWS, sizeName } from './testKit';
import { PAD_BUTTONS, TouchPad, buttonAt, layoutPad, placeWords } from './touchPad';

const PHONES = WINDOWS.filter(([w, h, dpr]) => dpr >= 2 && Math.min(w, h) < 500 && w >= 280);

describe('where the thumbs find everything', () => {
  it.each(PHONES.map((size) => [sizeName(size), size] as const))('fits %s', (_, size) => {
    const grid = pickGrid(...size);
    const { stick, buttons } = layoutPad(grid);
    const all = [stick, ...PAD_BUTTONS.map((b) => buttons[b])];
    for (const { x, y, r } of all) {
      expect(x - r).toBeGreaterThanOrEqual(0);
      expect(x + r).toBeLessThan(grid.w);
      expect(y - r).toBeGreaterThan(BAR_H);
      expect(y + r).toBeLessThan(grid.h);
      expect(r * 2 * grid.css, 'large enough for a finger').toBeGreaterThanOrEqual(43);
    }
    for (const [i, a] of all.entries())
      for (const b of all.slice(i + 1))
        expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(a.r + b.r);
  });
});

/** What the buttons of the two games are called while they are held up. */
const WORDS = [
  { A: 'CHANGE PLAY', C: 'HIKE' },
  { C: 'HOLD, LET GO IN THE GREEN' },
  { A: 'INSIDE GORE RUN', B: 'QUICK SLANTS', C: 'DIRTY TRICKS' },
  { A: 'DIVE', B: 'DROP THE GAS', C: 'TURBO' },
  { A: 'BRIBE THE REF', B: 'KILL THE REF', C: 'BACK' },
];

describe('the words over the buttons', () => {
  it.each(PHONES.map((size) => [sizeName(size), size] as const))(
    'are never under a button, on each other or out of the picture on %s',
    (_, size) => {
      const grid = pickGrid(...size);
      const plan = layoutPad(grid);
      for (const labels of WORDS) {
        const words = placeWords(plan, labels, grid.w);
        const named = new Set(words.map(({ button }) => button));
        expect([...named].sort()).toEqual(Object.keys(labels));
        for (const [i, word] of words.entries()) {
          const where = `${word.text} of ${JSON.stringify(labels)}`;
          expect(word.x, where).toBeGreaterThanOrEqual(0);
          expect(word.x + word.w, where).toBeLessThanOrEqual(grid.w);
          expect(word.y, where).toBeGreaterThan(BAR_H);
          for (const other of PAD_BUTTONS.filter((b) => b !== word.button)) {
            const { x, y, r } = plan.buttons[other];
            const dx = Math.max(word.x - x, 0, x - word.x - word.w);
            const dy = Math.max(word.y - y, 0, y - word.y - word.h);
            expect(Math.hypot(dx, dy), `${where} under ${other}`).toBeGreaterThanOrEqual(r);
          }
          for (const next of words.slice(i + 1)) {
            const apart =
              word.x + word.w <= next.x ||
              next.x + next.w <= word.x ||
              word.y + word.h <= next.y ||
              next.y + next.h <= word.y;
            expect(apart, `${where} on ${next.text}`).toBe(true);
          }
        }
      }
    },
  );

  it('stand right over their own button where there is room', () => {
    const grid = pickGrid(844, 390, 3);
    const plan = layoutPad(grid);
    const [word] = placeWords(plan, { C: 'HIKE' }, grid.w);
    const { x, y, r } = plan.buttons.C;
    expect(Math.abs(word!.x + word!.w / 2 - x)).toBeLessThanOrEqual(1);
    expect(word!.y).toBe(y - r - 5);
  });
});

describe('two thumbs at work', () => {
  const grid = pickGrid(844, 390, 3);
  let input: InputManager;
  let pad: TouchPad;
  beforeEach(() => {
    input = new InputManager();
    pad = new TouchPad(document, input, grid);
    pad.show(true);
  });
  const finger = (type: string, x: number, y: number, pointerId = 1): void => {
    const event = new Event(type, { bubbles: true, cancelable: true });
    const [clientX, clientY] = [x * grid.css, y * grid.css];
    pad.pane.dispatchEvent(Object.assign(event, { clientX, clientY, pointerId, button: 0 }));
  };

  it('steers in any direction from wherever the left thumb comes down', () => {
    finger('pointerdown', 150, 200);
    expect(input.direction(0)).toEqual({ x: 0, y: 0 });
    finger('pointermove', 150 + 24, 200 - 32);
    expect(input.direction(0).x).toBeCloseTo(0.6);
    expect(input.direction(0).y).toBeCloseTo(-0.8);
    finger('pointerup', 174, 168);
    expect(input.direction(0)).toEqual({ x: 0, y: 0 });
  });

  it('turns round at once after a long push: the stick comes along', () => {
    finger('pointerdown', 100, 200);
    finger('pointermove', 280, 200);
    expect(input.direction(0).x).toBeCloseTo(1);
    // back by less than two thirds of the way across the stick
    finger('pointermove', 280 - Math.round(pad.plan.stick.r * 1.3), 200);
    expect(input.direction(0).x).toBeCloseTo(-1);
  });

  it('presses a button for as long as the finger rests on it, next to the stick', () => {
    const { A } = pad.plan.buttons;
    finger('pointerdown', 100, 200, 1);
    finger('pointermove', 60, 200, 1);
    finger('pointerdown', A.x + 3, A.y - 2, 2);
    const first = input.poll(0);
    expect(first.pressed.A).toBe(true);
    expect(first.x).toBeCloseTo(-1);
    expect(input.poll(0)).toMatchObject({ buttons: { A: true }, pressed: { A: false } });
    finger('pointerup', A.x, A.y, 2);
    expect(input.poll(0).buttons.A).toBe(false);
  });

  it('gives a touch beside the buttons to the nearest one, and none to one far away', () => {
    const { B, C } = pad.plan.buttons;
    expect(buttonAt(pad.plan, { x: C.x, y: C.y - C.r - 6 })).toBe('C');
    expect(buttonAt(pad.plan, { x: B.x, y: B.y + B.r + 4 })).toBe('B');
    expect(buttonAt(pad.plan, { x: grid.w / 2 + 20, y: 60 })).toBeNull();
  });

  it('lets go of everything when it is taken away in the middle of a push', () => {
    const { C } = pad.plan.buttons;
    finger('pointerdown', 100, 200, 1);
    finger('pointermove', 60, 200, 1);
    finger('pointerdown', C.x, C.y, 2);
    input.poll(0);
    pad.show(false);
    expect(input.poll(0)).toMatchObject({ x: 0, y: 0, buttons: { C: false } });
    expect(pad.pane.style.pointerEvents).toBe('none');
  });

  it('is drawn where it is touched, lit under a finger', () => {
    const look = (): Uint32Array => {
      const s = new Surface(grid.w, grid.h);
      s.rect(0, 0, grid.w, grid.h, 0xff246d24);
      pad.draw(s);
      return s.data.slice();
    };
    const idle = look();
    const { B } = pad.plan.buttons;
    finger('pointerdown', B.x, B.y);
    const held = look();
    const changed = [...held.keys()].filter((i) => held[i] !== idle[i]);
    expect(changed.length).toBeGreaterThan(B.r * B.r);
    for (const i of changed) {
      const [x, y] = [i % grid.w, Math.floor(i / grid.w)];
      expect(Math.hypot(x - B.x, y - B.y)).toBeLessThanOrEqual(B.r + 2);
    }
  });
});
