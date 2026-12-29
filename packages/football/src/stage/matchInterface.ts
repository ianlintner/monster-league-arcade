/**
 * The interface of a football match, from the kick-off to the final score. It follows the running
 * match, asks for the next play, tells what happened and hands the answers back. It decides nothing.
 *
 * Its clock is the rhythm of the match: a small play is over in a second, a big one gets a banner,
 * no whistle is more than two seconds away from the next play call, and any button skips the wait.
 */
import { emptySnapshot, type InputSnapshot } from '@monster-league/shared-core';
import type { GameScreen, Raised } from '@monster-league/shared-core/stage';
import {
  MatchHud,
  ResultScreen,
  anywhere,
  bannerTime,
  periodName,
  type Banner,
  type Hot,
  type ResultState,
  type Screen,
  type Ui,
} from '@monster-league/shared-core/ui16';
import {
  MatchStats,
  TrickBox,
  coachTip,
  defenseCards,
  extraPointCards,
  extraPointNews,
  offenseCards,
  playWord,
  resultOf,
  topNews,
} from '../broadcast/index';
import { activeTeamFor } from '../scenes/playerControl';
import { getOffensePlay, type GameSession, type NastyKind, type PlayResult } from '../sim/index';
import type { MatchInterfaceOptions } from './matchDesk';
import { PlayWords } from './playWords';
import { BUSY, LAST_CALL, LAST_PLAY, SMALL, TRY_HOLD, paced } from './rhythm';
import { Scoreboard } from './scoreboard';
import { SideNews } from './sideNews';

/** Lines from the middle of the huddles to the cards below them. */
const ABOVE_CARDS = 22;
/** Share of the picture above the huddles that belongs to the score, the night and the stands. */
const SKY = 0.24;
export class MatchInterface implements Screen {
  readonly hud: MatchHud;
  readonly game: GameScreen;
  readonly board: Scoreboard;
  private readonly o: MatchInterfaceOptions;
  private readonly side: SideNews;
  private readonly field: PlayWords;
  private session: GameSession | null = null;
  private tricks!: TrickBox;
  private stats!: MatchStats;
  private clock = 0;
  /** What the cards on show ask for. */
  private asked: 'attack' | 'defence' | 'extra' | null = null;
  /** A play was called and its tricks are not yet spent. */
  private owed = false;
  private tip = '';
  private told: PlayResult | null = null;
  /** The quarter whose last play had a banner. */
  private ended = 0;
  /** The countdown of the match when we last looked: it only rises when there is something new. */
  private timer = 0;
  private whistle = 0;
  private later: { at: number; news: Banner } | null = null;
  /** Dirty tricks that have been told. */
  private logged = 0;
  /** A screen of its own over the whole picture: half time or the final score. */
  private full: Screen | null = null;

  constructor(o: MatchInterfaceOptions) {
    this.o = o;
    this.game = o.game;
    this.board = new Scoreboard(o.desk, o.teams);
    this.side = new SideNews(o.desk, o.teams);
    this.field = new PlayWords(o.desk, o.game);
    this.hud = new MatchHud({
      bar: () => this.board.bar,
      pauseItems: o.pauseItems,
      hints: () => this.field.moves,
    });
  }

  /** The buttons are for the interface now and not for the players. */
  get takes(): boolean {
    const { mode } = this.o.desk;
    return this.covers || this.hud.paused || mode === 'PICK' || mode === 'BANNER';
  }

  get quiet(): boolean {
    return !this.takes;
  }

  /** Nothing of the field can be seen. */
  get covers(): boolean {
    return this.full !== null;
  }

  get paused(): boolean {
    return this.hud.paused;
  }

  /** Cards, a banner or a menu are up and lie over everything, the ball too. */
  get above(): boolean {
    return this.covers || this.hud.paused || this.hud.busy || this.hud.top !== null;
  }

  get urgent(): boolean {
    return this.hud.urgent;
  }

  get over(): boolean {
    return this.hud.over;
  }

  /**
   * Where the action rests while cards cover the lower part of the picture: the two huddles stand
   * right above them. `height` is that of the picture. On a small phone the cards need all of it,
   * and the camera stays where the play will need it.
   */
  raised(height: number): Raised | null {
    const { top } = this.hud;
    if (top === null || top - ABOVE_CARDS < height * SKY) return null;
    return { line: top - ABOVE_CARDS, covered: height - top };
  }

  /** Rows at the lower edge that the words beside the keys may take. */
  get wordRows(): number {
    return this.field.rows;
  }

  /** Cards are up and a press on one of them counts. */
  get choosing(): boolean {
    return this.hud.choosing;
  }

