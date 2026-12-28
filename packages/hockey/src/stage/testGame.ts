/** A hockey match on the stage for tests: real engine, real buttons, plain blocks for pictures. */
import { vi } from 'vitest';
import type { ArcadeButton, ExtraButton } from '@monster-league/shared-core';
import {
  NO_COVER,
  Stage,
  makeKit,
  type Cover,
  type Picture,
  type PropBox,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import served from '../../../../public/assets/stage/props.json';
import { createHockeyInput } from '../scene/inputModel';
import type { MatchConfig } from '../sim/types';
import { HockeyGame, type HockeyGameOptions } from './hockeyGame';
import { HockeyStage, type HockeyTeam } from './hockeyStage';

const block = (width: number, height: number): SpriteFrame => ({
  width,
  height,
  footX: width >> 1,
  footY: height - 1,
  pixels: new Uint8Array(width * height).fill(1),
});

export interface TestWindow {
  readonly width: number;
  readonly height: number;
  /** What the touch controls lie over. */
  readonly cover: Cover;
}

/** Windows as the players have them. Held sideways, a thumb lies over each lower corner. */
export const WINDOWS: Readonly<Record<string, TestWindow>> = {
  'on a laptop': { width: 480, height: 270, cover: NO_COVER },
  'in half of a desktop': { width: 240, height: 243, cover: NO_COVER },
  'on an upright phone': { width: 293, height: 633, cover: { bottom: 190 } },
  'on a small upright phone': { width: 250, height: 445, cover: { bottom: 107 } },
  'on a sideways phone': {
    width: 633,
    height: 293,
    cover: { bottom: 0, left: { width: 114, height: 115 }, right: { width: 131, height: 84 } },
  },
  'on a small sideways phone': {
    width: 445,
    height: 250,
    cover: { bottom: 0, left: { width: 102, height: 102 }, right: { width: 122, height: 75 } },
  },
};

/** Every prop as a solid block of its real size, so it covers at least what the real one does. */
export const props: PropBox = {
  get: (name) => ({
    kit: makeKit([0xdb6db6]),
    sizes: served[name as keyof typeof served].map(([, , width, height]) => block(width!, height!)),
  }),
};
export const blockTeam = (): HockeyTeam => ({
  book: { drawing: () => ({ frame: block(24, 48), flip: false }) },
  kit: makeKit([0x4992ff]),
  gloves: 0x922424,
});

/**
 * Paint one body in a colour that nothing else has. Returns how much of it a finished picture
 * shows: 1 is all of it.
 */
export function tagged(id: string): (picture: Picture) => number {
  const TAG = 0xff123456;
  const kit = { bands: Array.from({ length: 4 }, () => new Uint32Array(64).fill(TAG)) };
  let whole = 0;
  const tag = (body: Upright): Upright => ({
    ...body,
    kit,
    drawing: (size) => {
      const drawing = body.drawing(size);
      whole = drawing.frame.pixels.filter(Boolean).length;
      return drawing;
    },
  });
  const { draw } = Stage.prototype;
  vi.spyOn(Stage.prototype, 'draw').mockImplementation(function (this: Stage, bodies, ...layers) {
    draw.call(
      this,
      bodies.map((body) => (body.id === id ? tag(body) : body)),
      ...layers,
    );
  });
  return ({ pixels }) => pixels.filter((colour) => colour === TAG).length / whole;
}

type Control = ArcadeButton | ExtraButton | 'up' | 'down' | 'left' | 'right';

export interface PlayedGame {
  readonly game: HockeyGame;
  /** Let one frame of the screen pass. */
  frame(): void;
  /** Let frames pass until something is so. */
  until(done: () => boolean, seconds?: number): void;
  /** Hold a button or a direction, or let go of it. */
  hold(control: Control, down?: boolean, player?: 0 | 1): void;
  /** Press a button for a moment. */
  tap(control: Control, player?: 0 | 1): void;
  /** Press the key with this letter on the keyboard for a moment. */
  type(letter: string): void;
  end(): void;
}

export interface Circumstances extends Partial<
  Pick<HockeyGameOptions, 'onChangeTeams' | 'touch' | 'newSeed'>
> {
  readonly window?: TestWindow;
}

const SMALL: TestWindow = { width: 320, height: 240, cover: NO_COVER };

/** Start a match nobody paints: everything happens, but many times faster. */
export function startGame(
  config: Partial<MatchConfig> = {},
  {
    window: size = SMALL,
    touch = () => false,
    newSeed = () => 2,
    onChangeTeams,
  }: Circumstances = {},
): PlayedGame {
  let now = 0;
  let asked = 0;
  const waiting = new Map<number, FrameRequestCallback>();
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    waiting.set(++asked, callback);
    return asked;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id));
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, putImageData: () => {}, drawImage: () => {} } as never;
  });
  vi.spyOn(HockeyStage.prototype, 'draw').mockImplementation(() => {});

  const host = document.createElement('div');
  host.getBoundingClientRect = () => ({ width: size.width, height: size.height }) as DOMRect;
  const input = createHockeyInput(config.humans?.length ?? 1);
  const game = new HockeyGame(
    { host, covered: () => size.cover },
    { props, teams: { home: blockTeam(), away: blockTeam() } },
    {
      config: { seed: 1, humans: ['home'], ...config },
      input,
      audio: null,
      touch,
      newSeed,
      ...(onChangeTeams ? { onChangeTeams } : {}),
    },
  );
  const frame = (): void => {
    now += 1000 / 60;
    const due = [...waiting.values()];
    waiting.clear();
    for (const callback of due) callback(now);
  };
  const hold: PlayedGame['hold'] = (control, down = true, player = 0) => {
    input.setTouch(player, control, down);
    frame();
    frame();
  };
  return {
    game,
    frame,
    hold,
    until(done, seconds = 30) {
      for (let left = seconds * 60; !done(); left--) {
        if (left <= 0) throw new Error(`still ${game.match.phase} after ${seconds} seconds`);
        frame();
      }
    },
    tap(control, player = 0) {
      hold(control, true, player);
      hold(control, false, player);
    },
    type(letter) {
      for (const kind of ['keydown', 'keyup']) {
        window.dispatchEvent(new KeyboardEvent(kind, { code: `Key${letter}` }));
        frame();
        frame();
      }
    },
    end() {
      game.stop();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    },
  };
}
