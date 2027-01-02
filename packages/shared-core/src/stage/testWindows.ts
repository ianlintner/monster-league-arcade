/** For tests of a match on the stage: windows as the players have them, and an interface at work. */
import { vi } from 'vitest';
import type { InputManager } from '../input/InputManager';
import { Art } from '../ui16/art';
import { DeviceWatch } from '../ui16/device';
import { drawHints, drawNotice } from '../ui16/onField';
import type { Prompt } from '../ui16/prompt';
import { drawScoreBar, type BarState } from '../ui16/scorebar';
import { Surface } from '../ui16/surface';
import { layoutPad, padCover, type PadCover } from '../ui16/touchPad';
import { makeUi } from '../ui16/ui';
import type { PictureInsets } from './followCamera';
import { GameScreen, insetsOf, type GameScreenOptions } from './gameScreen';
import type { Picture } from './picture';
import { fitDevicePixels } from './pixelGrid';

/** CSS pixels, device pixels in each of them, and whether thumbs play on the picture itself. */
export interface TestWindow {
  readonly width: number;
  readonly height: number;
  readonly dpr: number;
  readonly touch: boolean;
}

/** Held sideways, a thumb lies over each lower corner; held upright, both cover the lower edge. */
export const WINDOWS: Readonly<Record<string, TestWindow>> = {
  'on a laptop': { width: 480, height: 270, dpr: 1, touch: false },
  'in half of a desktop': { width: 240, height: 243, dpr: 1, touch: false },
  'on an upright phone': { width: 390, height: 844, dpr: 3, touch: true },
  'on a small upright phone': { width: 375, height: 667, dpr: 2, touch: true },
  'on a sideways phone': { width: 844, height: 390, dpr: 3, touch: true },
  'on a small sideways phone': { width: 667, height: 375, dpr: 2, touch: true },
};

/** The picture in a window: its size in game pixels, and what is covered of it during a play. */
export interface Room {
  readonly width: number;
  readonly height: number;
  /** CSS pixels per game pixel. */
  readonly css: number;
  readonly cover: PadCover;
  readonly insets: PictureInsets;
}

export function roomIn({ width, height, dpr, touch }: TestWindow): Room {
  const grid = fitDevicePixels(Math.round(width * dpr), Math.round(height * dpr), dpr);
  const [w, h, css] = [grid.width, grid.height, grid.scale / dpr];
  const cover = touch ? padCover(layoutPad({ w, h, css }), w, h) : { bottom: 0 };
  return { width: w, height: h, css, cover, insets: insetsOf(cover) };
}

/** No picture of the interface can be fetched here. It draws what it draws itself. */
export const noArt = (): Art => {
  vi.spyOn(console, 'warn').mockImplementation(() => {});
  return new Art(() => Promise.reject(new Error('no files in here')));
};

/**
 * The browser around a match: a page that is this window, a clock and frames that the test moves on.
 * The size is read each time, so a test may change it.
 */
export function openWindow(size: TestWindow, now: () => number, calm = false): HTMLElement {
  vi.spyOn(performance, 'now').mockImplementation(now);
  vi.stubGlobal('devicePixelRatio', size.dpr);
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion') ? calm : query.includes('coarse') && size.touch,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, putImageData: () => {}, drawImage: () => {} } as never;
  });
  const host = document.createElement('div');
  host.getBoundingClientRect = () =>
    ({ left: 0, top: 0, width: size.width, height: size.height }) as DOMRect;
  return host;
}

export const testScreen = (
  host: HTMLElement,
  input: InputManager,
  onAnswer?: GameScreenOptions['onAnswer'],
): GameScreen => new GameScreen({ place: { host }, input, art: noArt(), onAnswer });

/** As much as the interface ever writes over a running play. */
export function writeAll(
  { pixels, width, height }: Picture,
  { css, cover }: Room,
  bar: BarState,
  notice: string,
  prompts: readonly Prompt[],
): void {
  const grid = { w: width, h: height, zoom: 1, css };
  const ui = makeUi(grid, noArt(), new DeviceWatch().hands, {
    surface: new Surface(width, height, pixels),
  });
  drawScoreBar(ui, bar);
  drawNotice(ui, notice, 1);
  drawHints(ui, prompts, cover.bottom);
}
