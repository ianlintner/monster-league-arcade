/**
 * Runs a hockey match on the stage: the engine at its fixed sixty ticks a second, the picture as
 * often as the screen wants, with bodies drawn between two ticks so motion is even on any screen.
 */
import {
  emptySnapshot,
  isInteractiveOrEditableTarget,
  type InputManager,
  type InputSnapshot,
} from '@monster-league/shared-core';
import {
  FrameClock,
  GameScreen,
  exposeStage,
  onReducedMotion,
  type StagePlace,
} from '@monster-league/shared-core/stage';
import { HockeyAudio, type HockeyAudioSink } from '../scene/hockeyAudio';
import { scoreKey, scoreSnapshot, type ScoreSnapshot } from '../scene/scoreboard';
import { createMatch, step } from '../sim/sim';
import { TICK, type MatchConfig, type MatchState, type Vec } from '../sim/types';
import { Finger, stickTo } from './finger';
import { HockeyStage } from './hockeyStage';
import { HockeyInterface, type HockeyDesk } from './hockeyInterface';
import { Human, humanFrame } from './humans';
import type { HockeyArt } from './loadArt';

export interface HockeyGameOptions {
  readonly config: Partial<MatchConfig>;
  readonly input: InputManager;
  readonly audio: HockeyAudioSink | null;
  /** The dice of a rematch. The page decides on them, as it did for the first match. */
  readonly newSeed: () => number;
  /** Called whenever the score, the clock or the phase changes. */
  readonly onScore?: (score: ScoreSnapshot) => void;
  /** Leave the match for the setup screen. Without it nobody is offered to. */
  readonly onChangeTeams?: () => void;
  /** Whether there is sound, and how to turn it off and on. */
  readonly sound?: { readonly on: () => boolean; readonly turn: () => void };
}

/** The longest step after a hiccup, in seconds. */
const LONGEST = 0.1;

/** Keys on a control of the page are its own, and so are the browser's shortcuts. */
const forTheGame = (event: KeyboardEvent): boolean =>
  !event.ctrlKey && !event.metaKey && !event.altKey && !isInteractiveOrEditableTarget(event.target);

export class HockeyGame implements HockeyDesk {
  match: MatchState;
  readonly show: HockeyStage;
  readonly game: GameScreen;
  readonly ui: HockeyInterface;
  readonly humans: readonly Human[];
  private readonly options: HockeyGameOptions;
  private readonly audio: HockeyAudio;
  private readonly clock = new FrameClock();
  private readonly forget: () => void;
  private readonly finger: Finger;
  /** The mouse leads the skater. */
  private led = false;
  /** Where everybody was one tick ago. */
  private readonly before = new Map<string, Vec>();
  private puckBefore: Vec = { x: 0, y: 0 };
  /** Events already heard and shown. */
  private heard = 0;
  /** Time not yet played, less than a tick. */
  private rest = 0;
  /** The score the page was told last. */
  private told = '';
  private last: number | null = null;
  private request = 0;
  private leaving = false;

  constructor(place: StagePlace, art: HockeyArt, options: HockeyGameOptions) {
    this.options = options;
    this.match = createMatch(options.config);
    const { humans } = this.match.cfg;
    this.humans = humans.map((team, i) => new Human(team, i === 0 ? 0 : 1));
    this.audio = new HockeyAudio(options.audio);
    this.show = new HockeyStage(art.props, art.teams, humans[0] ?? 'home');
    this.game = new GameScreen({ place, input: options.input, art: art.interface });
    this.ui = new HockeyInterface({
      desk: this,
      game: this.game,
      sound: options.sound,
      ...(options.onChangeTeams ? { onNewTeams: () => void (this.leaving = true) } : {}),
    });
    this.game.hand(this.ui, (picture, insets) => this.show.resize(picture, insets));
    this.finger = new Finger(this.game.screen);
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
    this.game.dispose();
  }

  /** The skater of the first player. */
  private get steered(): string | null {
    return this.humans[0]?.selected ?? null;
  }

