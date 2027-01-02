/** Half time and the end of a match have the whole picture for themselves. */
import { ResultScreen, type ResultState, type Screen } from '@monster-league/shared-core/ui16';
import { resultOf, type MatchStats } from '../broadcast/index';
import type { MatchInterfaceOptions } from './matchDesk';

export class Breaks {
  /** The screen that is up, if any. */
  screen: Screen | null = null;
  private readonly o: MatchInterfaceOptions;
  /** What comes back when it is left: the interface of the match. */
  private readonly under: Screen;

  constructor(o: MatchInterfaceOptions, under: Screen) {
    this.o = o;
    this.under = under;
  }

  /** The numbers so far. The second half begins when the player wants it to. */
  halfTime(stats: MatchStats): void {
    const { desk, teams } = this.o;
    const state = resultOf(desk.session, teams, stats, 'HALF TIME', 'IN FRONT');
    desk.bannerTimer = Infinity;
    this.fill({ ...state, prompts: [{ button: 'A', label: 'SECOND HALF' }] }, () => {
      desk.bannerTimer = 0;
    });
  }

  /** The final score, once, with what can be done from here. */
  finish(stats: MatchStats): void {
    if (this.screen) return;
    const { desk, teams, onEnd, onNewTeams } = this.o;
    const state = resultOf(desk.session, teams, stats, 'FINAL SCORE', 'WINNER');
    if (onEnd) this.fill({ ...state, prompts: [{ button: 'A', label: onEnd.label }] }, onEnd.run);
    else this.fill(state, () => desk.restartMatch(), onNewTeams);
  }

  private fill(state: ResultState, onDone: () => void, onOther?: () => void): void {
    const back = (): void => {
      this.screen = null;
      this.o.game.host.show(this.under);
      onDone();
    };
    this.screen = new ResultScreen({ state, onDone: back, onOther });
    this.o.game.host.show(this.screen);
  }
}
