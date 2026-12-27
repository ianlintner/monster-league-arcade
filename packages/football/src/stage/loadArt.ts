/** Load the pictures one football match needs. */
import { loadProps, loadStandIn, type PropBox } from '@monster-league/shared-core/stage';
import type { MatchSetup } from '../scenes/matchSetup';
import type { TeamId } from '../sim/index';
import type { StageTeam } from './footballStage';

export interface FootballArt {
  readonly props: PropBox;
  readonly teams: Readonly<Record<TeamId, StageTeam>>;
}

export async function loadFootballArt(setup: MatchSetup): Promise<FootballArt> {
  const [props, home, away] = await Promise.all([
    loadProps(),
    loadStandIn(setup.home),
    loadStandIn(setup.away),
  ]);
  return {
    props,
    teams: {
      home: { book: home.book, kit: home.home, zone: home.zone },
      away: { book: away.book, kit: away.away, zone: away.zone },
    },
  };
}
