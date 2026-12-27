/**
 * The real football match, shown on the stage. The match scene runs as always; this one only
 * replaces what draws it, and turns the stick so that up runs up the screen.
 */
import { StageScreen, type PictureInsets, type PixelGrid } from '@monster-league/shared-core/stage';
import type { InputSnapshot } from '@monster-league/shared-core';
import { isTouchMode } from '../scenes/hudBridge';
import { MatchScene } from '../scenes/MatchScene';
import type { TeamId } from '../sim/index';
import type { Onboarding } from '../ui/onboarding';
import { FootballStage } from './footballStage';
import { hudLines } from './hudLines';
import type { FootballArt } from './loadArt';
import { SCORE_HEIGHT, drawStandInHud } from './standInHud';

/**
 * Turn the stick to the field: the engine counts downfield and to the offence's right, and both
 * teams attack up the screen, so pushing up is downfield for everybody.
 */
export function upfield(stick: InputSnapshot): InputSnapshot {
  return { ...stick, x: -stick.y, y: stick.x };
}

/** What the page knows about the room around the picture, in CSS pixels. */
export interface StagePlace {
  readonly host: HTMLElement;
  /** Height at the bottom that touch controls cover. */
  readonly covered: () => number;
}

export class StageScene extends MatchScene {
  static place: StagePlace;
  static art: FootballArt;
  private screen!: StageScreen;
  private show!: FootballStage;
  private insets: PictureInsets = { top: SCORE_HEIGHT, right: 0, bottom: 0, left: 0 };
  /** Script time of the last frames in milliseconds, for the speed test. */
  private readonly frameTimes: number[] = [];

  /** The stage brings its own pictures, loaded before the match starts. */
  override preload(): void {}

  protected override buildView(): void {
    const { host, covered } = StageScene.place;
    this.show = new FootballStage(StageScene.art.props, StageScene.art.teams);
    this.screen = new StageScreen(host, {
      onFit: (grid: PixelGrid, picture) => {
        const bottom = Math.round((covered() * grid.dpr) / grid.scale);
        this.insets = { top: SCORE_HEIGHT, right: 0, bottom, left: 0 };
        this.show.fit(picture, this.insets);
      },
    });
    const calm = window.matchMedia('(prefers-reduced-motion: reduce)');
    const follow = (): void => {
      this.show.stage.impact.reducedMotion = calm.matches;
    };
    follow();
    calm.addEventListener('change', follow);
    const release = (): void => {
      this.events.off('shutdown', release);
      this.events.off('destroy', release);
      calm.removeEventListener('change', follow);
      this.screen.dispose();
    };
    this.events.once('shutdown', release);
    this.events.once('destroy', release);
    exposeStage(this.show, this.screen, this.frameTimes);
  }

  /** Prompts are part of the picture; no card stops the first match. */
  protected override mountPrompts(): Onboarding {
    return { isOpen: () => false, setPrompt: () => {}, dispose: () => {} };
  }

  override activeInputFor(team: TeamId): InputSnapshot {
    const stick = super.activeInputFor(team);
    return this.mode === 'LIVE' ? upfield(stick) : stick;
  }

  override update(time: number, delta: number): void {
    const from = performance.now();
    // A big hit holds the whole match for a few hundredths of a second, not only the picture.
    super.update(time, this.show.stage.pass(Math.min(delta, 50) / 1000) * 1000);
    this.frameTimes.push(performance.now() - from);
    if (this.frameTimes.length > 600) this.frameTimes.shift();
  }

  protected override drawMatch(dt: number): void {
    const { show, screen } = this;
    show.update(dt, this);
    show.draw(this);
    this.damagePopups = show.popups(this.damagePopups, dt);
    this.casualties = this.casualties.filter((c) => (c.ttl -= dt) > 0);
    if (this.looseBall && (this.looseBall.ttl -= dt) <= 0) this.looseBall = null;
    drawStandInHud(screen.picture, hudLines(this, MatchScene.setup, isTouchMode()), this.insets);
    screen.present();
  }
}

/** What tests and measurements read from the stage. */
export interface StageHandle {
  readonly grid: PixelGrid;
  readonly camera: { u: number; w: number };
  readonly time: number;
  readonly frameTimes: readonly number[];
  readonly particles: number;
  readonly players: readonly { id: string; u: number; w: number; facing: number; move: string }[];
  /** Fill the air up to `amount` particles, to measure a busy frame. Returns how many there are. */
  flurry(amount: number): number;
}

function exposeStage(show: FootballStage, screen: StageScreen, frameTimes: number[]): void {
  const handle: StageHandle = {
    get grid() {
      return screen.grid;
    },
    get camera() {
      return show.stage.camera;
    },
    get time() {
      return show.stage.time;
    },
    frameTimes,
    get particles() {
      return show.stage.particles.count;
    },
    get players() {
      return show.cast.map(({ id, u, w, facing, move }) => ({ id, u, w, facing, move }));
    },
    flurry: (amount) => show.flurry(amount),
  };
  (window as unknown as { __stage?: StageHandle }).__stage = handle;
}
