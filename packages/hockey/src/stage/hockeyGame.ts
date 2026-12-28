/**
 * Runs a hockey match on the stage: the engine at its fixed sixty ticks a second, the picture as
 * often as the screen wants, with bodies drawn between two ticks so motion is even on any screen.
 */
import {
  emptySnapshot,
  isInteractiveOrEditableTarget,
  type ArcadeButton,
  type InputManager,
  type InputSnapshot,
} from '@monster-league/shared-core';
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
import { HockeyAudio, type HockeyAudioSink } from '../scene/hockeyAudio';
import { scoreKey, scoreSnapshot, type ScoreSnapshot } from '../scene/scoreboard';
import { skipBreak } from '../sim/pace';
import { createMatch, step } from '../sim/sim';
import { TICK, type MatchConfig, type MatchState, type Vec } from '../sim/types';
import { Finger, stickTo } from './finger';
import { HockeyStage } from './hockeyStage';
import { hudLines } from './hudLines';
import { Human, humanFrame } from './humans';
import type { HockeyArt } from './loadArt';

export interface HockeyGameOptions {
  readonly config: Partial<MatchConfig>;
  readonly input: InputManager;
  readonly audio: HockeyAudioSink | null;
  /** Whether the first player has on-screen buttons, so prompts name those instead of keys. */
  readonly touch: () => boolean;
  /** The dice of a rematch. The page decides on them, as it did for the first match. */
  readonly newSeed: () => number;
  /** Called whenever the score, the clock or the phase changes. */
  readonly onScore?: (score: ScoreSnapshot) => void;
  /** Leave the match for the setup screen. Without it nobody is offered to. */
  readonly onChangeTeams?: () => void;
}

/** The longest step after a hiccup, in seconds. */
const LONGEST = 0.1;
/** A result ignores buttons for this many seconds, so a mashed shot cannot skip it. */
const RESULT_GUARD = 0.6;

/** Keys on a control of the page are its own, and so are the browser's shortcuts. */
const forTheGame = (event: KeyboardEvent): boolean =>
  !event.ctrlKey && !event.metaKey && !event.altKey && !isInteractiveOrEditableTarget(event.target);

export class HockeyGame {
  match: MatchState;
  readonly show: HockeyStage;
  readonly screen: StageScreen;
  private readonly options: HockeyGameOptions;
  private readonly humans: readonly Human[];
  private readonly audio: HockeyAudio;
  private readonly clock = new FrameClock();
  private readonly forget: () => void;
  private readonly touch: () => boolean;
  private readonly finger: Finger;
  private insets: PictureInsets = NO_INSETS;
  /** Where everybody was one tick ago. */
  private readonly before = new Map<string, Vec>();
  private puckBefore: Vec = { x: 0, y: 0 };
  /** Events already heard and shown. */
  private heard = 0;
  /** Time not yet played, less than a tick. */
  private rest = 0;
  /** Seconds since the match ended. */
  private over = 0;
  /** The score the page was told last. */
  private told = '';
  private last: number | null = null;
  private request = 0;
  private paused = false;
  private leaving = false;

  constructor(place: StagePlace, art: HockeyArt, options: HockeyGameOptions) {
    this.options = options;
    this.touch = seldom(options.touch);
    this.match = createMatch(options.config);
    const { humans } = this.match.cfg;
    this.humans = humans.map((team, i) => new Human(team, i === 0 ? 0 : 1));
    this.audio = new HockeyAudio(options.audio);
    this.show = new HockeyStage(art.props, art.teams, humans[0] ?? 'home');
    this.screen = new StageScreen(place, (picture, covered) => {
      this.insets = standInInsets(covered, picture.width);
      this.show.resize(picture, this.insets);
    });
    this.finger = new Finger(this.screen, () => this.insets);
    this.forget = onReducedMotion((reduced) => {
      this.show.stage.impact.reducedMotion = reduced;
    });
    options.input.attach(window, forTheGame);
    this.expose();
    this.request = requestAnimationFrame(this.frame);
  }

  /** End the match, whatever it is doing. */
  stop(): void {
    cancelAnimationFrame(this.request);
    this.options.input.detach();
    this.forget();
    this.screen.dispose();
  }

  /** The skater of the first player. */
  private get steered(): string | null {
    return this.humans[0]?.selected ?? null;
  }

  /** The result has been up long enough to be answered. */
  private get settled(): boolean {
    return this.over >= RESULT_GUARD;
  }

  private readonly frame = (now: number): void => {
    this.request = requestAnimationFrame(this.frame);
    this.clock.start();
    const passed = Math.min(LONGEST, Math.max(0, (now - (this.last ?? now)) / 1000));
    this.last = now;
    if (this.paused) this.whilePaused();
    const dt = this.paused ? 0 : this.show.stage.pass(passed);
    this.rest += dt;
    while (this.rest >= TICK && !this.paused && !this.leaving) {
      this.rest -= TICK;
      this.tick();
    }
    if (this.leaving) {
      this.stop();
      this.options.onChangeTeams?.();
      return;
    }
    this.draw(dt);
    this.clock.stop();
  };

