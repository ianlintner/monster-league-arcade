/**
 * What is told besides banners and cards, wherever it comes from: new points shine on the score bar,
 * and a line below it says who has the ball now or what a dirty trick has done.
 */
import type { FactionId } from '@monster-league/shared-core';
import { drawNotice, teamLook, type Ui } from '@monster-league/shared-core/ui16';
import type { MatchRuntime } from '../scenes/matchController';
import type { TeamId } from '../sim/index';

/** Seconds a new score shines, and a line stays. */
const SHINE = 1.6;
const STAYS = 2.2;

const TEAMS = ['home', 'away'] as const;

export class SideNews {
  private readonly desk: MatchRuntime;
  private readonly teams: Readonly<Record<TeamId, FactionId>>;
  private clock = 0;
  private notice: { text: string; at: number } | null = null;
  /** The last word of the match about a dirty trick. */
  private said = '';
  private ball: TeamId | null = null;
  private readonly score = { home: 0, away: 0 };
  private readonly shone = { home: -SHINE, away: -SHINE };

  constructor(desk: MatchRuntime, teams: Readonly<Record<TeamId, FactionId>>) {
    this.desk = desk;
    this.teams = teams;
  }

  /** A new match: nothing of the last one is news. */
  begin(): void {
    this.notice = this.ball = null;
    Object.assign(this.score, this.desk.session.score);
  }

  tell(text: string): void {
    this.notice = { text, at: this.clock };
  }

  follow(dt: number): void {
    this.clock += dt;
    const { desk, teams } = this;
    const { score, possession, phase } = desk.session;
    for (const team of TEAMS) {
      if (score[team] > this.score[team]) this.shone[team] = this.clock;
      this.score[team] = score[team];
    }
    if (desk.nastyNotice !== this.said) {
      this.said = desk.nastyNotice;
      if (this.said) this.tell(this.said.replace(/[\u2013\u2014]/g, '-'));
    }
    if (phase !== 'HUDDLE_PLAYCALL' || desk.mode !== 'PICK' || possession === this.ball) return;
    if (this.ball) this.tell(`${teamLook(teams[possession]).nick} BALL`);
    this.ball = possession;
  }

  /** How bright each score shines, 1 when the points have just come. */
  get shine(): Record<TeamId, number> {
    const left = (at: number): number => Math.max(0, 1 - (this.clock - at) / SHINE);
    return { home: left(this.shone.home), away: left(this.shone.away) };
  }

  /** The line that is up right now, if any. */
  get line(): string {
    return this.notice && this.clock - this.notice.at < STAYS ? this.notice.text : '';
  }

  draw(ui: Ui): void {
    if (this.line) drawNotice(ui, this.line, this.clock - this.notice!.at);
  }
}
