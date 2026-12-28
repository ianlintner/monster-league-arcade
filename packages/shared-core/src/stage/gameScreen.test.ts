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