  private draw(dt: number): void {
    const { match, show, screen, humans } = this;
    const share = this.rest / TICK;
    const between = (at: Vec, was: Vec = at): Vec => ({
      x: was.x + (at.x - was.x) * share,
      y: was.y + (at.y - was.y) * share,
    });
    const puck = between(match.puck, this.puckBefore);
    show.update(dt, match, (skater) => between(skater, this.before.get(skater.id)), puck);
    const steered = match.phase === 'MATCH_END' ? [] : humans.map(({ selected }) => selected);
    show.draw(steered, (picture) => drawStandInHud(picture, this.words, this.insets));
    screen.present();
    this.tellScore();
  }

  private tellScore(): void {
    const score = scoreSnapshot(this.match);
    const key = `${scoreKey(score)}/${score.phase}`;
    if (key !== this.told) this.options.onScore?.(score);
    this.told = key;
  }

  /** The words in the picture. */
  get words(): HudLines {
    const { match, humans, paused, settled } = this;
    const canChangeTeams = this.options.onChangeTeams !== undefined;
    return hudLines({ match, humans, paused, settled, canChangeTeams, touch: this.touch() });
  }

  /** Ask every player's controls once. A match without players still listens to the first. */
  private poll(): InputSnapshot[] {
    const players = this.humans.length > 0 ? this.humans.map(({ player }) => player) : [0 as const];
    return players.map((player) => this.options.input.poll(player));
  }

  /** Only what the prompts offer counts; every other press is forgotten. */
  private whilePaused(): void {
    const { pressed } = anyOf(this.poll());
    if (pressed('START')) this.paused = false;
    else if (pressed('B')) this.leave();
  }

  private leave(): void {
    this.leaving = this.options.onChangeTeams !== undefined;
  }

  private tick(): void {
    const { match, show } = this;
    for (const { id, x, y } of match.players) this.before.set(id, { x, y });
    this.puckBefore = { x: match.puck.x, y: match.puck.y };
    this.followFinger();
    const polled = this.poll();
    const { pressed } = anyOf(polled);
    if (match.phase === 'MATCH_END') {
      this.over += TICK;
      if (!this.settled) return;
      if (pressed('A') || pressed('START')) this.playAgain();
      else if (pressed('B')) this.leave();
      return;
    }
    if (pressed('START')) {
      this.paused = true;
      return;
    }
    // Between periods, and at the final horn, any player's A ends the wait.
    if (pressed('A')) skipBreak(match);
    const orders = humanFrame(match, this.humans, show.up, (i) => polled[i] ?? emptySnapshot());
    step(match, orders);
    for (; this.heard < match.events.length; this.heard++) {
      const event = match.events[this.heard]!;
      this.audio.play(event);
      show.event(event);
    }
    const mine = match.players.find((p) => p.id === this.steered);
    if (mine && match.phase === 'PLAY') this.audio.skate(Math.hypot(mine.vx, mine.vy));
  }

  /** The first player's skater goes where a finger rests on the ice. */
  private followFinger(): void {
    const { show, finger, options } = this;
    const { view, camera } = show.stage;
    const mine = finger.at && show.cast.find(({ id }) => id === this.steered);
    const goal = finger.at && view.unproject(finger.at.x, finger.at.y, camera);
    options.input.setTouchStick(0, goal && mine ? stickTo(goal, mine) : null);
  }

  /** The same match again, without leaving the ice. */
  private playAgain(): void {
    const { config, newSeed } = this.options;
    this.match = createMatch({ ...config, seed: newSeed() });
    this.heard = 0;
    this.over = 0;
    this.before.clear();
    this.puckBefore = { x: this.match.puck.x, y: this.match.puck.y };
    for (const human of this.humans) human.selected = null;
  }

  private expose(): void {
    const game = (): HockeyGame => this;
    exposeStage(this.show, this.screen, this.clock, {
      get match() {
        const { phase, period, clock, stats, puck } = game().match;
        return { phase, period, clock, goals: { ...stats.goals }, carrier: puck.carrier };
      },
      get puck() {
        return game().show.puckSpot;
      },
      /** The skater of each player. */
      get steered() {
        return game().humans.map(({ selected }) => selected);
      },
      get words() {
        return game().words;
      },
      /** Play on by so many ticks at once, for tests that wait for something late in a match. */
      advance(ticks: number) {
        for (let i = 0; i < ticks; i++) game().tick();
      },
    });
  }
}

/** Whether any of the players pressed a button. */
function anyOf(polled: readonly InputSnapshot[]): { pressed(button: ArcadeButton): boolean } {
  return { pressed: (button) => polled.some((snapshot) => snapshot.pressed[button]) };
}
