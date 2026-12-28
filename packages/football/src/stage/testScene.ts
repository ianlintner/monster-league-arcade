/**
 * A match on the stage for tests: the real scene, the real rules and the real buttons. Only Phaser
 * and the canvas are stand-ins, so a test file that uses this must replace Phaser first:
 * `vi.mock('phaser', () => import('./testPhaser'))`.
 */
import { vi } from 'vitest';
import { InputManager, type ArcadeButton } from '@monster-league/shared-core';
import {
  NO_COVER,
  type HudLines,
  type StageHandle,
  type StagePlace,
} from '@monster-league/shared-core/stage';
import { MatchScene } from '../scenes/MatchScene';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import type { MatchRuntime } from '../scenes/matchController';
import type { BallPlace } from './ball';
import type { Onboarding } from '../ui/onboarding';
import { FootballStage } from './footballStage';
import { hudLines } from './hudLines';
import { StageScene } from './stageScene';
import { anyProp, blockTeam, type TestWindow } from './testMatch';

const FRAME = 1 / 60;

/** The rules of a match, and somebody at the buttons. */
export interface Play<S extends MatchScene = MatchScene> {
  readonly scene: S & Pick<MatchRuntime, 'mode' | 'patChoice'>;
  /** Let one frame pass. */
  frame(): void;
  /** Let frames pass until something is so; `each` looks at every one of them. */
  until(done: () => boolean, each?: () => void, seconds?: number): void;
  /** Hold a button or let go of it, like a thumb on the touch controls. */
  hold(button: ArcadeButton, down?: boolean): void;
  /** Press a button for a moment. */
  tap(button: ArcadeButton): void;
  /** Press the key with this letter on the keyboard for a moment, instead of the pad. */
  type(letter: string): void;
  /** Push the stick on the screen, until it is told otherwise. */
  push(...ways: ('up' | 'down' | 'left' | 'right')[]): void;
  end(): void;
}

export interface PlayedMatch extends Play<StageScene> {
  readonly stage: StageHandle & { readonly ball: BallPlace };
  /** The words in the picture. */
  words(touch?: boolean): HudLines;
  /** Whether the last frame was painted. */
  painted(): boolean;
}

export interface Circumstances {
  readonly reducedMotion?: boolean;
  /** Paint only every so many frames, or none at all with 0: many times faster. */
  readonly paintEvery?: number;
  readonly window?: TestWindow;
}

const SMALL: TestWindow = { width: 320, height: 240, cover: NO_COVER };

/** A window whose pixels are the game's. Its size is read each time, so a test may change it. */
function place(room: TestWindow = SMALL): StagePlace {
  const host = document.createElement('div');
  host.getBoundingClientRect = () => ({ width: room.width, height: room.height }) as DOMRect;
  return { host, covered: () => room.cover };
}

/** A match with no picture at all, for tests of rules and words. */
class PlainScene extends MatchScene {
  skipFreeze = false;
  protected override buildView(): void {}
  protected override drawMatch(): void {}
  protected override mountPrompts(): Onboarding {
    return { isOpen: () => false, setPrompt: () => {}, dispose: () => {} };
  }
}

type Options = Omit<MatchOptions, 'input'>;

function play<S extends MatchScene>(options: Options, reducedMotion: boolean, make: () => S) {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  vi.stubGlobal('matchMedia', (query: string) => ({
    matches: query.includes('reduced-motion') && reducedMotion,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  const input = new InputManager();
  prepareMatch({ ...options, input });
  const scene = make();
  scene.create();

  const frame = (): void => {
    now += FRAME * 1000;
    scene.update(now, FRAME * 1000);
  };
  const hold = (button: ArcadeButton, down = true): void => {
    input.setTouch(0, button, down);
    frame();
    frame();
  };
  const controls: Play<S> = {
    scene,
    frame,
    until(done, each = () => {}, seconds = 30) {
      for (let left = seconds / FRAME; !done(); left--) {
        if (left <= 0) throw new Error(`still ${scene.mode} after ${seconds} seconds`);
        frame();
        each();
      }
    },
    hold,
    tap(button) {
      hold(button);
      hold(button, false);
    },
    type(letter) {
      const press = (kind: 'keydown' | 'keyup'): void => {
        window.dispatchEvent(new KeyboardEvent(kind, { code: `Key${letter}` }));
      };
      press('keydown');
      // Whoever types has no thumb left on the pad.
      for (const button of ['A', 'B', 'C'] as const) input.setTouch(0, button, false);
      frame();
      frame();
      press('keyup');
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
  return controls;
}

/** Only the rules and the buttons. */
export function startRules(options: Options = {}, reducedMotion = false): Play<PlainScene> {
  const match = play(options, reducedMotion, () => new PlainScene());
  match.scene.skipFreeze = reducedMotion;
  return match;
}

/** The whole match as `?look=new` shows it. */
export function startMatch(
  options: Options = {},
  { reducedMotion = false, paintEvery = 1, window: size }: Circumstances = {},
): PlayedMatch {
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function (
    this: HTMLCanvasElement,
  ) {
    return { canvas: this, putImageData: () => {}, drawImage: () => {} } as never;
  });
  vi.stubGlobal('ImageData', class {});
  const { draw } = FootballStage.prototype;
  let frames = 0;
  let painted = false;
  vi.spyOn(FootballStage.prototype, 'draw').mockImplementation(function (
    this: FootballStage,
    ...frame
  ) {
    painted = paintEvery > 0 && frames++ % paintEvery === 0;
    if (painted) draw.apply(this, frame);
  });
  StageScene.place = place(size);
  StageScene.art = { props: anyProp(), teams: { home: blockTeam(), away: blockTeam() } };
  const match = play(options, reducedMotion, () => new StageScene());
  return {
    ...match,
    stage: (window as unknown as { __stage: PlayedMatch['stage'] }).__stage,
    words: (touch = false) => hudLines(match.scene, MatchScene.setup, touch),
    painted: () => painted,
  };
}
