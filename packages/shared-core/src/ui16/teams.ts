/**
 * What the interface shows for each team. Names and ratings come from the faction registry; this
 * file adds only looks: colours, crest and captain picture.
 */
import { FACTIONS, getFaction, type FactionId } from '../factions/index';
import { ink, type Ink } from './colors';

/** The zombie team was renamed; the registry still has the old name (see STYLE.md). */
const SHOWN_NAME: Partial<Record<FactionId, string>> = { deadskins: 'Fester Valley Stiffs' };

export interface TeamLook {
  id: FactionId;
  /** Full name in capitals. */
  name: string;
  /** Everything before the last word: BONEYARD, FESTER VALLEY. */
  place: string;
  /** The last word: REAPERS, STIFFS. */
  nick: string;
  /** Deep to bright. */
  ramp: readonly [Ink, Ink, Ink, Ink];
  /** Bar tips and other small glows. */
  spark: Ink;
  /** Column in the crest sheets. */
  crest: number;
  /** Picture name of the captain. */
  captain: string;
}

const LOOK: Record<
  FactionId,
  { ramp: [string, string, string, string]; spark: string; art: string }
> = {
  reapers: { ramp: ['102', '304', '406', '627'], spark: '077', art: 'reapers' },
  deadskins: { ramp: ['200', '400', '611', '742'], spark: '760', art: 'stiffs' },
  nightstalkers: { ramp: ['201', '401', '602', '734'], spark: '763', art: 'nightstalkers' },
  ghouls: { ramp: ['010', '130', '250', '471'], spark: '740', art: 'ghouls' },
};

const looks = new Map<FactionId, TeamLook>();

export function teamLook(id: FactionId): TeamLook {
  const known = looks.get(id);
  if (known) return known;
  const l = LOOK[id];
  const name = (SHOWN_NAME[id] ?? getFaction(id).name).toUpperCase();
  const words = name.split(' ');
  const made: TeamLook = {
    id,
    name,
    place: words.slice(0, -1).join(' '),
    nick: words[words.length - 1]!,
    ramp: l.ramp.map(ink) as unknown as TeamLook['ramp'],
    spark: ink(l.spark),
    crest: ['reapers', 'deadskins', 'nightstalkers', 'ghouls'].indexOf(id),
    captain: `captain-${l.art}`,
  };
  looks.set(id, made);
  return made;
}

export const TEAM_IDS: readonly FactionId[] = FACTIONS.map((f) => f.id);

/** Ratings from the registry as labelled bars, 1 to 10. */
export function teamRatings(id: FactionId): { label: string; value: number }[] {
  const s = getFaction(id).stats;
  return [
    { label: 'SPEED', value: s.speed },
    { label: 'POWER', value: s.power },
    { label: 'DEFENSE', value: s.defense },
    { label: 'PASSING', value: s.passing },
  ];
}
