/**
 * The interface of a hockey match, from the first face-off to the final score. It follows the
 * running match, tells what happened and hands the answers back. It decides nothing.
 */
import { emptySnapshot, type FactionId, type InputSnapshot } from '@monster-league/shared-core';
import type { GameScreen } from '@monster-league/shared-core/stage';
import {
  Lessons,
  MatchHud,
  ResultScreen,
  anywhere,
  bannerTime,
  clockText,
  drawHints,
  drawNotice,
  periodName,
  promptWords,
  teamLook,
  type Banner,
  type BarState,
  type Hot,
  type PauseItem,
  type Prompt,
  type Screen,
  type Ui,
} from '@monster-league/shared-core/ui16';
import { canSkipBreak, isOpeningRush, skipBreak } from '../sim/pace';
import { PENALTY_BOX_SECONDS, type EventKind, type MatchState, type TeamId } from '../sim/types';
import type { Human } from './humans';
import { resultOf, verdict } from './result';

/** The running match, with what the interface may ask of it. */
export interface HockeyDesk {
  readonly match: MatchState;
  readonly humans: readonly Human[];
  /** The same match again, from the first face-off. */
  again(): void;
}

export interface HockeyInterfaceOptions {
  readonly desk: HockeyDesk;
  readonly game: GameScreen;
  /** Leave the match for the choice of teams. Without it nobody is offered to. */
  readonly onNewTeams?: () => void;
  readonly sound?: { readonly on: () => boolean; readonly turn: () => void };
}

type Phase = MatchState['phase'];

/** Seconds a banner stands still, where the rules leave it the time. */
const HOLD = 1.6;
/** The way of a banner into the picture and out of it. */
const ON_THE_WAY = bannerTime('goal', 0);
/** Seconds in which a button is still meant for the play that is over. */
const BUSY = 0.6;
/** Seconds a new score shines. */
const SHINE = 1.6;

export class HockeyInterface implements Screen {
  readonly hud: MatchHud;
  private readonly o: HockeyInterfaceOptions;
  private readonly lessons = new Lessons();
  private match: MatchState | null = null;
  private phase: Phase | null = null;
  private clock = 0;
  /** When this phase began, on our clock. */
  private since = 0;
  private readonly score = { home: 0, away: 0 };
  private readonly shone = { home: -SHINE, away: -SHINE };
  /** The final numbers have the whole picture for themselves. */
  private full: Screen | null = null;
  private pushed = false;

  constructor(o: HockeyInterfaceOptions) {
    this.o = o;
    this.hud = new MatchHud({
      bar: () => this.bar,
      periodWord: 'period',
      pauseItems: this.pauseItems,
      hints: () => [
        { dirs: ['up', 'left', 'down', 'right'], label: 'SKATE' },
        { button: 'A', label: 'SHOOT' },
        { button: 'B', label: 'PASS, SWITCH' },
        { button: 'C', label: 'TURBO, CHECK' },
      ],
    });
  }

  get paused(): boolean {
    return this.hud.paused;
  }

  /** Nothing of the ice can be seen. */
  get covers(): boolean {
    return this.full !== null;
  }

  /** A banner or a menu is up and lies over everything, the puck too. */
  get above(): boolean {
    return this.takes || this.hud.busy;
  }

  /** The buttons are for the interface now and not for the skaters. */
  get takes(): boolean {
    return this.covers || this.paused;
  }

  get quiet(): boolean {
    return !this.takes;
  }

  get urgent(): boolean {
    return this.hud.urgent;
  }

  get over(): boolean {
    return this.hud.over;
  }

  /** The match has moved on by `dt` seconds: keep up with it. */
  follow(dt: number): void {
    const { match } = this.o.desk;
    this.clock += dt;
    const fresh = match !== this.match;
    this.match = match;
    if (fresh) Object.assign(this.score, match.stats.goals);
    for (const team of ['home', 'away'] as const) {
      const goals = match.stats.goals[team];
      if (goals > this.score[team]) this.shone[team] = this.clock;
      this.score[team] = goals;
    }
    if (fresh || match.phase !== this.phase) {
      this.phase = match.phase;
      this.since = this.clock;
      this.hud.hurry();
      this.tell(match, fresh);
    }
    const skating = match.phase === 'PLAY' || match.phase === 'FACEOFF';
    this.o.game.steerable(skating && !this.takes);
  }

