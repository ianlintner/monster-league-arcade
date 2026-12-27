/** The options in the address of the workshop page, checked. Anything unknown means the usual. */
import { ARENAS, FACTIONS, type ArenaId, type FactionId } from '@monster-league/shared-core';
import type { BannerKind, Hands } from '@monster-league/shared-core/ui16';

/** In the order of the keys 1 to 9 that jump to them. */
export const SCREEN_NAMES = [
  'title',
  'teams',
  'rival',
  'arena',
  'matchup',
  'play',
  'tricks',
  'live',
  'pause',
  'banner',
  'half',
  'final',
  'tie',
] as const;
export type ScreenName = (typeof SCREEN_NAMES)[number];

export interface LabOptions {
  screen: ScreenName;
  home: FactionId;
  away: FactionId;
  arena: ArenaId;
  /** Which banner `screen=banner` shows. */
  kind: BannerKind;
  /** The same seed plays the same match. */
  seed: number;
  /** Seconds on the clock of each quarter. */
  quarter: number;
  /** Stand still at this second; null runs on. */
  at: number | null;
  /** The device whose buttons are shown, before anything is pressed. */
  hands: Pick<Hands, 'device' | 'brand'> | null;
}

/** The page draws every frame up to the second it stands still at, all in one go. */
export const LONGEST_STILL = 20;
const SEED = 1993;
const QUARTER = 90;

const KINDS: readonly BannerKind[] = [
  'kickoff',
  'touchdown',
  'goal',
  'firstDown',
  'fumble',
  'casualty',
  'penalty',
  'trick',
];
const DEVICES = ['keys', 'pad', 'touch'] as const;
const BRANDS = ['xbox', 'playstation', 'nintendo', 'other'] as const;

const known = <T extends string>(list: readonly T[], value: string | null | undefined): T | null =>
  list.find((x) => x === value) ?? null;

/** A whole number from 0 to `most`, or null. */
const whole = (value: string | null, most: number): number | null =>
  value !== null && /^\d{1,10}$/.test(value) && Number(value) <= most ? Number(value) : null;

export function labOptions(search: string): LabOptions {
  const query = new URLSearchParams(search);
  const teams = FACTIONS.map((f) => f.id);
  const home = known(teams, query.get('home')) ?? 'reapers';
  const others = teams.filter((id) => id !== home);
  const at = query.get('at') ?? '';
  const [device, brand] = (query.get('hands') ?? '').split(':');
  const held = known(DEVICES, device);
  return {
    screen: known(SCREEN_NAMES, query.get('screen')) ?? 'title',
    home,
    away: known(others, query.get('away')) ?? known(others, 'deadskins') ?? others[0]!,
    arena:
      known(
        ARENAS.map((a) => a.id),
        query.get('arena'),
      ) ?? 'cursed-graveyard',
    kind: known(KINDS, query.get('kind')) ?? 'touchdown',
    // the rules use 32 bits of it
    seed: whole(query.get('seed'), 2 ** 32 - 1) ?? SEED,
    quarter: Math.max(1, whole(query.get('quarter'), 900) ?? QUARTER),
    at: /^(\d{1,6}(\.\d*)?|\.\d+)$/.test(at) ? Math.min(LONGEST_STILL, Number(at)) : null,
    hands: held && { device: held, brand: known(BRANDS, brand) ?? 'other' },
  };
}
