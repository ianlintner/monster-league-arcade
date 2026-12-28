/** Load the pictures one football match needs. */
import {
  OLD_CAST,
  loadCharacter,
  loadProps,
  loadStandIn,
  type Dressed,
  type PropBox,
} from '@monster-league/shared-core/stage';
import type { MatchSetup } from '../scenes/matchSetup';
import type { TeamId } from '../sim/index';
import { castOf, type Position } from './casting';
import type { StageTeam } from './matchView';

export interface FootballArt {
  readonly props: PropBox;
  readonly teams: Readonly<Record<TeamId, StageTeam>>;
}

type Sides = Pick<MatchSetup, TeamId>;

/** Characters are fetched once, however many matches they play. One that failed is asked for again. */
const known = new Map<string, Promise<Dressed>>();
function character(name: string): Promise<Dressed> {
  let one = known.get(name);
  if (!one) {
    known.set(name, (one = loadCharacter(name)));
    one.catch(() => known.delete(name));
  }
  return one;
}

/** A team of new characters, each in the kit of its side. */
async function newTeam(
  cast: Readonly<Record<Position, string>>,
  zone: StageTeam['zone'],
  side: TeamId,
): Promise<StageTeam> {
  const names = [...new Set(Object.values(cast))];
  const loaded = await Promise.all(names.map(character));
  const by = new Map(names.map((name, i) => [name, loaded[i]!]));
  return {
    zone,
    dressed(position) {
      const { book, [side]: kit } = by.get(cast[position as Position])!;
      return { book, kit };
    },
  };
}

async function oldTeam(setup: Sides, side: TeamId): Promise<StageTeam> {
  const { book, [side]: kit, zone } = await loadStandIn(setup[side]);
  return { zone, dressed: () => ({ book, kit }) };
}

/** New characters and old sprites never meet on one field: both teams have new ones, or neither. */
export async function loadTeams(setup: Sides): Promise<FootballArt['teams']> {
  const casts = { home: castOf(setup.home), away: castOf(setup.away) };
  const team = (side: TeamId): Promise<StageTeam> =>
    casts.home && casts.away
      ? newTeam(casts[side]!, OLD_CAST[setup[side]].zone, side)
      : oldTeam(setup, side);
  const [home, away] = await Promise.all([team('home'), team('away')]);
  return { home, away };
}

export async function loadFootballArt(setup: Sides): Promise<FootballArt> {
  const [props, teams] = await Promise.all([loadProps(), loadTeams(setup)]);
  return { props, teams };
}
