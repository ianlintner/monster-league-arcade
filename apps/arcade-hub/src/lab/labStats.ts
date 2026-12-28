/** Football numbers for the result screen, counted from what the rules engine reports. */
import { OFFENSE_PLAYS, type PlayResult, type TeamId } from '@monster-league/football/sim';
import type { StatRow } from '@monster-league/shared-core/ui16';

interface Totals {
  rush: number;
  /** Completed passes less the ground lost in sacks. */
  pass: number;
  firstDowns: number;
  /** Fumbles and interceptions; a kick or a stopped fourth down is none. */
  turnovers: number;
}
const none = (): Totals => ({ rush: 0, pass: 0, firstDowns: 0, turnovers: 0 });

/** New downs for the team that had the ball, won by the play itself or by a flag after it. */
export const newDowns = (r: PlayResult): boolean =>
  r.firstDown || (r.down === 1 && r.kind !== 'FORFEIT' && !r.turnover && r.scoringTeam === null);

/** The ball was dropped or thrown to the other team. */
export const lostBall = (r: PlayResult): boolean =>
  r.turnover && (r.fumble || r.kind === 'INTERCEPTION');

export class LabStats {
  private readonly of: Record<TeamId, Totals> = { home: none(), away: none() };

  count(r: PlayResult): void {
    const t = this.of[r.offense];
    // the play in which a team runs out of players still moved the ball
    const kind = r.kind === 'FORFEIT' ? OFFENSE_PLAYS[r.offensePlayId]!.kind : r.kind;
    if (kind === 'RUN') t.rush += r.yards;
    if (kind === 'PASS' || kind === 'PASS_COMPLETE' || kind === 'SACK') t.pass += r.yards;
    if (newDowns(r)) t.firstDowns += 1;
    if (lostBall(r)) t.turnovers += 1;
  }

  rows(): StatRow[] {
    const row = (label: string, best: 'high' | 'low', get: (t: Totals) => number): StatRow => ({
      label,
      home: get(this.of.home),
      away: get(this.of.away),
      best,
    });
    // rounded one by one, so that the total is the sum of the two lines below it
    const [rush, pass] = [(t: Totals) => Math.round(t.rush), (t: Totals) => Math.round(t.pass)];
    return [
      row('TOTAL YARDS', 'high', (t) => rush(t) + pass(t)),
      row('RUSHING', 'high', rush),
      row('PASSING', 'high', pass),
      row('FIRST DOWNS', 'high', (t) => t.firstDowns),
      row('TURNOVERS', 'low', (t) => t.turnovers),
    ];
  }
}
