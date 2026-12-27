/**
 * The real football match, shown on the stage. The match scene runs as always; this one only
 * replaces what draws it, and turns the stick so that up runs up the screen.
 */
import {
  FrameClock,
  StageScreen,
  drawStandInHud,
  exposeStage,
  onReducedMotion,
  standInInsets,
  type PictureInsets,
  type PixelGrid,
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
  private insets: PictureInsets = standInInsets(0);
  private readonly clock = new FrameClock();

  /** The stage brings its own pictures, loaded before the match starts. */
  override preload(): void {}

  protected override buildView(): void {
    const { host, covered } = StageScene.place;
    this.show = new FootballStage(StageScene.art.props, StageScene.art.teams);
    this.screen = new StageScreen(host, {
      onFit: (grid: PixelGrid, picture) => {
        this.insets = standInInsets(Math.round((covered() * grid.dpr) / grid.scale));
        this.show.fit(picture, this.insets);
      },
    });
    const forget = onReducedMotion((reduced) => {
      this.show.stage.impact.reducedMotion = reduced;
    });
    const release = (): void => {
      this.events.off('shutdown', release);
      this.events.off('destroy', release);
      forget();
      this.screen.dispose();
    };
    this.events.once('shutdown', release);
    this.events.once('destroy', release);
    exposeStage(this.show, this.screen, this.clock);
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
    show.draw(this);
    this.damagePopups = show.popups(this.damagePopups, dt);
    this.casualties = this.casualties.filter((c) => (c.ttl -= dt) > 0);
    if (this.looseBall && (this.looseBall.ttl -= dt) <= 0) this.looseBall = null;
    drawStandInHud(screen.picture, hudLines(this, MatchScene.setup, isTouchMode()), this.insets);
    screen.present();
  }
}
