/**
 * matchSetup — the chosen home/away factions and arena for one football match
 * (decision L1). Pure TypeScript: no Phaser, no DOM, no side effects, so the
 * same normaliser serves the query-string seam (L2), the setup screen (ticket 2)
 * and the persisted choice (L5) without parallel input modules.
 *
 * Faction/arena ids are the lowercase shared-core ids; `toSimFaction` maps them
 * to the uppercase sim `Faction` the roster/sprite layers use.
 */
import { FACTIONS, ARENAS, type ArenaId, type FactionId } from '@monster-league/shared-core';
import type { Faction } from '../sim/Roster';

export type { ArenaId, FactionId };
export type MatchDifficulty = 'easy' | 'normal' | 'nasty';
export type PlayerCount = 1 | 2;

/**
 * The one table of CPU difficulty knobs (decision L3). `normal` is exactly the
 * pre-ticket behaviour: default aggression and a 1.0 pursuit multiplier.
 */
export const DIFFICULTY_TUNING: Record<
  MatchDifficulty,
  { aggression: MatchDifficulty; cpuPursuitMult: number }
> = {
  easy: { aggression: 'easy', cpuPursuitMult: 0.88 },
  normal: { aggression: 'normal', cpuPursuitMult: 1 },
  nasty: { aggression: 'nasty', cpuPursuitMult: 1.1 },
};

export interface MatchSetup {
  home: FactionId;
  away: FactionId;
  arena: ArenaId;
  /** Parsed and carried now; tickets 3-4 act on it. */
  players: PlayerCount;
  /** Parsed and carried now; ticket 3 acts on it. */
  difficulty: MatchDifficulty;
}

export const DEFAULT_SETUP: MatchSetup = {
  home: 'reapers',
  away: 'deadskins',
  arena: 'cursed-graveyard',
  players: 1,
  difficulty: 'normal',
};

const FACTION_IDS: readonly FactionId[] = FACTIONS.map((f) => f.id);
const ARENA_IDS: readonly ArenaId[] = ARENAS.map((a) => a.id);

export function isFactionId(value: unknown): value is FactionId {
  return typeof value === 'string' && (FACTION_IDS as readonly string[]).includes(value);
}

export function isArenaId(value: unknown): value is ArenaId {
  return typeof value === 'string' && (ARENA_IDS as readonly string[]).includes(value);
}

/** Lowercase shared-core faction id → uppercase sim faction. */
export function toSimFaction(id: FactionId): Faction {
  switch (id) {
    case 'reapers':
      return 'REAPERS';
    case 'deadskins':
      return 'DEADSKINS';
    case 'nightstalkers':
      return 'NIGHTSTALKERS';
    case 'ghouls':
      return 'GHOULS';
  }
}

/** Raw, untrusted setup fields (query params, saved JSON, UI state). */
export interface SetupInput {
  home?: unknown;
  away?: unknown;
  arena?: unknown;
  players?: unknown;
  difficulty?: unknown;
}

function parsePlayers(value: unknown): PlayerCount {
  if (value === 2 || value === '2') return 2;
  if (value === 1 || value === '1') return 1;
  return DEFAULT_SETUP.players;
}

function parseDifficulty(value: unknown): MatchDifficulty {
  return value === 'easy' || value === 'normal' || value === 'nasty'
    ? value
    : DEFAULT_SETUP.difficulty;
}

/** A same-faction pairing is refused: keep home, replace away with a valid
 *  opponent (the default away unless that IS home). */
function opponentOf(home: FactionId): FactionId {
  if (DEFAULT_SETUP.away !== home) return DEFAULT_SETUP.away;
  if (DEFAULT_SETUP.home !== home) return DEFAULT_SETUP.home;
  return (FACTION_IDS.find((id) => id !== home) ?? DEFAULT_SETUP.away) as FactionId;
}

/**
 * Coerce arbitrary input into a playable setup. Unknown values fall back to
 * defaults individually; a same-faction pairing falls back to a valid opponent.
 */
export function normalizeSetup(input: SetupInput = {}): MatchSetup {
  const home = isFactionId(input.home) ? input.home : DEFAULT_SETUP.home;
  const requestedAway = isFactionId(input.away) ? input.away : DEFAULT_SETUP.away;
  return {
    home,
    away: requestedAway === home ? opponentOf(home) : requestedAway,
    arena: isArenaId(input.arena) ? input.arena : DEFAULT_SETUP.arena,
    players: parsePlayers(input.players),
    difficulty: parseDifficulty(input.difficulty),
  };
}

/** L2 setup seam: read `?home=&away=&arena=&players=&difficulty=`. */
export function setupFromSearch(search: string): MatchSetup {
  const params = new URLSearchParams(search);
  return normalizeSetup({
    home: params.get('home') ?? undefined,
    away: params.get('away') ?? undefined,
    arena: params.get('arena') ?? undefined,
    players: params.get('players') ?? undefined,
    difficulty: params.get('difficulty') ?? undefined,
  });
}
