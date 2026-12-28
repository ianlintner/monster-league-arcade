/**
 * The real football match, shown on the stage. The match scene runs as always; this one only
 * replaces what draws it, and turns the stick so that up runs up the screen.
 */
import {
  FrameClock,
  NO_INSETS,
  StageScreen,
  drawStandInHud,
  exposeStage,
  onReducedMotion,
  seldom,
  standInInsets,
  type HudLines,
  type PictureInsets,
  type StagePlace,
} from '@monster-league/shared-core/stage';
import type { InputSnapshot } from '@monster-league/shared-core';
import { isTouchMode } from '../scenes/hudBridge';
import { MatchScene } from '../scenes/MatchScene';
import type { TeamId } from '../sim/index';
import type { Onboarding } from '../ui/onboarding';
import { FootballStage } from './footballStage';
import { hudLines } from './hudLines';
import type { FootballArt } from './loadArt';

/**
 * Turn the stick to the field: the engine counts downfield and to the offence's right, and both
 * teams attack up the screen, so pushing up is downfield for everybody.
 */
export function upfield(stick: InputSnapshot): InputSnapshot {
  return { ...stick, x: -stick.y, y: stick.x };
}

export class StageScene extends MatchScene {
  static place: StagePlace;
  static art: FootballArt;
  private screen!: StageScreen;
  private show!: FootballStage;
  private insets: PictureInsets = NO_INSETS;
  private readonly clock = new FrameClock();
  private readonly touch = seldom(() => isTouchMode());
  /** Less motion: no hit holds the match, neither the stage's hold nor the freeze of a tackle. */
  skipFreeze = false;

  /** The stage brings its own pictures, loaded before the match starts. */
  override preload(): void {}

  protected override buildView(): void {
    this.show = new FootballStage(StageScene.art.props, StageScene.art.teams);
    this.screen = new StageScreen(StageScene.place, (picture, covered) => {
      this.insets = standInInsets(covered, picture.width);
      this.show.resize(picture, this.insets);
    });
    const forget = onReducedMotion((reduced) => {
      this.show.stage.impact.reducedMotion = reduced;
      this.skipFreeze = reduced;
    });
    const release = (): void => {
      this.events.off('shutdown', release);
      this.events.off('destroy', release);
      forget();
      this.screen.dispose();
    };
    this.events.once('shutdown', release);
    this.events.once('destroy', release);
    const scene = (): StageScene => this;
    exposeStage(this.show, this.screen, this.clock, {
      get ball() {
        return scene().show.ball;
      },
      get words() {
        return scene().words;
      },
    });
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
    this.clock.start();
    // A big hit holds the whole match for a few hundredths of a second, not only the picture.
    super.update(time, this.show.stage.pass(Math.min(delta, 50) / 1000) * 1000);
    this.clock.stop();
  }

  protected override drawMatch(dt: number): void {
    const { show, screen } = this;
    show.update(dt, this);
    this.damagePopups = show.popups(this.damagePopups, dt);
    this.casualties = show.casualties(this.casualties, dt);
    show.draw(this, (picture) => drawStandInHud(picture, this.words, this.insets));
    if (this.looseBall && (this.looseBall.ttl -= dt) <= 0) this.looseBall = null;
    screen.present();
  }

  /** The words in the picture. */
  get words(): HudLines {
    return hudLines(this, MatchScene.setup, this.touch());
  }
}
