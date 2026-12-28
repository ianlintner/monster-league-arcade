/**
 * A match without a field: the real rules decide every down, the interface kit shows it. Used by the
 * interface workshop page only.
 */
import {
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  GameSession,
  NASTY_INFO,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
  type Faction,
  type NastyKind,
  type NastyRejection,
  type TeamId,
} from '@monster-league/football/sim';
import { getArena, type ArenaId, type FactionId } from '@monster-league/shared-core';
import {
  MatchHud,
  clockText,
  defenseChoices,
  downText,
  offenseChoices,
  periodName,
  trickChoices,
  type Banner,
  type BarState,
  type PauseItem,
  type Prompt,
  type ResultState,
} from '@monster-league/shared-core/ui16';
import { decideCoachPlay } from '../../../../packages/football/src/ai/AICoach';
import { REFUSALS, extraPointNews, penaltyNews, playNews, refusalNews, yardText } from './labNews';
import { LabStats } from './labStats';

const YOU: TeamId = 'home';

export interface LabMatchOptions {
  home: FactionId;
  away: FactionId;
  arena: ArenaId;
  seed: number;
  quarterSeconds?: number;
  pauseItems: readonly PauseItem[];
  onHalfTime: (state: ResultState, go: () => void) => void;
  onFinal: (state: ResultState) => void;
}

// The other side is chosen when we have called our play, so the cards cannot show how it lines up.
const OFFENSE = offenseChoices(Object.values(OFFENSE_PLAYS), OFFENSE_FORMATIONS);
const DEFENSE = defenseChoices(Object.values(DEFENSE_PLAYS), DEFENSE_FORMATIONS);

export class LabMatch {
  readonly hud: MatchHud;
  readonly session: GameSession;
  readonly arena: ArenaId;
  private readonly o: LabMatchOptions;
  private readonly stats = new LabStats();
  /** Dirty tricks for the coming play. The rules take or refuse them when the play is called. */
  private set: NastyKind[] = [];
  private timers: { at: number; run: () => void }[] = [];
  private clock = 0;
  /** Both coaches call the plays and nobody watches: no cards, no banners. */
  private coached = false;

  constructor(o: LabMatchOptions) {
    this.o = o;
    this.arena = o.arena;
    this.session = new GameSession({
      seed: o.seed,
      quarterSeconds: o.quarterSeconds ?? 90,
      homeFaction: o.home.toUpperCase() as Faction,
      awayFaction: o.away.toUpperCase() as Faction,
    });
    this.hud = new MatchHud({
      bar: () => this.bar(),
      pauseItems: o.pauseItems,
      hints: () => this.hints(),
    });
  }

  /** `opening` false goes straight to the first play call. */
  start(opening = true): void {
    this.session.coinToss(YOU);
    if (opening) this.tell([this.kickOff()], () => this.next());
    else this.next();
  }

  /** Time passes only while the pause menu is closed. */
  tick(dt: number): void {
    if (this.hud.paused) return;
    this.clock += dt;
    this.due();
    if (!this.hud.calling) return;
    const s = this.session;
    const { quarter, phase, los } = s;
    const late = s.tickPlayClock(dt);
    if (s.quarter !== quarter || s.phase !== phase) {
      this.hud.clear();
      this.next();
    } else if (late) {
      this.hud.clear();
      const news = penaltyNews(late.label, yardText(s.los - los), this.o[late.against]);
      this.tell([news], () => this.huddle());
    }
  }

  /** Instead of `start`: both coaches play on, all in one go, until somebody has to press something. */
  rush(): void {
    this.coached = true;
    this.start(false);
    for (let n = 0; n < 4000 && this.timers.length; n++) {
      this.clock = Math.max(this.clock, Math.min(...this.timers.map((t) => t.at)));
      this.due();
    }
    this.coached = false;
  }

  private due(): void {
    const now = this.timers.filter((t) => t.at <= this.clock);
    this.timers = this.timers.filter((t) => t.at > this.clock);
    for (const t of now) t.run();
  }

  private after(seconds: number, run: () => void): void {
    this.timers.push({ at: this.clock + seconds, run });
  }

  /** Show the banners one after the other, then go on. */
  private tell(news: readonly Banner[], then: () => void): void {
    if (this.coached || !news.length) this.after(0.6, then);
    else news.forEach((b, i) => this.hud.announce(b, i === news.length - 1 ? then : undefined));
  }

  private kickOff(): Banner {
    return { kind: 'kickoff', team: this.o.home, line: getArena(this.arena).name.toUpperCase() };
  }

  bar(): BarState {
    const s = this.session;
    const kicking = s.phase === 'KICKOFF' || s.phase === 'COIN_TOSS';
    return {
      home: { team: this.o.home, score: s.score.home },
      away: { team: this.o.away, score: s.score.away },
      ball: kicking ? null : s.possession,
      period: periodName(s.quarter),
      clock: clockText(s.clock),
      tab: kicking
        ? 'KICKOFF'
        : s.phase === 'EXTRA_POINT'
          ? 'EXTRA POINT'
          : downText(s.down, s.yardsToGo, s.los),
    };
  }

