/** Load the pictures one hockey match needs. */
import type { FactionId } from '@monster-league/shared-core';
import { OLD_CAST, loadProps, loadStandIn, type PropBox } from '@monster-league/shared-core/stage';
import { Art, HUD_ART, RESULT_ART } from '@monster-league/shared-core/ui16';
import type { TeamId } from '../sim/types';
import type { HockeyTeam } from './hockeyStage';

export interface HockeyArt {
  readonly interface: Art;
  readonly props: PropBox;
  readonly teams: Readonly<Record<TeamId, HockeyTeam>>;
}

export async function loadHockeyArt(home: FactionId, away: FactionId): Promise<HockeyArt> {
  const [art, props, ours, theirs] = await Promise.all([
    new Art().need([...HUD_ART, ...RESULT_ART]),
    loadProps(),
    loadStandIn(home),
    loadStandIn(away),
  ]);
  return {
    interface: art,
    props,
    teams: {
      home: { book: ours.book, kit: ours.home, gloves: OLD_CAST[home].zone.field },
      away: { book: theirs.book, kit: theirs.away, gloves: OLD_CAST[away].zone.field },
    },
  };
}
