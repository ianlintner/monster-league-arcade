/** One picture from the title to the final score. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { InputManager } from '../input/InputManager';
import { Art } from '../ui16/art';
import type { Screen } from '../ui16/host';
import { BAR_H } from '../ui16/scorebar';
import type { PictureInsets } from './followCamera';
import { GameScreen } from './gameScreen';

const art = new Art(() => Promise.reject(new Error('no pictures here')));
let frames: FrameRequestCallback[] = [];
let game: GameScreen;
let input: InputManager;
let host: HTMLElement;
/** Puts the picture on the page. */
let shown: ReturnType<typeof vi.fn>;
const presented = (): number => shown.mock.calls.length;

/** Let the browser show the next picture. */
function frame(): void {
  const due = frames;
  frames = [];
  for (const run of due) run(performance.now());
}

beforeEach(() => {
  vi.stubGlobal('ImageData', class {});
  shown = vi.fn();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, putImageData: vi.fn(), drawImage: shown } as never;
  });
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => frames.push(run));
  vi.stubGlobal('cancelAnimationFrame', () => (frames = []));
  frames = [];
  host = document.createElement('div');
  host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 1366, height: 768 }) as DOMRect;
  document.body.append(host);
  input = new InputManager();
  game = new GameScreen({ place: { host }, input, art });
});

afterEach(() => {
  game.dispose();
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A screen that paints one pixel in its colour and hands the first press on. */
function screen(colour: number, onPress?: () => void): Screen {
  return {
    draw: ({ s }) => (s.set(0, 0, colour), []),
    input: ({ pressed }) => void (pressed.A && onPress?.()),
  };
}
const corner = (): number => game.screen.picture.pixels[0]!;

describe('the picture of a visit', () => {
  it('shows a menu, then another one, on one and the same canvas', () => {
    game.open(screen(0xff0000ff));
    frame();
    expect(corner()).toBe(0xff0000ff);
    game.open(screen(0xff00ff00));
    frame();
    expect(corner()).toBe(0xff00ff00);
    expect(host.querySelectorAll('canvas')).toHaveLength(1);
    expect(frames, 'one loop, however many screens').toHaveLength(1);
  });

  it('hands the picture to a match in the middle of a press, and stops its own loop', () => {
    const fits: string[] = [];
    game.open(
      screen(1, () =>
        game.hand(screen(2), (picture) => void fits.push(`${picture.width}x${picture.height}`)),
      ),
    );
    frame();
    frame();
    input.setTouch(0, 'A', true);
    frame();
    expect(fits, 'the match hears how large the picture is').toEqual(['456x256']);
    expect(frames).toHaveLength(0);
    // from here on the match paints, and the interface comes on top
    const first = (): number[] => [...game.screen.picture.pixels.subarray(0, 3)];
    game.paint(() => game.screen.picture.pixels.fill(7), true);
    expect(first()).toEqual([2, 7, 7]);
    expect(presented()).toBeGreaterThan(0);
  });

  it('lets the match draw the ball over the words, but not over cards and banners', () => {
    game.hand(screen(2), () => {});
    const { pixels } = game.screen.picture;
    const draw = (words?: () => void): void => {
      pixels.fill(7);
      words?.();
      pixels[0] = 9;
    };
    game.paint((words) => draw(words as (() => void) | undefined), false);
    expect(pixels[0]).toBe(9);
    game.paint((words) => draw(words as (() => void) | undefined), true);
    expect(pixels[0]).toBe(2);
  });

  /** The window changes, in a way that leaves the picture as many game pixels as before. */
  function change(width: number, height: number, ratio: number): void {
    host.getBoundingClientRect = () => ({ left: 0, top: 0, width, height }) as DOMRect;
    vi.stubGlobal('devicePixelRatio', ratio);
    window.dispatchEvent(new Event('resize'));
  }

  it.each([
    ['is twice as large', 2732, 1536, 1, 6],
    ['shows twice as many pixels', 683, 384, 2, 1.5],
  ])('knows where a thumb is after the window %s', (_, width, height, ratio, css) => {
    game.hand(screen(1), () => {});
    window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
    game.paint(() => {}, true);
    game.steerable(true);
    const size = (): string => `${game.screen.picture.width}x${game.screen.picture.height}`;
    expect([size(), game.host.grid.css]).toEqual(['456x256', 3]);
    change(width, height, ratio);
    expect(size(), 'the same picture').toBe('456x256');
    expect(game.host.grid.css, 'menus and cards').toBe(css);
    // a thumb on the button where it is drawn now
    const { x, y } = game.pad.plan.buttons.C;
    const thumb = { clientX: x * css, clientY: y * css, pointerId: 1, button: 0 };
    game.pad.pane.dispatchEvent(Object.assign(new Event('pointerdown'), thumb));
    expect(input.poll(0).buttons.C, 'stick and buttons').toBe(true);
  });

  it('leaves the thumbs alone when a window changes by a hair', () => {
    let fitted = 0;
    game.hand(screen(1), () => void fitted++);
    const before = fitted;
    change(1367, 768, 1);
    expect(fitted).toBe(before);
  });

  it('gives the menus back to the first player, whoever had the match', () => {
    let pressed = 0;
    const box = { x: 0, y: 0, w: 60, h: 60 };
    game.hand(screen(1), () => {});
    game.handTo(1);
    game.open({
      draw: () => [{ id: 'A', seen: box, box }],
      input: (snap) => void (snap.pressed.A && pressed++),
    });
    frame();
    frame();
    const thumb = { clientX: 60, clientY: 60, pointerId: 1, button: 0 };
    game.host.glass.dispatchEvent(Object.assign(new Event('pointerdown'), thumb));
    frame();
    frame();
    expect(pressed).toBe(1);
  });

  it('keeps room for thumbs as soon as there are any, and only then', () => {
    const covers: PictureInsets[] = [];
    game.hand(screen(1), (_, insets) => void covers.push(insets));
    const frame = (): void => game.paint(() => {}, true);
    frame();
    game.steerable(true);
    expect(covers).toEqual([{ top: BAR_H, right: 0, bottom: 0, left: 0 }]);
    expect(game.pad.on).toBe(false);
    window.dispatchEvent(Object.assign(new Event('pointerdown'), { pointerType: 'touch' }));
    frame();
    game.steerable(true);
    expect(covers).toHaveLength(2);
    expect(covers[1]).toMatchObject({ lowerLeft: {}, lowerRight: {} });
    expect(game.pad.on).toBe(true);
    game.open(screen(3));
    expect(game.pad.on, 'a menu has targets of its own').toBe(false);
  });
});