  /** Follow the rules engine to the next thing the player has to do. */
  private next(): void {
    const s = this.session;
    switch (s.phase) {
      case 'KICKOFF':
        s.kickoff();
        this.huddle();
        return;
      case 'HUDDLE_PLAYCALL':
        this.huddle();
        return;
      case 'EXTRA_POINT': {
        const team = s.possession;
        const { good } = s.extraPoint('KICK');
        this.tell([extraPointNews(good, team, s.score, this.o)], () => this.next());
        return;
      }
      case 'QUARTER_END':
        s.advancePeriod();
        this.next();
        return;
      case 'HALFTIME':
        this.o.onHalfTime(this.result('HALF TIME', 'IN FRONT'), () => {
          s.advancePeriod();
          this.tell([this.kickOff()], () => this.next());
        });
        return;
      case 'GAME_OVER':
        this.o.onFinal(this.result('FINAL SCORE', 'WINNER'));
        return;
      default:
        return;
    }
  }

  private coach(team: TeamId): { offense: string; defense: string } {
    const s = this.session;
    const call = decideCoachPlay({
      down: s.down,
      yardsToGo: s.yardsToGo,
      los: s.los,
      quarter: s.quarter,
      clockSeconds: s.clock,
      score: s.score,
      team,
      aiIsOffense: team === s.possession,
      ownCasualties: s.roster[team].casualties,
      refBribedAgainst: s.ref.isBribed && s.ref.bribedBy !== team,
      demonRefActive: s.ref.kind === 'DEMON_REF',
      availableNasties: [],
    });
    return { offense: call.offensePlayId, defense: call.defensePlayId };
  }

  private huddle(): void {
    const s = this.session;
    const attack = s.possession === YOU;
    const tip = this.coach(YOU);
    const coach = attack ? tip.offense : tip.defense;
    if (this.coached) {
      this.run(coach, attack);
      return;
    }
    const side = attack ? 'OFFENSE' : 'DEFENSE';
    const offer = Object.values(NASTY_INFO).filter((n) => n.side === side || n.side === 'ANY');
    const free = (kind: NastyKind): boolean => this.barred(kind) === null;
    // what was set stays set after a delay, as long as it is still on offer
    this.set = this.set.filter((kind) => free(kind) && offer.some((n) => n.kind === kind));
    this.hud.callPlay({
      plays: attack ? OFFENSE : DEFENSE,
      tricks: () => trickChoices(offer, (kind) => this.trickState(kind as NastyKind)),
      coach,
      tricksLeft: () => offer.filter((n) => free(n.kind)).length,
      playClock: () => s.playClock,
      onPlay: (id) => this.run(id, attack),
      onTrick: (id) => this.press(id as NastyKind),
    });
  }

  private trickState(kind: NastyKind): 'free' | 'set' | 'used' {
    if (this.barred(kind) === 'ALREADY_USED_THIS_HALF') return 'used';
    return this.set.includes(kind) ? 'set' : 'free';
  }

  /** What the rules let us know before a play is called. They have the last word in `run`. */
  private barred(kind: NastyKind): NastyRejection | null {
    const s = this.session;
    if (!s.charges.available(YOU, kind, s.half)) return 'ALREADY_USED_THIS_HALF';
    const onRef = kind === 'BRIBE_REF' || kind === 'KILL_REF';
    return onRef && s.ref.kind === 'DEMON_REF' ? 'DEMON_REF_PRESENT' : null;
  }

  private press(kind: NastyKind): true | string {
    const why = this.barred(kind);
    if (why) return REFUSALS[why];
    const others = this.set.filter((k) => k !== kind);
    this.set = others.length < this.set.length ? others : [...this.set, kind];
    return true;
  }

  private run(id: string, attack: boolean): void {
    const s = this.session;
    const cpu = this.coach('away');
    s.selectPlays(attack ? id : cpu.offense, attack ? cpu.defense : id);
    const before = s.nastyLog.length;
    const refused = this.set.flatMap((kind) => {
      const answer = s.callNasty(YOU, kind);
      return answer.ok ? [] : [refusalNews(kind, answer.reason, this.o[YOU])];
    });
    this.set = [];
    const snap = (): void => {
      const r = s.snap();
      this.stats.count(r);
      this.tell(playNews(r, s, this.o, s.nastyLog.slice(before)), () => this.whistle());
    };
    // a refusal is told once the cards have left, before the ball moves
    if (refused.length) this.after(0.5, () => this.tell(refused, () => this.after(0.6, snap)));
    else this.after(1.6, snap);
  }

  private whistle(): void {
    if (this.session.phase === 'PLAY_OVER_BANNER') this.session.dismissBanner();
    this.next();
  }

  result(title: string, ahead: string): ResultState {
    const s = this.session;
    const { home, away } = s.score;
    const winner = s.winner ?? (home === away ? null : home > away ? 'home' : 'away');
    const lead = s.endReason === 'FORFEIT_BY_CARNAGE' ? 'LAST ONES STANDING' : ahead;
    return {
      title,
      home: { team: this.o.home, score: home },
      away: { team: this.o.away, score: away },
      winner,
      tag: winner ? lead : 'TIE GAME',
      rows: [
        ...this.stats.rows(),
        {
          label: 'CASUALTIES',
          home: s.roster.home.casualties,
          away: s.roster.away.casualties,
          best: 'low',
          skull: true,
        },
      ],
    };
  }

  /** What the buttons do in the football match. */
  private hints(): Prompt[] {
    const dirs = ['up', 'left', 'down', 'right'] as const;
    return this.session.possession === YOU
      ? [
          { dirs, label: 'RUN' },
          { button: 'A', label: 'DIVE' },
          { button: 'B', label: 'USE TRICK' },
          { button: 'C', label: 'TURBO' },
        ]
      : [
          { dirs, label: 'STEER' },
          { button: 'A', label: 'DIVE TACKLE' },
          { button: 'B', label: 'SWITCH' },
        ];
  }
}
