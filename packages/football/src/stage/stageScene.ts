/**
 * The real football match, shown on the stage. The match scene runs as always; this one replaces
 * what draws it and what asks for the next play, and turns the stick so that up runs up the screen.
 */
import {
  FrameClock,
  exposeStage,
  onReducedMotion,
  type GameScreen,
} from '@monster-league/shared-core/stage';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '@monster-league/shared-core';
import { badgeFor } from '@monster-league/shared-core/ui16';
import { MatchScene } from '../scenes/MatchScene';
import { cuesForPlayResult } from '../scenes/matchAudio';
import { bowlComplete, resolvePatChoice } from '../scenes/matchOutcome';
import { menuOpen } from '../scenes/preSnapRouter';
import type { PlayResult, TeamId } from '../sim/index';
import type { Onboarding } from '../ui/onboarding';
import { FootballStage } from './footballStage';
import type { FootballArt } from './loadArt';
import type { MatchDesk } from './matchDesk';
import { MatchInterface } from './matchInterface';
import { PatientAudio } from './patientAudio';

/** Where a match leads to. */
export interface Ways {
  /** To the choice of teams, on the same picture. */
  readonly newTeams?: () => void;
  /** Out of the game. */
  readonly leave?: () => void;
  /** Whether there is sound, and how to turn it off and on. */
  readonly sound?: { readonly on: () => boolean; readonly turn: () => void };
}

/** A frame that has taken less than this many milliseconds draws ground for later, so many yards ahead. */
const QUICK = 2.2;
const AHEAD = 40;
/** Seconds between the last player at his place and the snap of the other team. */
const CPU_BREATH = 0.45;

/**
 * Turn the stick to the field: the engine counts downfield and to the offence's right, and both
 * teams attack up the screen, so pushing up is downfield for everybody.
 */
export function upfield(stick: InputSnapshot): InputSnapshot {
  return { ...stick, x: -stick.y, y: stick.x };
}

export class StageScene extends MatchScene implements MatchDesk {
  /** The picture of the visit, which was there before the match and stays after it. */
  static canvas: GameScreen;
  static art: FootballArt;
  static ways: Ways = {};
  /** The name of the place, for the kick-off. */
  static stadium = '';
  ui!: MatchInterface;
  private picture!: GameScreen;
  private show!: FootballStage;
  private readonly clock = new FrameClock();
  /** In this frame the buttons belong to the interface. */
  private asking = false;
  /** Somebody wants the ball before everybody stands at his place. */
  private eager = false;
  /** When the pause menu came up. */
  private stopped = 0;
  private away = { thrown: false, kicked: false };
  override audio = new PatientAudio(MatchScene.audioSink);
  /** Seconds until everybody knows how the kick ends that has just begun. */
  private suspense = 0;
  /** The computer's try for the extra point is kicked before the player's eyes. */
  readonly showsTries = true;
  /** Less motion: no hit holds the match, neither the stage's hold nor the freeze of a tackle. */
  skipFreeze = false;

  /** The stage brings its own pictures, loaded before the match starts. */
  override preload(): void {}

  protected override buildView(): void {
    const { canvas, art } = StageScene;
    this.picture = canvas;
    this.show = new FootballStage(art.props, art.teams);
    this.show.faceOf = (button) => badgeFor(button, canvas.host.devices.hands);
    this.ui = this.buildInterface(canvas);
    canvas.hand(this.ui, (picture, insets) => this.show.resize(picture, insets));
    const forget = onReducedMotion((reduced) => {
      this.show.stage.impact.reducedMotion = reduced;
      this.skipFreeze = reduced;
    });
    const release = (): void => {
      this.events.off('shutdown', release);
      this.events.off('destroy', release);
      forget();
    };
    this.events.once('shutdown', release);
    this.events.once('destroy', release);
    this.expose();
  }

  private buildInterface(game: GameScreen): MatchInterface {
    const { ways, stadium } = StageScene;
    const { home, away } = MatchScene.setup;
    const { sound, leave, newTeams } = ways;
    const restart = { label: 'RESTART', run: () => this.restartMatch() };
    return new MatchInterface({
      desk: this,
      game,
      teams: { home, away },
      place: stadium,
      pauseItems: [
        ...(this.isBowl ? [] : [restart]),
        ...(newTeams ? [{ label: 'NEW TEAMS', run: newTeams }] : []),
        ...(sound
          ? [
              {
                get label() {
                  return sound.on() ? 'SOUND: ON' : 'SOUND: OFF';
                },
                run: sound.turn,
              },
            ]
          : []),
        ...(leave ? [{ label: 'LEAVE', run: leave }] : []),
      ],
      labels: () => this.show.labels,
      onWhistle: (result, word, told) => this.whistled(result, word, told),
      onExtraPoint: (kind, good) => (this.suspense = this.show.tryExtra(kind, good)),
      onNewTeams: newTeams,
      onEnd: this.isBowl
        ? { label: 'BACK TO THE BRACKET', run: () => bowlComplete(this) }
        : undefined,
    });
  }

  private expose(): void {
    const scene = (): StageScene => this;
    exposeStage(this.show, this.picture.screen, this.clock, {
      get ball() {
        return scene().show.ball;
      },
      /** What the interface is doing, for tests that play the match like a person. */
      get ui() {
        const { takes, choosing, paused, covers } = scene().ui;
        return { takes, choosing, paused, covers };
      },
      get cost() {
        return scene().picture.host.cost;
      },
    });
  }

