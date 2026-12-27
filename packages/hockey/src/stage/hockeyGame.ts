/**
 * Runs a hockey match on the stage: the engine at its fixed sixty ticks a second, the picture as
 * often as the screen wants, with bodies drawn between two ticks so motion is even on any screen.
 */
import type { InputManager, InputSnapshot, PlayerIndex } from '@monster-league/shared-core';
import {
  FrameClock,
  NO_COVER,
  StageScreen,
  drawStandInHud,
  exposeStage,
  onReducedMotion,
  seldom,
  standInInsets,
  type PictureInsets,
  type StagePlace,
} from '@monster-league/shared-core/stage';
import { HockeyAudio, type HockeyAudioSink } from '../scene/hockeyAudio';
import { createMatch, step } from '../sim/sim';
import { TICK, type MatchConfig, type MatchState, type Vec } from '../sim/types';
import { HockeyStage } from './hockeyStage';
import { hudLines } from './hudLines';
import { Human, humanFrame } from './humans';
import type { HockeyArt } from './loadArt';

export interface HockeyGameOptions {
  readonly config: Partial<MatchConfig>;
  readonly input: InputManager;
  readonly audio: HockeyAudioSink | null;
  /** Whether prompts name on-screen buttons instead of keys. */
  readonly touch: () => boolean;
}

/** The longest step after a hiccup, in seconds. */
const LONGEST = 0.1;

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
  private insets: PictureInsets = standInInsets(NO_COVER);
  /** Where everybody was one tick ago. */
  private readonly before = new Map<string, Vec>();
  private puckBefore: Vec = { x: 0, y: 0 };
  /** Events already heard and shown. */
  private heard = 0;
  /** Time not yet played, less than a tick. */
  private rest = 0;
  private last: number | null = null;
  private request = 0;
  private paused = false;

  constructor(place: StagePlace, art: HockeyArt, options: HockeyGameOptions) {
    this.options = options;
    this.touch = seldom(options.touch);
    this.match = createMatch(options.config);
    const { humans } = this.match.cfg;
    this.humans = humans.map((team, i) => new Human(team, i === 0 ? 0 : 1));
    this.audio = new HockeyAudio(options.audio);
    this.show = new HockeyStage(art.props, art.teams, humans[0] ?? 'home');
    this.screen = new StageScreen(place, (picture, covered) => {
      this.insets = standInInsets(covered);
      this.show.resize(picture, this.insets);
    });
    this.forget = onReducedMotion((reduced) => {
      this.show.stage.impact.reducedMotion = reduced;
    });
    options.input.attach(window);
    this.expose();
    this.request = requestAnimationFrame(this.frame);
  }

  stop(): void {
    cancelAnimationFrame(this.request);
    this.options.input.detach();
    this.forget();
    this.screen.dispose();
  }

  private get steered(): string | null {
    return this.humans[0]?.selected ?? null;
  }

  private readonly frame = (now: number): void => {
    this.request = requestAnimationFrame(this.frame);
    this.clock.start();
    const { show } = this;
    const passed = Math.min(LONGEST, Math.max(0, (now - (this.last ?? now)) / 1000));
    this.last = now;
    if (this.paused && this.options.input.poll(0).pressed.START) this.paused = false;
    const dt = this.paused ? 0 : show.stage.pass(passed);
    this.rest += dt;
    while (this.rest >= TICK && !this.paused) {
      this.rest -= TICK;
      this.tick();
    }
    this.draw(dt);
    this.clock.stop();
  };

  private draw(dt: number): void {
    const { match, show, screen } = this;
    const share = this.rest / TICK;
    const between = (at: Vec, was: Vec = at): Vec => ({
      x: was.x + (at.x - was.x) * share,
      y: was.y + (at.y - was.y) * share,
    });
    const puck = between(match.puck, this.puckBefore);
    show.update(dt, match, (skater) => between(skater, this.before.get(skater.id)), puck);
    show.draw(match.phase === 'MATCH_END' ? null : this.steered);
    const lines = hudLines(match, show.up, this.paused, this.touch());
    drawStandInHud(screen.picture, lines, this.insets);
    screen.present();
  }

  private tick(): void {
    const { match, show } = this;
    for (const { id, x, y } of match.players) this.before.set(id, { x, y });
    this.puckBefore = { x: match.puck.x, y: match.puck.y };
    // Every tick asks each controller once, also when nobody is steered.
    const polled = new Map<PlayerIndex, InputSnapshot>();
    const poll = (player: PlayerIndex): InputSnapshot => {
      const snapshot = polled.get(player) ?? this.options.input.poll(player);
      polled.set(player, snapshot);
      return snapshot;
    };
    const { pressed } = poll(0);
    if (pressed.START) this.paused = true;
    if (match.phase === 'MATCH_END') {
      if (pressed.A || pressed.C) this.playAgain();
      return;
    }
    step(match, humanFrame(match, this.humans, show.up, poll));
    for (; this.heard < match.events.length; this.heard++) {
      const event = match.events[this.heard]!;
      this.audio.play(event);
      show.event(event);
    }
    const mine = match.players.find((p) => p.id === this.steered);
    if (mine && match.phase === 'PLAY') this.audio.skate(Math.hypot(mine.vx, mine.vy));
  }

  /** The same teams again with new dice, without leaving the ice. */
  private playAgain(): void {
    const seed = (this.match.rngState ^ 0x5bd1e995) >>> 0;
    this.match = createMatch({ ...this.options.config, seed });
    this.heard = 0;
    this.before.clear();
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
      get steered() {
        return game().steered;
      },
    });
  }
}
