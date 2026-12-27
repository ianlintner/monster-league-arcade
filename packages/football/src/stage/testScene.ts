/**
 * A match on the stage for tests: the real scene, the real rules and the real buttons. Only Phaser
 * and the canvas are stand-ins, so a test file that uses this must replace Phaser first:
 * `vi.mock('phaser', () => import('./testPhaser'))`.
 */
import { vi } from 'vitest';
import { InputManager, type ArcadeButton } from '@monster-league/shared-core';
import {
  NO_COVER,
  type Cover,
  type HudLines,
  type StageHandle,
  type StagePlace,
} from '@monster-league/shared-core/stage';
import { MatchScene } from '../scenes/MatchScene';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import type { BallPlace } from './ball';
import { FootballStage } from './footballStage';
import { hudLines } from './hudLines';
import { StageScene } from './stageScene';
import { anyProp, blockTeam } from './testMatch';

const FRAME = 1 / 60;

/** Windows as the players have them. Held sideways, a thumb lies over each lower corner. */
export const WINDOWS: Readonly<Record<string, { width: number; height: number; cover: Cover }>> = {
  'on a laptop': { width: 480, height: 270, cover: NO_COVER },
  'on an upright phone': { width: 293, height: 633, cover: { bottom: 190 } },
  'on a sideways phone': {
    width: 633,
    height: 293,
    cover: { bottom: 0, left: { width: 108, height: 107 }, right: { width: 121, height: 81 } },
  },
};

export interface PlayedMatch {
  readonly scene: StageScene;
  readonly stage: StageHandle & { readonly ball: BallPlace };
  /** The words in the picture. */
  words(touch?: boolean): HudLines;
  /** Let one frame pass. */
  frame(): void;
  /** Let frames pass until something is so; `each` looks at every one of them. */
  until(done: () => boolean, each?: () => void, seconds?: number): void;
  /** Press a button for a moment, like a thumb on the touch controls. */
  tap(button: ArcadeButton): void;
  /** Push the stick on the screen, until it is told otherwise. */
  push(...ways: ('up' | 'down' | 'left' | 'right')[]): void;
  end(): void;
}

export interface Circumstances {
  readonly reducedMotion?: boolean;
  /** Everything happens, but nobody paints it: many times faster. */
  readonly blind?: boolean;
  readonly window?: { width: number; height: number; cover: Cover };
}

const SMALL = { width: 320, height: 240, cover: NO_COVER };

/** A window whose pixels are the game's. */
function place({ width, height, cover } = SMALL): StagePlace {
  const host = document.createElement('div');
  host.getBoundingClientRect = () => ({ width, height }) as DOMRect;
  return { host, covered: () => cover };
}

export function startMatch(
  options: Omit<MatchOptions, 'input'> = {},
  { reducedMotion = false, blind = false, window: size }: Circumstances = {},
): PlayedMatch {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, putImageData: () => {}, drawImage: () => {} } as never;
  });
  vi.stubGlobal('ImageData', class {});
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion') && reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));

  if (blind) vi.spyOn(FootballStage.prototype, 'draw').mockImplementation(() => {});

  const input = new InputManager();
  prepareMatch({ ...options, input });
  StageScene.place = place(size);
  StageScene.art = { props: anyProp(), teams: { home: blockTeam(), away: blockTeam() } };
  const scene = new StageScene();
  scene.create();

  const frame = (): void => {
    now += FRAME * 1000;
    scene.update(now, FRAME * 1000);
  };
  return {
    scene,
    stage: (window as unknown as { __stage: PlayedMatch['stage'] }).__stage,
    words: (touch = false) => hudLines(scene, MatchScene.setup, touch),
    frame,
    until(done, each = () => {}, seconds = 30) {
      for (let left = seconds / FRAME; !done(); left--) {
        if (left <= 0) throw new Error(`still ${scene.mode} after ${seconds} seconds`);
        frame();
        each();
      }
    },
    tap(button) {
      input.setTouch(0, button, true);
      frame();
      frame();
      input.setTouch(0, button, false);
      frame();
      frame();
    },
    push(...ways) {
      for (const way of ['up', 'down', 'left', 'right'] as const) {
        input.setTouch(0, way, ways.includes(way));
      }
    },
    end() {
      (scene.events as unknown as { emit(name: string): void }).emit('shutdown');
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    },
  };
}