  // ------------------------------------------------------------- the match in new clothes

  /** Prompts are part of the picture; no card stops the first match. */
  protected override mountPrompts(): Onboarding {
    return { isOpen: () => false, dismiss: () => {}, setPrompt: () => {}, dispose: () => {} };
  }

  /** There is no page around the picture. */
  protected override refreshUi(): void {}

  callPlay(id: string): void {
    this.eager = false;
    this.match.callPlay(id);
  }

  callDefense(id: string): void {
    this.eager = false;
    this.defensePlayId = id;
    this.cpuHuddleClock = 0;
  }

  extraPoint(kind: 'KICK' | 'CONVERSION'): void {
    resolvePatChoice(this, kind);
  }

  protected override sampleInput(dt: number): void {
    super.sampleInput(dt);
    const before = this.ui.takes;
    // Two players take turns, and what concerns both, like the final score, is the first one's.
    const two = this.controllers.away === 'P2' && !this.ui.covers;
    const turn = two ? this.session.possession : 'home';
    this.picture.handTo(turn === 'away' ? 1 : 0);
    this.picture.host.feed(this.inputs[turn]);
    // a press that has called a play must not snap the ball as well
    this.asking = before || this.ui.takes;
  }

  override activeInputFor(team: TeamId): InputSnapshot {
    if (this.asking) return emptySnapshot();
    const stick = super.activeInputFor(team);
    return this.mode === 'LIVE' ? upfield(stick) : stick;
  }

  /** Whoever hikes before everybody is at his place gets the ball as soon as they are. */
  override pressedBtn(b: ArcadeButton, team: TeamId = this.session.possession): boolean {
    const pressed = super.pressedBtn(b, team);
    if (b !== 'C' || this.mode !== 'PRE_SNAP' || menuOpen(this)) return pressed;
    this.eager ||= pressed;
    if (!this.eager || !this.show.set) return false;
    this.eager = false;
    return true;
  }

  override releasedBtn(b: ArcadeButton, team: TeamId = this.session.possession): boolean {
    return !this.asking && super.releasedBtn(b, team);
  }

  override update(time: number, delta: number): void {
    this.clock.start();
    const dt = Math.min(delta, 50) / 1000;
    if (this.ui.paused) this.wait(dt);
    // A big hit holds the whole match for a few hundredths of a second, not only the picture.
    else super.update(time, this.show.stage.pass(dt) * 1000);
    this.lookAhead();
    this.clock.stop();
  }

  /** A quick frame draws ground for the next ones: during a long run there is no time for it. */
  private lookAhead(): void {
    const { floor, camera } = this.show.stage;
    floor.prepare(camera, AHEAD, () => this.clock.spent < QUICK);
  }

  /** The pause menu is up: nothing moves, and the clocks of the other coach stand still, too. */
  private wait(dt: number): void {
    this.stopped ||= performance.now();
    this.sampleInput(dt);
    if (!this.ui.paused) {
      const lost = performance.now() - this.stopped;
      this.cpuHuddleClock += lost;
      this.cpuSnapClock += lost;
      this.stopped = 0;
    }
    this.paint(0);
  }

  override restartMatch(): void {
    super.restartMatch();
    // the old match has nothing left to say or to write
    this.audio.drop();
    this.show.forget();
    this.suspense = 0;
    this.eager = false;
  }

  /** The ball is dead. Returns for how many seconds a kick is still in the air. */
  private whistled(result: PlayResult, word: string, told: boolean): number {
    this.suspense = this.show.whistle(result, word, this, told);
    // a kick has no sound of its own in the match: whistle and crowd, once the ball is there
    const kick = result.kind === 'PUNT' || result.kind === 'FIELD_GOAL';
    if (kick) this.audio.play(cuesForPlayResult(result, false));
    return this.suspense;
  }

  /** What the match does not say itself, that the ball leaves a hand or a foot, and what it does. */
  private hear(dt: number): void {
    const { audio, show } = this;
    const kicked = this.kickLocked !== null || show.kicked;
    const away = { thrown: this.ballFlight !== null, kicked };
    if (away.thrown && !this.away.thrown) audio.atOnce('pass-whoosh');
    if (away.kicked && !this.away.kicked) audio.atOnce('kick');
    this.away = away;
    if (this.mode !== 'BANNER') audio.hurry();
    audio.follow(dt, this.suspense);
    this.suspense = 0;
  }

  protected override drawMatch(dt: number): void {
    this.ui.follow(dt);
    this.hear(dt);
    if (this.mode === 'PRE_SNAP' && !this.show.set) {
      this.cpuSnapClock = Math.max(this.cpuSnapClock, performance.now() + CPU_BREATH * 1000);
    }
    this.paint(dt);
  }

  private paint(dt: number): void {
    const { show, picture, ui } = this;
    if (ui.covers) {
      picture.paint(() => {}, true);
      return;
    }
    show.stage.follow.raise(ui.raised(show.stage.view.height));
    show.stage.follow.keepAbove(ui.wordRows);
    show.update(dt, this);
    this.damagePopups = show.popups(this.damagePopups, dt);
    this.casualties = show.casualties(this.casualties, dt);
    picture.paint((words) => show.draw(this, words), ui.above);
    if (this.looseBall && (this.looseBall.ttl -= dt) <= 0) this.looseBall = null;
  }
}