  /** A new phase has begun: say so. */
  private tell(match: MatchState, first: boolean): void {
    const { stats, period, winner, cfg } = match;
    const { home, away } = stats.goals;
    const front = home === away ? 'home' : home > away ? 'home' : 'away';
    switch (match.phase) {
      case 'FACEOFF':
        // later ones are only counted down
        if (first) this.announce({ kind: 'kickoff', team: 'home', words: 'FACE-OFF!' });
        else this.lessons.passed('puck');
        break;
      case 'GOAL': {
        const team = lastBy(match, 'goal') ?? 'home';
        const other = team === 'home' ? 'away' : 'home';
        const line = `${teamLook(this.teamOf(team)).name} ${stats.goals[team]} - ${stats.goals[other]}`;
        this.announce({ kind: 'goal', team, line });
        break;
      }
      case 'PENALTY': {
        const line = `${PENALTY_BOX_SECONDS} SECONDS ON THE BENCH`;
        this.announce({ kind: 'penalty', team: lastBy(match, 'penalty') ?? 'home', line });
        break;
      }
      case 'PERIOD_END': {
        const last = period >= cfg.periods;
        const words = last ? 'FINAL HORN!' : `END OF ${periodName(period)}`;
        this.announce({ kind: 'kickoff', team: front, words });
        break;
      }
      case 'MATCH_END': {
        const words = winner ? `${teamLook(this.teamOf(winner)).nick} WIN!` : 'A TIE!';
        const news = { kind: 'goal', team: winner ?? 'home', words, line: verdict(match) } as const;
        this.announce(news, () => this.finish(match));
        break;
      }
      default:
    }
  }

  private announce(news: Omit<Banner, 'team'> & { team: TeamId }, done?: () => void): void {
    const { phaseDelay, phase } = this.o.desk.match;
    // in a match that is late the stoppages get short, and the news with them
    const time = phase === 'MATCH_END' ? HOLD : phaseDelay - ON_THE_WAY;
    const hold = Math.max(0, Math.min(HOLD, time));
    this.hud.announce({ ...news, team: this.teamOf(news.team), hold }, done);
  }

  private finish(match: MatchState): void {
    const { desk, game, onNewTeams } = this.o;
    if (desk.match !== match) return;
    const onDone = (): void => {
      this.full = null;
      game.host.show(this);
      desk.again();
    };
    this.full = new ResultScreen({ state: resultOf(match), onDone, onOther: onNewTeams });
    game.host.show(this.full);
  }

  private teamOf(team: TeamId): FactionId {
    const { homeFaction, awayFaction } = this.o.desk.match.cfg;
    return team === 'home' ? homeFaction : awayFaction;
  }

  private get bar(): BarState {
    const { match } = this.o.desk;
    const side = (team: TeamId): BarState['home'] => ({
      team: this.teamOf(team),
      score: match.stats.goals[team],
      flash: Math.max(0, 1 - (this.clock - this.shone[team]) / SHINE),
    });
    return {
      home: side('home'),
      away: side('away'),
      period: periodName(match.period),
      clock: clockText(match.clock),
      tab: tabOf(match),
    };
  }

  private get pauseItems(): readonly PauseItem[] {
    const { desk, onNewTeams, sound } = this.o;
    const voice = sound && {
      get label() {
        return sound.on() ? 'SOUND: ON' : 'SOUND: OFF';
      },
      run: sound.turn,
    };
    return [
      { label: 'RESTART', run: () => desk.again() },
      ...(onNewTeams ? [{ label: 'NEW TEAMS', run: onNewTeams }] : []),
      ...(voice ? [voice] : []),
    ];
  }

  // ------------------------------------------------------------- the picture and the buttons

  draw(ui: Ui, t: number, dt: number): readonly Hot[] {
    const { desk, game } = this.o;
    const { pad } = game;
    const { prompts } = this;
    if (pad.on) {
      const mine = prompts.filter(({ hands }) => hands === undefined);
      pad.labels = Object.fromEntries(mine.map(({ button, label }) => [button, label]));
      pad.draw(ui.s);
    }
    const targets = this.hud.draw(ui, t, dt);
    if (this.hud.paused) return targets;
    const hots = this.waits ? anywhere(ui, targets) : targets;
    if (this.hud.busy) return hots;
    // on the ice the prompts are for those who need them, in a break for everybody
    const taught = this.lessons.shows('puck', dt, this.pushed) || desk.match.phase !== 'PLAY';
    const shown = pad.on ? prompts.filter(({ hands }) => hands !== undefined) : prompts;
    if (taught) drawHints(ui, shown, game.cover.bottom);
    const notice = countdown(desk.match);
    if (notice) drawNotice(ui, notice, this.clock - this.since);
    return hots;
  }

