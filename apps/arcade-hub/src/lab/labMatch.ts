/**
 * A match without a field: the real rules decide every down, the interface kit shows it. Used by the
 * interface workshop page only.
 */
import {
  CARNAGE_LIMIT,
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  GameSession,
  NASTY_INFO,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
  type Faction,
  type NastyKind,
  type PlayResult,
  type TeamId,
} from '@monster-league/football/sim';
import type { FactionId } from '@monster-league/shared-core';
import {
  MatchHud,
  clockText,
  defenseChoices,
  downText,
  offenseChoices,
  periodName,
  teamLook,
  trickChoices,
  type Banner,
  type BarState,
  type Choice,
  type PauseItem,
  type ResultState,
  type StatRow,
} from '@monster-league/shared-core/ui16';
import { decideCoachPlay } from '../../../../packages/football/src/ai/AICoach';

const TRICKS_A_HALF = 9;
const YOU: TeamId = 'home';

interface Totals {
  rush: number;
  pass: number;
  firstDowns: number;
  turnovers: number;
}

export interface LabMatchOptions {
  home: FactionId;
  away: FactionId;
  seed: number;
  quarterSeconds?: number;
  pauseItems: readonly PauseItem[];
  onHalfTime: (state: ResultState, go: () => void) => void;
  onFinal: (state: ResultState) => void;
}

const OFFENSE = offenseChoices(
  Object.values(OFFENSE_PLAYS),
  OFFENSE_FORMATIONS,
  DEFENSE_FORMATIONS.BONE_CRUSH_4_3,
);
const DEFENSE = defenseChoices(
  Object.values(DEFENSE_PLAYS),
  DEFENSE_FORMATIONS,
  OFFENSE_FORMATIONS.HAUNTED_SINGLEBACK,
);

export class LabMatch {
  readonly hud: MatchHud;
  readonly session: GameSession;
  private readonly o: LabMatchOptions;
  private readonly totals: Record<TeamId, Totals>;
  private armed: NastyKind | null = null;
  private hands: 'player' | 'coach' = 'player';
  private timers: { at: number; run: () => void }[] = [];
  private clock = 0;

  constructor(o: LabMatchOptions) {
    this.o = o;
    this.session = new GameSession({
      seed: o.seed,
      quarterSeconds: o.quarterSeconds ?? 90,
      homeFaction: o.home.toUpperCase() as Faction,
      awayFaction: o.away.toUpperCase() as Faction,
    });
    const none = (): Totals => ({ rush: 0, pass: 0, firstDowns: 0, turnovers: 0 });
    this.totals = { home: none(), away: none() };
    this.hud = new MatchHud({
      bar: () => this.bar(),
      pauseItems: o.pauseItems,
      hints: () => this.hints(),
    });
  }

  start(): void {
    this.session.coinToss(YOU);
    this.next();
  }

  /** Time passes only while the pause menu is closed. */
  tick(dt: number): void {
    if (this.hud.paused) return;
    this.clock += dt;
    const due = this.timers.filter((t) => t.at <= this.clock);
    this.timers = this.timers.filter((t) => t.at > this.clock);
    for (const t of due) t.run();
    if (!this.hud.choosing) return;
    const { quarter, phase } = this.session;
    const late = this.session.tickPlayClock(dt);
    if (this.session.quarter !== quarter || this.session.phase !== phase) {
      this.hud.clear();
      this.next();
    } else if (late) {
      this.hud.clear();
      this.hud.announce(
        {
          kind: 'penalty',
          team: this.session.possession === 'home' ? this.o.home : this.o.away,
          line: 'DELAY OF GAME: 5 YARDS',
        },
        () => this.huddle(),
      );
    }
  }

  /** Let the coaches play on by themselves, as fast as possible, until `done`. */
  simulate(done: () => boolean): void {
    this.hands = 'coach';
    for (let n = 0; n < 4000 && !done(); n++) {
      if (this.hud.choosing) this.huddle();
      const wait = Math.min(...this.timers.map((t) => t.at), this.clock + 1);
      this.clock = Math.max(this.clock, wait);
      const due = this.timers.filter((t) => t.at <= this.clock);
      this.timers = this.timers.filter((t) => t.at > this.clock);
      for (const t of due) t.run();
    }
  }

  private after(seconds: number, run: () => void): void {
    this.timers.push({ at: this.clock + seconds, run });
  }

  private team(id: TeamId): FactionId {
    return id === 'home' ? this.o.home : this.o.away;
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
      case 'EXTRA_POINT':
        s.extraPoint('KICK');
        this.after(0.4, () => this.next());
        return;
      case 'QUARTER_END':
        s.advancePeriod();
        this.next();
        return;
      case 'HALFTIME':
        this.o.onHalfTime(this.result('HALF TIME', 'IN FRONT'), () => {
          s.advancePeriod();
          this.next();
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
      refBribedAgainst: false,
      demonRefActive: false,
      availableNasties: [],
    });
    return { offense: call.offensePlayId, defense: call.defensePlayId };
  }

  private huddle(): void {
    const s = this.session;
    const attack = s.possession === YOU;
    const tip = this.coach(YOU);
    this.armed = null;
    if (this.hands === 'coach') {
      this.hud.clear();
      this.run(attack ? tip.offense : tip.defense, attack);
      return;
    }
    this.hud.callPlay({
      plays: attack ? OFFENSE : DEFENSE,
      tricks: () => this.tricks(attack),
      coach: attack ? tip.offense : tip.defense,
      tricksLeft: () => this.tricks(attack).filter((t) => !t.card.trick?.used).length,
      playClock: () => s.playClock,
      onPlay: (id) => this.run(id, attack),
      onTrick: (id) => {
        this.armed = id as NastyKind;
        return true;
      },
    });
  }

