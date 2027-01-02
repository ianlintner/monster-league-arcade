/** A hockey match on the stage for tests: real engine, real buttons, plain blocks for pictures. */
import { vi } from 'vitest';
import type { ArcadeButton, ExtraButton } from '@monster-league/shared-core';
import {
  Stage,
  makeKit,
  type Picture,
  type PropBox,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import served from '../../../../public/assets/stage/props.json';
import { noArt, openWindow, type TestWindow } from '../../../shared-core/src/stage/testWindows';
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
  /** All that the hidden text next to the picture says right now. */
  heard(): string;
  end(): void;
}

export interface Circumstances extends Partial<
  Pick<HockeyGameOptions, 'onChangeTeams' | 'newSeed' | 'sound'>
> {
  readonly window?: TestWindow;
}

const SMALL: TestWindow = { width: 320, height: 240, dpr: 1, touch: false };

/** Start a match nobody paints: everything happens, but many times faster. */
export function startGame(
  config: Partial<MatchConfig> = {},
  { window: size = SMALL, newSeed = () => 2, onChangeTeams, sound }: Circumstances = {},
): PlayedGame {
  let now = 0;
  let asked = 0;
  const waiting = new Map<number, FrameRequestCallback>();
  const host = openWindow(size, () => now);
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    waiting.set(++asked, callback);
    return asked;
  });
  vi.stubGlobal('cancelAnimationFrame', (id: number) => waiting.delete(id));
  // the ice is not painted, but the interface is: its clock runs with its pictures
  vi.spyOn(HockeyStage.prototype, 'draw').mockImplementation(function (
    this: HockeyStage,
    _,
    words,
  ) {
    words?.(this.stage.picture, this.stage.camera);
  });

  const input = createHockeyInput(config.humans?.length ?? 1);
  const game = new HockeyGame(
    { host },
    { interface: noArt(), props, teams: { home: blockTeam(), away: blockTeam() } },
    {
      config: { seed: 1, humans: ['home'], ...config },
      input,
      audio: null,
      newSeed,
      ...(onChangeTeams ? { onChangeTeams } : {}),
      ...(sound ? { sound } : {}),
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
    heard: () =>
      [...host.querySelectorAll('[data-testid="ui16-live"] > *')]
        .map(({ textContent }) => textContent)
        .filter(Boolean)
        .join(' | '),
    end() {
      game.stop();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    },
  };
}
