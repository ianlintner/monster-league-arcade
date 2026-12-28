/**
 * What is told besides banners and cards, wherever it comes from: a line below the score bar says who
 * has the ball now or what a dirty trick has done.
 */
import type { FactionId } from '@monster-league/shared-core';
import { drawNotice, teamLook, type Ui } from '@monster-league/shared-core/ui16';
import type { MatchRuntime } from '../scenes/matchController';
import type { TeamId } from '../sim/index';

/** Seconds a line stays. */
const STAYS = 2.2;

export class SideNews {
  private readonly desk: MatchRuntime;
  private readonly teams: Readonly<Record<TeamId, FactionId>>;
  private clock = 0;
  private notice: { text: string; at: number } | null = null;
  /** The last word of the match about a dirty trick. */
  private said = '';
  private ball: TeamId | null = null;

  constructor(desk: MatchRuntime, teams: Readonly<Record<TeamId, FactionId>>) {
    this.desk = desk;
    this.teams = teams;
  }

  /** A new match: nothing of the last one is news. */
  begin(): void {
    this.notice = this.ball = null;
  }

  tell(text: string): void {
    this.notice = { text, at: this.clock };
  }

  follow(dt: number): void {
    this.clock += dt;
    const { desk, teams } = this;
    const { possession, phase } = desk.session;
    if (desk.nastyNotice !== this.said) {
      this.said = desk.nastyNotice;
      if (this.said) this.tell(this.said.replace(/[\u2013\u2014]/g, '-'));
    }
    if (phase !== 'HUDDLE_PLAYCALL' || desk.mode !== 'PICK' || possession === this.ball) return;
    if (this.ball) this.tell(`${teamLook(teams[possession]).nick} BALL`);
    this.ball = possession;
  }

  /** The line that is up right now, if any. */
  get line(): string {
    return this.notice && this.clock - this.notice.at < STAYS ? this.notice.text : '';
  }

  draw(ui: Ui): void {
    if (this.line) drawNotice(ui, this.line, this.clock - this.notice!.at);
  }
}
