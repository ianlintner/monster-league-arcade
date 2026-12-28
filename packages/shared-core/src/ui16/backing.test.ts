/** The interface in a picture that somebody else shows: the match draws first, the interface over it. */
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../input/InputManager';
import type { Art } from './art';
import { ink } from './colors';
import { pickGrid } from './grid';
import { UiHost, type Backing, type Screen } from './host';
import { Surface } from './surface';
import { testArt } from './testKit';

const GRASS = ink('130');
const BONE = ink('777');

let art: Art;
beforeAll(() => {
  art = testArt();
});

/** A match that has painted its field into its picture. */
function field(width: number, height: number): Backing & { pixels: Uint32Array<ArrayBuffer> } {
  const grid = pickGrid(width, height);
  const pixels = new Uint32Array(grid.w * grid.h).fill(GRASS);
  const canvas = document.createElement('canvas');
  return { canvas, grid, pixels, surface: new Surface(grid.w, grid.h, pixels) };
}

function setup(screen: Screen, first = field(1366, 768)) {
  let backing: Backing = first;
  const parent = document.createElement('div');
  document.body.append(parent);
  const input = new InputManager();
  const host = new UiHost({ parent, input, art, poll: false, backing: () => backing });
  host.show(screen);
  return { host, input, parent, change: (next: Backing) => (backing = next) };
}

describe('the interface in the picture of a match', () => {
  it('draws over what the match has painted and leaves the rest as it is', () => {
    const match = field(1366, 768);
    const { host, parent } = setup({ draw: ({ s }) => (s.rect(2, 1, 3, 1, BONE), []) }, match);
    host.tick(performance.now());
    const { w } = match.grid;
    expect([...match.pixels.subarray(w, w + 7)]).toEqual([
      ...[GRASS, GRASS, BONE, BONE, BONE, GRASS, GRASS],
    ]);
    expect(match.pixels.filter((pixel) => pixel === BONE)).toHaveLength(3);
    // No canvas of its own: two pictures could never be shown in the same moment.
    expect(parent.querySelectorAll('canvas')).toHaveLength(0);
    expect(host.canvas).toBe(match.canvas);
    host.destroy();
    expect(parent.childElementCount).toBe(0);
  });

  it('darkens the match in its own colours instead of laying a grey pane over it', () => {
    const match = field(1366, 768);
    const { host } = setup({ draw: ({ s, w, h }) => (s.shade(0, 0, w, h, 1), []) }, match);
    host.tick(performance.now());
    expect(new Set(match.pixels)).toEqual(new Set([ink('020')]));
    host.destroy();
  });

  it('takes the new picture when the window has another size', () => {
    const sizes: string[] = [];
    const { host, change } = setup({ draw: ({ w, h }) => (sizes.push(`${w}x${h}`), []) });
    host.tick(performance.now());
    const next = field(390, 844);
    change(next);
    host.resize();
    host.tick(performance.now());
    expect(sizes).toEqual(['456x256', `${next.grid.w}x${next.grid.h}`]);
    expect(host.grid).toEqual(next.grid);
    host.destroy();
  });

  it('finds what lies under a finger from the corner of the picture, not of the window', () => {
    const tap = vi.fn();
    const box = { x: 10, y: 10, w: 20, h: 20 };
    const match = field(1366, 768);
    // A phone with a notch: the picture begins below it.
    match.canvas.getBoundingClientRect = () => ({ left: 30, top: 60 }) as DOMRect;
    const { host } = setup({ draw: () => [{ id: 'card', seen: box, box }], tap }, match);
    host.tick(performance.now());
    const { css } = match.grid;
    const touch = (x: number, y: number): void => {
      const event = new Event('pointerdown', { bubbles: true, cancelable: true });
      Object.assign(event, { clientX: x, clientY: y, pointerId: 1, button: 0 });
      host.glass.dispatchEvent(event);
    };
    touch(15 * css, 15 * css);
    expect(tap).not.toHaveBeenCalled();
    touch(30 + 15 * css, 60 + 15 * css);
    expect(tap).toHaveBeenCalledExactlyOnceWith('card');
    host.destroy();
  });
});