  /** A break that can be skipped, or the last banner. */
  private get waits(): boolean {
    const { match } = this.o.desk;
    return match.phase === 'MATCH_END' || canSkipBreak(match);
  }

  input(snap: InputSnapshot): void {
    this.pushed = snap.x !== 0 || snap.y !== 0 || Object.values(snap.buttons).some(Boolean);
    const { match } = this.o.desk;
    const { A, B, C, START } = snap.pressed;
    if (!this.paused && match.phase === 'MATCH_END') {
      if ((A || B || C || START) && this.clock - this.since >= BUSY) this.hud.hurry();
      return;
    }
    if (!this.paused && A && canSkipBreak(match)) {
      skipBreak(match);
      return;
    }
    // while the skaters move only the pause is ours
    if (this.paused || START) this.hud.input(snap);
    else this.hud.input({ ...emptySnapshot(), polled: snap.polled });
  }

  tap(id: string): void {
    this.hud.tap(id);
  }

  words(ui: Ui): string {
    return this.hud.words(ui) || countdown(this.o.desk.match, false);
  }

  /** The menu names its own buttons; on the ice and in a break they are named here. */
  actions(ui: Ui): string {
    return this.hud.actions(ui) || promptWords(this.prompts, ui.hands);
  }

  facts(): string {
    return this.hud.facts();
  }

  /** What the buttons do on the ice or in a break. Every one of them really does it now. */
  get prompts(): readonly Prompt[] {
    const { desk, game } = this.o;
    const { match, humans } = desk;
    if (this.takes) return [];
    if (match.phase === 'PERIOD_END') {
      return canSkipBreak(match) ? [{ button: 'A', label: 'GO ON' }] : [];
    }
    if (match.phase !== 'PLAY') return [];
    return humans.flatMap((human): Prompt[] => {
      const list = inPlay(match, human);
      if (human.player === 0) return [...list];
      // the pad on a touch screen is the first player's; the other one has keys
      const own = game.host.devices.handsOf(human.player);
      const hands = own.device === 'touch' ? { ...own, device: 'keys' as const } : own;
      return list.map((prompt) => ({ ...prompt, hands }));
    });
  }
}

/** The team of the last event of a kind. */
const lastBy = ({ events }: MatchState, kind: EventKind): TeamId | undefined =>
  [...events].reverse().find((event) => event.kind === kind)?.team;

function tabOf(match: MatchState): string {
  const { phase, players } = match;
  if (phase === 'MATCH_END') return 'FINAL';
  // after a skipped break the puck is live before the clock is
  if ((phase === 'PLAY' || phase === 'FACEOFF') && isOpeningRush(match)) return 'OPENING RUSH';
  const missing = (team: TeamId): number =>
    players.filter((p) => p.team === team && p.penaltyBox > 0).length;
  return missing('home') === missing('away') ? '' : 'POWER PLAY';
}

/** What the match waits for, with the seconds that are left or without them. */
function countdown(match: MatchState, counting = true): string {
  const { phase, phaseDelay, period, cfg } = match;
  const left = counting ? ` IN ${Math.max(1, Math.ceil(phaseDelay))}` : '';
  if (phase === 'FACEOFF') {
    return isOpeningRush(match) ? `OPENING RUSH${left} - THE CLOCK WAITS` : `FACE-OFF${left}`;
  }
  if (phase === 'PERIOD_END' && period < cfg.periods)
    return `${periodName(period + 1)} PERIOD${left}`;
  return '';
}

function inPlay(match: MatchState, human: Human): readonly Prompt[] {
  const free = human.free(match);
  if (free.length === 0) return [];
  const alone = free.length === 1;
  if (free.some(({ id }) => id === match.puck.carrier)) {
    return [
      { button: 'A', label: 'SHOOT' },
      ...(alone ? [] : [{ button: 'B', label: 'PASS' } as const]),
      { button: 'C', label: 'TURBO' },
    ];
  }
  return [
    ...(alone ? [] : [{ button: 'B', label: 'SWITCH' } as const]),
    { button: 'C', label: 'CHECK' },
  ];
}
