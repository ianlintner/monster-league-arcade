/**
 * What the score bar shows. The match knows at once how a kick ends and what a play has cost. The bar
 * tells it when everybody has seen it: points count when the ball is between the posts, and the
 * seconds of a play run off quickly instead of jumping.
 */
import type { FactionId } from '@monster-league/shared-core';
import type { BarState } from '@monster-league/shared-core/ui16';
import { barOf } from '../broadcast/index';
import type { MatchRuntime } from '../scenes/matchController';
import type { TeamId } from '../sim/index';

/** Seconds a new score shines, and seconds in which the time of a play runs off. */
const SHINE = 1.6;
const RUN_OFF = 0.55;

const TEAMS = ['home', 'away'] as const;

export class Scoreboard {
  private readonly desk: MatchRuntime;
  private readonly teams: Readonly<Record<TeamId, FactionId>>;
  /** For so many seconds the bar tells nothing new. */
  private held = 0;
  private readonly score = { home: 0, away: 0 };
  /** How bright each score shines, 1 when the points have just come. */
  private readonly shine = { home: 0, away: 0 };
  /** The time on the bar, and how many seconds of it run off in one. */
  private clock = 0;
  private pace = 0;
  /** As everybody sees it. */
  bar: BarState;

  constructor(desk: MatchRuntime, teams: Readonly<Record<TeamId, FactionId>>) {
    this.desk = desk;
    this.teams = teams;
    this.bar = this.read();
  }

  /** A new match: nothing of the last one is news. */
  begin(): void {
    const { score, clock } = this.desk.session;
    Object.assign(this.score, score);
    Object.assign(this.shine, { home: 0, away: 0 });
    this.clock = clock;
    this.held = 0;
    this.bar = this.read();
  }

  /** A kick is in the air: nobody knows for `seconds` how it ends. */
  hold(seconds: number): void {
    this.held = seconds;
  }

  follow(dt: number): void {
    const { mode, session } = this.desk;
    this.held = mode === 'BANNER' ? Math.max(0, this.held - dt) : 0;
    if (this.held > 0) return;
    for (const team of TEAMS) {
      const more = session.score[team] > this.score[team];
      this.shine[team] = more ? 1 : Math.max(0, this.shine[team] - dt / SHINE);
      this.score[team] = session.score[team];
    }
    const behind = this.clock - session.clock;
    this.pace = behind > 1 || this.pace ? Math.max(this.pace, behind / RUN_OFF) : 0;
    const run = this.clock - this.pace * dt;
    if (this.pace && run > session.clock) this.clock = run;
    else [this.clock, this.pace] = [session.clock, 0];
    this.bar = this.read();
  }

  private read(): BarState {
    const { session } = this.desk;
    const { possession, phase, quarter, down, yardsToGo, los, score } = session;
    const { clock, shine } = this;
    const bar = barOf(
      { score, possession, phase, quarter, clock, down, yardsToGo, los },
      this.teams,
      shine,
    );
    const scored = phase === 'PLAY_OVER_BANNER' && session.lastResult?.touchdown;
    return scored ? { ...bar, tab: 'TOUCHDOWN' } : bar;
  }
}
