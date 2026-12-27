/** The shared scorebug above the rink, labelled as hockey periods (P1..P3). */
import { buildScorebug } from '@monster-league/shared-core/ui';
import type { HockeySetup, ScoreSnapshot } from '@monster-league/hockey';
import { parseClockText } from './hockeyUrl';

type Teams = Pick<HockeySetup, 'home' | 'away'>;

/** Re-renders when anything it shows changed: the teams as well as the score and the clock. */
export function mountScorebug(
  host: HTMLElement | null,
): (teams: Teams, snap: ScoreSnapshot) => void {
  let shown = '';
  return ({ home, away }, snap) => {
    const key = [home, away, snap.home, snap.away, snap.period, snap.clock].join('/');
    if (!host || key === shown) return;
    shown = key;
    const row = buildScorebug(home, away, {
      homeScore: snap.home,
      awayScore: snap.away,
      quarter: snap.period,
      clockSeconds: parseClockText(snap.clock),
    });
    const meta = row.querySelector('.gsn-scorebug__meta');
    if (meta) meta.textContent = `P${snap.period}`;
    host.replaceChildren(row);
  };
}