  private readonly frame = (now: number): void => {
    this.request = requestAnimationFrame(this.frame);
    this.clock.start();
    const passed = Math.min(LONGEST, Math.max(0, (now - (this.last ?? now)) / 1000));
    this.last = now;
    if (this.ui.paused) this.listen();
    const dt = this.ui.paused ? 0 : this.show.stage.pass(passed);
    this.rest += dt;
    while (this.rest >= TICK && !this.ui.paused && !this.leaving) {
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
    const { match, show, game, ui, humans } = this;
    const share = this.rest / TICK;
    const between = (at: Vec, was: Vec = at): Vec => ({
      x: was.x + (at.x - was.x) * share,
      y: was.y + (at.y - was.y) * share,
    });
    const puck = between(match.puck, this.puckBefore);
    show.update(dt, match, (skater) => between(skater, this.before.get(skater.id)), puck);
    ui.follow(dt);
    const steered = match.phase === 'MATCH_END' ? [] : humans.map(({ selected }) => selected);
    game.paint((words) => {
      if (!ui.covers) show.draw(steered, words);
    }, ui.above);
    this.tellScore();
  }

  private tellScore(): void {
    const score = scoreSnapshot(this.match);
    const key = `${scoreKey(score)}/${score.phase}`;
    if (key !== this.told) this.options.onScore?.(score);
    this.told = key;
  }

  /** Ask every player's controls once. A match without players still listens to the first. */
  private poll(): InputSnapshot[] {
    const players = this.humans.length > 0 ? this.humans.map(({ player }) => player) : [0 as const];
    return players.map((player) => this.options.input.poll(player));
  }

  /** Ask the controls and let the interface have the first look. Every player works its menus. */
  private listen(): InputSnapshot[] {
    const polled = this.poll();
    this.game.host.feed(together(polled));
    return polled;
  }

  private tick(): void {
    const { match, show } = this;
    for (const { id, x, y } of match.players) this.before.set(id, { x, y });
    this.puckBefore = { x: match.puck.x, y: match.puck.y };
    this.followMouse();
    const polled = this.listen();
    // a press may have stopped the match or started another one
    if (this.ui.takes || this.leaving || match !== this.match || match.phase === 'MATCH_END')
      return;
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

  /** The first player's skater goes where the mouse is held on the ice. */
  private followMouse(): void {
    const { show, finger, options } = this;
    // the stick is the thumb's as long as no mouse has taken it
    if (!finger.at && !this.led) return;
    this.led = finger.at !== null;
    const { view, camera } = show.stage;
    const mine = finger.at && show.cast.find(({ id }) => id === this.steered);
    const goal = finger.at && view.unproject(finger.at.x, finger.at.y, camera);
    options.input.setTouchStick(0, goal && mine ? stickTo(goal, mine) : null);
  }

  /** The same match again, without leaving the ice. */
  again(): void {
    const { config, newSeed } = this.options;
    this.match = createMatch({ ...config, seed: newSeed() });
    this.heard = 0;
    this.before.clear();
    this.puckBefore = { x: this.match.puck.x, y: this.match.puck.y };
    for (const human of this.humans) human.selected = null;
  }

  private expose(): void {
    const game = (): HockeyGame => this;
    exposeStage(this.show, this.game.screen, this.clock, {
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
      /** What the interface is doing, for tests that play the match like a person. */
      get ui() {
        const { ui, game: screen } = game();
        return {
          takes: ui.takes,
          paused: ui.paused,
          covers: ui.covers,
          hots: screen.host.hots,
          pad: screen.pad.on ? screen.pad.plan : null,
        };
      },
      /** Play on by so many ticks at once, for tests that wait for something late in a match. */
      advance(ticks: number) {
        for (let i = 0; i < ticks; i++) game().tick();
      },
    });
  }
}

/** What all players do as if it were one, for the menus: whoever presses a button, it counts. */
function together(all: readonly InputSnapshot[]): InputSnapshot {
  const one = all[0] ?? emptySnapshot();
  if (all.length < 2) return one;
  const pressed = { ...one.pressed };
  const buttons = { ...one.buttons };
  const came = { ...one.came };
  for (const other of all.slice(1)) {
    for (const button of ['A', 'B', 'C', 'START'] as const) {
      buttons[button] ||= other.buttons[button];
      if (pressed[button] || !other.pressed[button]) continue;
      pressed[button] = true;
      came[button] = other.came?.[button];
    }
  }
  const { x, y } = all.find((snap) => snap.x !== 0 || snap.y !== 0) ?? one;
  return { ...one, x, y, buttons, pressed, came };
}
