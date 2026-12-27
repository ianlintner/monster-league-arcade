/** A hockey match on the stage for tests: real engine, real buttons, plain blocks for pictures. */
import { vi } from 'vitest';
import type { ArcadeButton, ExtraButton } from '@monster-league/shared-core';
import {
  NO_COVER,
  SIZE_STEPS,
  makeKit,
  type Cover,
  type PropArt,
  type PropBox,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';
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
const art: PropArt = { kit: makeKit([0xdb6db6]), sizes: SIZE_STEPS.map(() => block(20, 16)) };

/** A prop box that has every prop anybody asks for. */
export const props: PropBox = new Proxy(new Map<string, PropArt>(), {
  get: (map, key) => (key === 'get' ? () => art : Reflect.get(map, key, map)),
});

export const blockTeam = (): HockeyTeam => ({
  book: { drawing: () => ({ frame: block(24, 48), flip: false }) },
  kit: makeKit([0x4992ff]),
  gloves: 0x922424,
});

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
  end(): void;
}

export interface Circumstances extends Partial<Pick<HockeyGameOptions, 'onChangeTeams' | 'touch'>> {
  readonly window?: { width: number; height: number; cover: Cover };
}

const SMALL = { width: 320, height: 240, cover: NO_COVER };

/** Start a match nobody paints: everything happens, but many times faster. */
export function startGame(
  config: Partial<MatchConfig> = {},
  { window: size = SMALL, touch = () => false, onChangeTeams }: Circumstances = {},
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
    end() {
      game.stop();
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    },
  };
}
