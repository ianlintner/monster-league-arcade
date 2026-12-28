/**
 * Pure setup contract for a full hockey match: team picks, CPU tier and one or
 * two human players. Kept free of DOM/Phaser so it can be unit-tested and so
 * the page entry and the setup screen read exactly the same defaults.
 */
import { safeStorage, type FactionId, type SafeStorage } from '@monster-league/shared-core';
import type { CpuLevel, MatchConfig, TeamId } from '../sim/types';

export interface HockeySetup {
  home: FactionId;
  away: FactionId;
  /** Number of local human players. Two have a team each, one has home unless the page says else. */
  players: 1 | 2;
  cpu: CpuLevel;
}

export const FACTION_IDS: readonly FactionId[] = [
  'reapers',
  'deadskins',
  'nightstalkers',
  'ghouls',
];
export const CPU_IDS: readonly CpuLevel[] = ['easy', 'normal', 'nasty'];
export const DEFAULT_HOCKEY_SETUP: HockeySetup = {
  home: 'nightstalkers',
  away: 'ghouls',
  players: 1,
  cpu: 'easy',
};
export const HOCKEY_SETUP_STORAGE_KEY = 'monster-league:hockey-setup:v1';
/**
 * E2E seam, like football's: gameplay specs set it to boot straight into a match.
 * The page never sets it, so players always get the setup screen (with their last
 * choices filled in) and start with the keyboard on the rink.
 */
export const SKIP_HOCKEY_SETUP_KEY = 'mla.hockey.skipSetup';
/** Any of these in the URL describes a match, so it starts without the setup screen. */
export const SETUP_PARAMS = ['home', 'away', 'cpu', 'players', 'seed'];

function oneOf<T extends string>(value: unknown, options: readonly T[], fallback: T): T {
  return typeof value === 'string' && (options as readonly string[]).includes(value)
    ? (value as T)
    : fallback;
}

/** Never let an invalid save or URL turn into a broken match. */
export function normalizeHockeySetup(raw: unknown): HockeySetup {
  const data = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const home = oneOf(data.home, FACTION_IDS, DEFAULT_HOCKEY_SETUP.home);
  const away = oneOf(data.away, FACTION_IDS, DEFAULT_HOCKEY_SETUP.away);
  return {
    home,
    away: away === home ? FACTION_IDS.find((id) => id !== home)! : away,
    players: data.players === 2 ? 2 : 1,
    cpu: oneOf(data.cpu, CPU_IDS, DEFAULT_HOCKEY_SETUP.cpu),
  };
}

/** True when someone arriving at /hockey/ should see the setup screen. */
export function shouldShowHockeySetup(
  search: string,
  storage: Pick<SafeStorage, 'getItem'> = safeStorage,
): boolean {
  const params = new URLSearchParams(search);
  if (SETUP_PARAMS.some((key) => params.has(key))) return false;
  return storage.getItem(SKIP_HOCKEY_SETUP_KEY) !== '1';
}

export function loadHockeySetup(storage: Pick<SafeStorage, 'getItem'> = safeStorage): HockeySetup {
  const raw = storage.getItem(HOCKEY_SETUP_STORAGE_KEY);
  if (!raw) return DEFAULT_HOCKEY_SETUP;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || (parsed as { v?: unknown }).v !== 1) {
      return DEFAULT_HOCKEY_SETUP;
    }
    return normalizeHockeySetup(parsed);
  } catch {
    return DEFAULT_HOCKEY_SETUP;
  }
}

/** Remember what the player chose on the setup screen, and nothing else. */
export function saveHockeySetup(
  setup: HockeySetup,
  storage: Pick<SafeStorage, 'setItem'> = safeStorage,
): void {
  storage.setItem(HOCKEY_SETUP_STORAGE_KEY, JSON.stringify({ v: 1, ...setup }));
}

/** Convert the setup into the sim's match config. `solo` is the team of a single player. */
export function hockeyConfigFor(
  setup: HockeySetup,
  seed: number,
  solo: TeamId = 'home',
): MatchConfig {
  return {
    seed,
    periodSeconds: 60,
    periods: 3,
    homeFaction: setup.home,
    awayFaction: setup.away,
    humans: setup.players === 2 ? ['home', 'away'] : [solo],
    homeCpu: setup.cpu,
    awayCpu: setup.cpu,
  };
}
