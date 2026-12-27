/** Load the pictures one hockey match needs. */
import type { FactionId } from '@monster-league/shared-core';
import { OLD_CAST, loadProps, loadStandIn, type PropBox } from '@monster-league/shared-core/stage';
import type { TeamId } from '../sim/types';
import type { HockeyTeam } from './hockeyStage';

export interface HockeyArt {
  readonly props: PropBox;
  readonly teams: Readonly<Record<TeamId, HockeyTeam>>;
}

export async function loadHockeyArt(home: FactionId, away: FactionId): Promise<HockeyArt> {
  const [props, ours, theirs] = await Promise.all([
    loadProps(),
    loadStandIn(home),
    loadStandIn(away),
  ]);
  return {
    props,
    teams: {
      home: { book: ours.book, kit: ours.home, gloves: OLD_CAST[home].zone.field },
      away: { book: theirs.book, kit: theirs.away, gloves: OLD_CAST[away].zone.field },
    },
  };
}