  /** The match has moved on by `dt` seconds: keep up with it. */
  follow(dt: number): void {
    const { desk } = this.o;
    if (desk.session !== this.session) this.begin(desk.session);
    this.clock += dt;
    this.side.follow(dt);
    if (desk.mode !== 'BANNER') this.timer = 0;
    if (desk.gameOver) this.finish();
    else if (desk.patChoice) this.askForExtra();
    else if (desk.mode === 'PICK') this.ask();
    else if (desk.mode === 'BANNER') this.tell();
    else this.lineUp();
    this.board.follow(dt);
    if (this.later && this.clock >= this.later.at) {
      this.hud.announce(this.later.news);
      this.later = null;
    }
    const steered = desk.mode === 'PRE_SNAP' || desk.mode === 'LIVE';
    this.o.game.steerable(steered && !this.takes && !this.hud.busy);
  }

  // ------------------------------------------------------------- the match, step by step

  private begin(session: GameSession): void {
    const { teams, place } = this.o;
    this.session = session;
    this.tricks = new TrickBox(session, 'home');
    this.stats = new MatchStats();
    this.asked = this.told = this.later = null;
    this.logged = this.ended = 0;
    this.board.begin();
    this.side.begin();
    this.hud.clear();
    this.hud.announce({ kind: 'kickoff', team: teams.home, line: place, hold: 0.9 });
  }

  private ask(): void {
    const { desk, game } = this.o;
    const { session } = desk;
    if (this.asked) {
      if (this.asked !== 'defence') return;
      // they line up after we have, but nobody has to wait for us for ever
      if (session.playClock < LAST_CALL) this.defend(this.tip);
      else desk.cpuHuddleClock = Infinity;
      return;
    }
    const team = activeTeamFor(desk.controllers, session.possession);
    const attack = team === session.possession;
    if (desk.controllers[team] === 'P2') game.host.handTo(1);
    else game.host.handTo(0);
    if (team !== 'home' || desk.controllers.away !== 'CPU')
      this.tricks = new TrickBox(session, team);
    this.asked = attack ? 'attack' : 'defence';
    this.tip = coachTip(session, team);
    this.tricks.renew();
    this.hud.callPlay({
      plays: attack ? offenseCards(session.down, this.tip) : defenseCards(),
      coach: this.tip,
      tricks: () => this.tricks.choices(),
      tricksLeft: () => this.tricks.left(),
      playClock: () => session.playClock,
      onPlay: (id) => (attack ? this.attack(id) : this.defend(id)),
      onTrick: (id) => this.tricks.press(id as NastyKind),
    });
    if (!attack) desk.cpuHuddleClock = Infinity;
  }

  private attack(id: string): void {
    this.asked = null;
    this.owed = true;
    this.o.desk.callPlay(id);
  }

  private defend(id: string): void {
    // the coach has decided, so the cards that are still up have no say any more
    if (this.hud.calling) this.hud.clear();
    this.asked = null;
    this.owed = true;
    this.o.desk.callDefense(id);
  }

  private askForExtra(): void {
    const { desk } = this.o;
    if (this.asked) return;
    this.asked = 'extra';
    this.hud.callPlay({
      plays: extraPointCards(),
      coach: 'KICK',
      tricks: () => [],
      tricksLeft: () => 0,
      playClock: () => desk.patChoice?.remaining ?? 0,
      onPlay: (id) => desk.extraPoint(id as 'KICK' | 'CONVERSION'),
      onTrick: () => true,
    });
  }

  /** From the call to the whistle. */
  private lineUp(): void {
    const { desk } = this.o;
    // the play clock ran out and the match has called a play itself
    if (this.asked) this.hud.clear();
    this.asked = null;
    if (!this.owed || desk.mode !== 'PRE_SNAP') return;
    this.owed = false;
    this.tricks.spend(getOffensePlay(desk.session.selectedOffensePlayId!).kind);
  }

  /** The ball is dead, or a quarter is over. */
  private tell(): void {
    const { desk } = this.o;
    if (desk.bannerTimer > this.timer) {
      this.whistle = this.clock;
      if (this.asked) this.hud.clear();
      this.asked = null;
      if (desk.bannerKind === 'HALFTIME') this.rest();
      else desk.bannerTimer = this.report();
    }
    this.timer = desk.bannerTimer;
  }

