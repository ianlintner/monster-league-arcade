/**
 * Who plays where. This table is the only place that knows the characters by name.
 *
 * To bring one in: put its sheets into `public/assets/characters`, add its name to `FINISHED`, and
 * write it in front of the names for the parts it plays. A part goes to the first name in its list
 * that is finished, so a team is complete as soon as it has one character.
 */
import type { FactionId } from '@monster-league/shared-core';
import type { DefenseSlot, OffenseSlot } from '../sim/index';

/** Characters whose sheets are in the game. */
export const FINISHED: readonly string[] = [
  'skeleton-qb',
  'skeleton-runner',
  'skeleton-defender',
  'zombie-lineman',
  'zombie-runner',
  'zombie-defender',
];

export type Position = OffenseSlot | DefenseSlot;
type Part = 'passer' | 'runner' | 'catcher' | 'blocker' | 'rusher' | 'backer' | 'cover';

const PARTS: Readonly<Record<Position, Part>> = {
  QB: 'passer',
  RB1: 'runner',
  'RB2/WR': 'catcher',
  'WR/TE': 'catcher',
  OL1: 'blocker',
  OL2: 'blocker',
  OL3: 'blocker',
  DL1: 'rusher',
  DL2: 'rusher',
  DL3: 'rusher',
  LB1: 'backer',
  LB2: 'backer',
  DB1: 'cover',
  DB2: 'cover',
};

/** The best character for each part first, then who stands in for him. */
type Cast = Readonly<Record<Part, readonly string[]>>;

const SKELETONS: Cast = {
  passer: ['skeleton-qb'],
  runner: ['skeleton-runner', 'skeleton-qb'],
  catcher: ['skeleton-runner', 'skeleton-qb'],
  blocker: ['skeleton-defender', 'skeleton-qb'],
  rusher: ['skeleton-defender', 'skeleton-qb'],
  backer: ['skeleton-defender', 'skeleton-qb'],
  cover: ['skeleton-runner', 'skeleton-qb'],
};

const ZOMBIES: Cast = {
  passer: ['zombie-runner', 'zombie-lineman'],
  runner: ['zombie-runner', 'zombie-lineman'],
  catcher: ['zombie-runner', 'zombie-lineman'],
  blocker: ['zombie-lineman'],
  rusher: ['zombie-lineman'],
  backer: ['zombie-defender', 'zombie-lineman'],
  cover: ['zombie-defender', 'zombie-lineman'],
};

/** The vampires and the ghouls still wait for theirs. */
const CASTS: Readonly<Partial<Record<FactionId, Cast>>> = {
  reapers: SKELETONS,
  deadskins: ZOMBIES,
};

/** The character for every position of a team, or null as long as one is missing. */
export function castOf(
  team: FactionId,
  finished: readonly string[] = FINISHED,
): Readonly<Record<Position, string>> | null {
  const cast = CASTS[team];
  if (!cast) return null;
  const chosen = (Object.keys(PARTS) as Position[]).map(
    (position) =>
      [position, cast[PARTS[position]].find((name) => finished.includes(name))] as const,
  );
  if (chosen.some(([, name]) => name === undefined)) return null;
  return Object.fromEntries(chosen) as Record<Position, string>;
}

/** The teams the new look offers. The others keep their old sprites, never next to a new one. */
export const OFFERED: readonly FactionId[] = (Object.keys(CASTS) as FactionId[]).filter(
  (team) => castOf(team) !== null,
);