  private tricks(attack: boolean): Choice[] {
    const side = attack ? 'OFFENSE' : 'DEFENSE';
    const list = Object.values(NASTY_INFO).filter((n) => n.side === side || n.side === 'ANY');
    const half = this.session.half;
    const spent = (kind: string): boolean =>
      kind === this.armed || !this.session.charges.available(YOU, kind as NastyKind, half);
    return trickChoices(list, spent).slice(0, TRICKS_A_HALF);
  }

  private run(id: string, attack: boolean): void {
    const s = this.session;
    const cpu = this.coach('away');
    s.selectPlays(attack ? id : cpu.offense, attack ? cpu.defense : id);
    if (this.armed) s.callNasty(YOU, this.armed);
    this.after(1.6, () => {
      const r = s.snap();
      this.count(r);
      const news = this.hands === 'coach' ? [] : this.news(r);
      if (!news.length) this.after(0.6, () => this.whistle());
      news.forEach((b, i) =>
        this.hud.announce(b, i === news.length - 1 ? () => this.whistle() : undefined),
      );
    });
  }

  private whistle(): void {
    if (this.session.phase === 'PLAY_OVER_BANNER') this.session.dismissBanner();
    this.next();
  }

  private count(r: PlayResult): void {
    const t = this.totals[r.offense];
    if (r.kind === 'RUN') t.rush += Math.round(r.yards);
    if (r.kind === 'PASS_COMPLETE') t.pass += Math.round(r.yards);
    if (r.firstDown) t.firstDowns += 1;
    if (r.turnover) t.turnovers += 1;
  }

  /** The banners a finished play deserves, most important last to leave the score in mind. */
  private news(r: PlayResult): Banner[] {
    const out: Banner[] = [];
    const { score } = this.session;
    const line = (id: TeamId): string =>
      `${teamLook(this.team(id)).name} ${score[id]} - ${score[id === 'home' ? 'away' : 'home']}`;
    const lost = r.casualties[r.casualties.length - 1];
    if (lost)
      out.push({
        kind: 'casualty',
        team: this.team(lost.team),
        line: lost.name.toUpperCase(),
        skulls: { lost: this.session.roster[lost.team].casualties, limit: CARNAGE_LIMIT },
      });
    for (const p of r.penalties.slice(0, 1))
      out.push({
        kind: 'penalty',
        team: this.team(p.against),
        line: `${p.label.replace(/!$/, '').toUpperCase()}: ${p.appliedYards} YARDS`,
      });
    if (r.touchdown)
      out.push({
        kind: 'touchdown',
        team: this.team(r.scoringTeam ?? r.offense),
        line: line(r.scoringTeam ?? r.offense),
      });
    else if (r.fieldGoalGood)
      out.push({
        kind: 'goal',
        team: this.team(r.offense),
        words: 'FIELD GOAL!',
        line: line(r.offense),
      });
    else if (r.fumble && r.turnover)
      out.push({
        kind: 'fumble',
        team: this.team(r.defense),
        line: `${teamLook(this.team(r.defense)).nick} BALL`,
      });
    else if (r.kind === 'INTERCEPTION')
      out.push({
        kind: 'fumble',
        team: this.team(r.defense),
        words: 'PICKED OFF!',
        line: `${teamLook(this.team(r.defense)).nick} BALL`,
      });
    else if (r.firstDown)
      out.push({
        kind: 'firstDown',
        team: this.team(r.offense),
        line: `${Math.round(r.yards)} YARDS`,
      });
    return out;
  }

  result(title: string, ahead: string): ResultState {
    const s = this.session;
    const { home, away } = s.score;
    const winner = s.winner ?? (home === away ? null : home > away ? 'home' : 'away');
    const row = (label: string, of: (t: TeamId) => number, best: 'high' | 'low'): StatRow => ({
      label,
      home: of('home'),
      away: of('away'),
      best,
    });
    const { totals } = this;
    return {
      title,
      home: { team: this.o.home, score: home },
      away: { team: this.o.away, score: away },
      winner,
      tag: winner
        ? s.endReason === 'FORFEIT_BY_CARNAGE'
          ? 'LAST ONES STANDING'
          : ahead
        : 'TIE GAME',
      rows: [
        row('TOTAL YARDS', (t) => totals[t].rush + totals[t].pass, 'high'),
        row('RUSHING', (t) => totals[t].rush, 'high'),
        row('PASSING', (t) => totals[t].pass, 'high'),
        row('FIRST DOWNS', (t) => totals[t].firstDowns, 'high'),
        row('TURNOVERS', (t) => totals[t].turnovers, 'low'),
        { ...row('CASUALTIES', (t) => s.roster[t].casualties, 'low'), skull: true },
      ],
    };
  }

  private hints(): {
    button?: 'A' | 'B' | 'C';
    dirs?: ('up' | 'left' | 'down' | 'right')[];
    label: string;
  }[] {
    const attack = this.session.possession === YOU;
    return attack
      ? [
          { dirs: ['up', 'left', 'down', 'right'], label: 'RUN' },
          { button: 'A', label: 'DIVE' },
          { button: 'B', label: 'SHOW OFF' },
          { button: 'C', label: 'TURBO' },
        ]
      : [
          { dirs: ['up', 'left', 'down', 'right'], label: 'STEER' },
          { button: 'A', label: 'DIVE TACKLE' },
          { button: 'B', label: 'SWITCH' },
        ];
  }
}
