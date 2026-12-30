/**
 * A match on the stage for tests: the real scene, the real rules and the real buttons. Only Phaser
 * and the canvas are stand-ins, so a test file that uses this must replace Phaser first:
 * `vi.mock('phaser', () => import('./testPhaser'))`.
 */
import { vi } from 'vitest';
import { InputManager, type ArcadeButton } from '@monster-league/shared-core';
import type { StageHandle } from '@monster-league/shared-core/stage';
import {
  openWindow,
  testScreen,
  type TestWindow,
} from '../../../shared-core/src/stage/testWindows';
import { MatchScene } from '../scenes/MatchScene';
import { prepareMatch, type MatchOptions } from '../scenes/matchBoot';
import type { MatchRuntime } from '../scenes/matchController';
import type { Onboarding } from '../ui/onboarding';
import type { BallPlace } from './ball';
import { FootballStage } from './footballStage';
import type { FootballArt } from './loadArt';
import type { MatchInterface } from './matchInterface';
import { StageScene, type Ways } from './stageScene';
import { anyProp, blockTeam } from './testMatch';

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
  readonly ui: MatchInterface;
  /** All that the hidden text next to the picture says right now. */
  heard(): string;
  /** Whether the last frame was painted. */
  painted(): boolean;
  /** Wait until the cards are up and can be chosen. */
  asked(): void;
  /** Press the card with this play, turning the pages until it is there. */
  choose(play: string): void;
  /** Snap the ball as soon as everybody stands. */
  snap(): void;
}

export interface Circumstances {
  readonly reducedMotion?: boolean;
  /** Paint only every so many frames, or none at all with 0: many times faster. */
  readonly paintEvery?: number;
  readonly window?: TestWindow;
  readonly ways?: Ways;
  readonly onAnswer?: (by: string) => void;
  /** Real pictures instead of blocks, to look at what a match shows. */
  readonly art?: FootballArt;
}

const SMALL: TestWindow = { width: 320, height: 240, dpr: 1, touch: false };

/** A match with no picture at all, for tests of rules and words. */
class PlainScene extends MatchScene {
  skipFreeze = false;
  protected override buildView(): void {}
  protected override drawMatch(): void {}
  protected override mountPrompts(): Onboarding {
    return { isOpen: () => false, dismiss: () => {}, setPrompt: () => {}, dispose: () => {} };
  }
}

type Options = Omit<MatchOptions, 'input'>;

function play<S extends MatchScene>(
  options: Options,
  { window: size = SMALL, reducedMotion = false }: Circumstances,
  make: (host: HTMLElement, input: InputManager) => S,
) {
  let now = 0;
  const host = openWindow(size, () => now, reducedMotion);
  const input = new InputManager();
  prepareMatch({ ...options, input });
  const scene = make(host, input);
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
  const match = play(options, { reducedMotion }, () => new PlainScene());
  match.scene.skipFreeze = reducedMotion;
  return match;
}

/** The whole match as `?look=new` shows it. */
export function startMatch(options: Options = {}, around: Circumstances = {}): PlayedMatch {
  const { paintEvery = 1, ways = {}, onAnswer } = around;
  const blocks = (): FootballArt => ({
    props: anyProp(),
    teams: { home: blockTeam(), away: blockTeam() },
  });
  const { draw } = FootballStage.prototype;
  let frames = 0;
  let painted = false;
  vi.spyOn(FootballStage.prototype, 'draw').mockImplementation(function (
    this: FootballStage,
    ...frame
  ) {
    painted = paintEvery > 0 && frames++ % paintEvery === 0;
    if (painted) draw.apply(this, frame);
    // the field may be left out, but not the interface: its clock runs with its pictures
    else frame[1]?.(this.stage.picture, this.stage.camera);
  });
  let page!: HTMLElement;
  const match = play(options, around, (host, input) => {
    page = host;
    StageScene.canvas = testScreen(host, input, onAnswer);
    StageScene.art = around.art ?? blocks();
    StageScene.stadium = 'THE YARD';
    StageScene.ways = ways;
    return new StageScene();
  });
  const { scene, until, tap, push, frame } = match;
  const { ui } = scene;
  const asked = (): void => until(() => scene.mode === 'PICK' && ui.choosing);
  return {
    ...match,
    stage: (window as unknown as { __stage: PlayedMatch['stage'] }).__stage,
    ui,
    heard: () =>
      [...page.querySelectorAll('[data-testid="ui16-live"] > *')]
        .map(({ textContent }) => textContent)
        .filter(Boolean)
        .join(' | '),
    painted: () => painted,
    asked,
    choose(play) {
      asked();
      for (let page = 0; !ui.hud.shown.includes(play); page++) {
        if (page > 9) throw new Error(`no card for ${play}`);
        push('right');
        frame();
        push();
        for (let i = 0; i < 12; i++) frame();
      }
      tap((['A', 'B', 'C'] as const)[ui.hud.shown.indexOf(play)]!);
    },
    snap() {
      until(() => scene.mode === 'PRE_SNAP');
      tap('C');
      until(() => scene.mode === 'LIVE');
    },
  };
}