  /** Tell what happened. Returns after how many seconds the match goes on. */
  private report(): number {
    const { desk, teams, onWhistle, onExtraPoint } = this.o;
    const { session } = desk;
    const result = session.lastResult;
    if (desk.bannerKind === 'QUARTER_END') {
      const words = `END OF ${periodName(session.quarter)}`;
      if (this.ended !== session.quarter) {
        return this.announce({ kind: 'firstDown', team: teams[session.possession], words });
      }
      // one whistle, one banner: that of the last play is over, and a line tells the rest
      this.side.tell(words);
      return 0;
    }
    if (result && result !== this.told) {
      this.told = result;
      this.stats.count(result);
      this.field.passed();
      const news = topNews(result, session, teams, session.nastyLog.slice(this.logged));
      this.logged = session.nastyLog.length;
      const told = news?.kind === 'firstDown';
      const wait = onWhistle(result, told ? '' : playWord(result), told);
      this.board.hold(wait);
      const last = session.clock <= 0;
      if (last && news) this.ended = session.quarter;
      return news ? this.announce(news, wait) : wait + (last ? LAST_PLAY : SMALL);
    }
    const [two, good] = [/^2-PT/.test(desk.bannerText), /GOOD/.test(desk.bannerText)];
    const by = result?.scoringTeam ?? session.possession;
    const news = extraPointNews(good, by, session.score, teams);
    if (two) news.words = good ? 'TWO POINTS!' : 'STOPPED!';
    else if (good) news.words = "IT'S GOOD!";
    const wait = onExtraPoint(two ? 'CONVERSION' : 'KICK', good);
    this.board.hold(wait);
    return this.announce({ ...news, hold: TRY_HOLD }, wait);
  }

  private announce(news: Banner, wait = 0): number {
    const banner = paced(news);
    this.later = { at: this.clock + wait, news: banner };
    return wait + bannerTime(banner.kind, banner.hold);
  }

  private rest(): void {
    const { desk } = this.o;
    const state = resultOf(desk.session, this.o.teams, this.stats, 'HALF TIME', 'IN FRONT');
    desk.bannerTimer = Infinity;
    this.fill({ ...state, prompts: [{ button: 'A', label: 'SECOND HALF' }] }, () => {
      desk.bannerTimer = 0;
    });
  }

  private finish(): void {
    if (this.full) return;
    const { desk, teams, onEnd, onNewTeams } = this.o;
    const state = resultOf(desk.session, teams, this.stats, 'FINAL SCORE', 'WINNER');
    if (onEnd) this.fill({ ...state, prompts: [{ button: 'A', label: onEnd.label }] }, onEnd.run);
    else this.fill(state, () => desk.restartMatch(), onNewTeams);
  }

  /** Half time and the end have the whole picture for themselves. */
  private fill(state: ResultState, onDone: () => void, onOther?: () => void): void {
    const back = (): void => {
      this.full = null;
      this.o.game.host.show(this);
      onDone();
    };
    this.full = new ResultScreen({ state, onDone: back, onOther });
    this.o.game.host.show(this.full);
  }

  // ------------------------------------------------------------- the picture and the buttons

  draw(ui: Ui, t: number, dt: number): readonly Hot[] {
    this.field.draw(ui, dt, !this.takes, this.o.labels());
    const hots = this.hud.draw(ui, t, dt);
    if (this.hud.paused) return hots;
    if (!this.hud.busy) {
      // the chosen card falls for a moment yet, and nothing is written across it
      if (!this.hud.shown.length) this.field.drawWords(ui);
      this.side.draw(ui);
    }
    return this.waits ? anywhere(ui, hots) : hots;
  }

  input(snap: InputSnapshot): void {
    this.field.busy = snap.x !== 0 || snap.y !== 0 || Object.values(snap.buttons).some(Boolean);
    const { A, B, C, START } = snap.pressed;
    if (this.waits && !this.hud.paused && (A || B || C)) {
      this.skip();
      return;
    }
    // while the players run only the pause is ours
    if (this.takes || START) this.hud.input(snap);
    else this.hud.input({ ...emptySnapshot(), polled: snap.polled });
  }

  /** Between a whistle and the next cards. */
  private get waits(): boolean {
    return this.o.desk.mode === 'BANNER' && !this.asked && !this.covers;
  }

  /** Straight on to the next play call. */
  private skip(): void {
    const { desk } = this.o;
    if (this.clock - this.whistle < BUSY) return;
    this.later = null;
    this.hud.hurry();
    desk.bannerTimer = Math.min(desk.bannerTimer, 0);
    this.timer = desk.bannerTimer;
  }

  tap(id: string): void {
    this.hud.tap(id);
  }

  words(ui: Ui): string {
    return this.hud.words(ui);
  }

  news(): string {
    return this.hud.news() || this.side.line;
  }

  actions(ui: Ui): string {
    return this.hud.actions(ui);
  }

  facts(): string {
    return this.hud.facts();
  }
}
