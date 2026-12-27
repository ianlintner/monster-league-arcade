/**
 * bowlRun — persistent state for one Monster Bowl tournament run (decision L5).
 * Pure TypeScript: no DOM, no localStorage, no Phaser. The UI owns storage via
 * BOWL_RUN_STORAGE_KEY and the serializers below; MonsterBowl.ts stays a pure
 * four-team bracket machine and is reused without parallel rules code.
 */
import {
  FACTIONS,
  createPrng,
  getFaction,
  type ArenaId,
  type FactionId,
} from '@monster-league/shared-core';
import { isArenaId, isFactionId, type MatchDifficulty } from '../scenes/matchSetup';
import {
  championshipMatchup,
  createMonsterBowl,
  crownChampion,
  isComplete,
  recordSemifinal,
  tentMvp,
  type BracketSlotId,
  type BracketTeam,
  type MonsterBowl,
  type MvpAward,
} from './MonsterBowl';

export type BowlStage = 'semi' | 'final' | 'eliminated' | 'complete';
export type BowlArena = ArenaId | 'home';

export interface MvpTallyEntry {
  name: string;
  faction: FactionId;
  td: number;
  cas: number;
}
export type MvpTally = Record<string, MvpTallyEntry>;

export interface BowlMatchResult {
  slot: BracketSlotId;
  homeScore: number;
  awayScore: number;
}

export interface BowlRun {
  v: 1;
  seed: number;
  humanFaction: FactionId;
  arena: BowlArena;
  difficulty: MatchDifficulty;
  bowl: MonsterBowl;
  stage: BowlStage;
  results: BowlMatchResult[];
  mvpTally: MvpTally;
}

export interface BowlRunOptions {
  seed?: number;
  arena?: BowlArena;
  difficulty?: MatchDifficulty;
}

export interface NextHumanMatch {
  slot: BracketSlotId;
  home: FactionId;
  away: FactionId;
  arena: ArenaId;
}

export interface SimulatedScore {
  homeScore: number;
  awayScore: number;
}

/** Storage key owned by the UI ticket; exported here so there is one source. */
export const BOWL_RUN_STORAGE_KEY = 'monster-league:bowl:v1';
export const DEFAULT_BOWL_SEED = 1993;

const STAGES: readonly BowlStage[] = ['semi', 'final', 'eliminated', 'complete'];
const DIFFICULTIES: readonly MatchDifficulty[] = ['easy', 'normal', 'nasty'];
const SLOTS: readonly BracketSlotId[] = ['semi-1', 'semi-2', 'championship'];

function cleanSeed(seed: number | undefined): number {
  return typeof seed === 'number' && Number.isFinite(seed) ? Math.trunc(seed) : DEFAULT_BOWL_SEED;
}

function cleanScore(score: number): number {
  return Number.isFinite(score) ? Math.max(0, Math.floor(score)) : 0;
}

function isDifficulty(value: unknown): value is MatchDifficulty {
  return (DIFFICULTIES as readonly unknown[]).includes(value);
}

function factionOf(team: BracketTeam): FactionId {
  // BracketTeam.factionId is a plain string in MonsterBowl; every team we
  // create comes from shared-core, and loaded runs are validated by isBowlRun.
  return team.factionId as FactionId;
}

/** The human is seed 1 (home in semi-1); the other three are shuffled by seed. */
export function startBowlRun(humanFaction: FactionId, opts: BowlRunOptions = {}): BowlRun {
  const seed = cleanSeed(opts.seed);
  const rng = createPrng(seed);
  const others = FACTIONS.map((f) => f.id).filter((id) => id !== humanFaction);
  for (let i = others.length - 1; i > 0; i--) {
    const j = rng.int(0, i);
    const picked = others[j]!;
    others[j] = others[i]!;
    others[i] = picked;
  }
  const ordered = [humanFaction, ...others];
  return {
    v: 1,
    seed,
    humanFaction,
    arena: opts.arena === 'home' || isArenaId(opts.arena) ? opts.arena : 'home',
    difficulty: isDifficulty(opts.difficulty) ? opts.difficulty : 'normal',
    bowl: createMonsterBowl(
      ordered.map((faction, i) => ({ faction: getFaction(faction), seed: i + 1 })),
    ),
    stage: 'semi',
    results: [],
    mvpTally: {},
  };
}

function homeArenaFor(run: BowlRun, home: FactionId): ArenaId {
  return run.arena === 'home' ? getFaction(home).homeArena : run.arena;
}

/** The next match the human must play, or null on the eliminated/complete paths. */
export function nextHumanMatch(run: BowlRun): NextHumanMatch | null {
  let home: BracketTeam;
  let away: BracketTeam;
  let slot: BracketSlotId;
  if (run.stage === 'semi') {
    [home, away] = run.bowl.semifinals[0]!;
    slot = 'semi-1';
  } else if (run.stage === 'final') {
    const matchup = championshipMatchup(run.bowl);
    if (!matchup) return null;
    [home, away] = matchup;
    slot = 'championship';
  } else {
    return null;
  }
  const homeId = factionOf(home);
  return { slot, home: homeId, away: factionOf(away), arena: homeArenaFor(run, homeId) };
}

function hashTeam(team: BracketTeam): number {
  let hash = Math.imul(team.seed + 1, 0x45d9f3b);
  for (const char of team.factionId) hash = Math.imul(hash ^ char.charCodeAt(0), 0x45d9f3b);
  return hash >>> 0;
}

function offenseRating(faction: ReturnType<typeof getFaction>): number {
  const { speed, power, passing } = faction.stats;
  return speed * 0.3 + passing * 0.3 + power * 0.4;
}

/**
 * Deterministic CPU-vs-CPU result. Each team gets 9-12 drives; the chance a
 * drive scores is weighted by its offense against the opponent's defense, and
 * scores are built from football values (7 for a TD, 3 for a field goal).
 * Distinct matchups use distinct seeded streams, so the same run always replays.
 */
export function simulateCpuMatch(
  home: BracketTeam,
  away: BracketTeam,
  seed: number,
): SimulatedScore {
  const homeTeam = getFaction(factionOf(home));
  const awayTeam = getFaction(factionOf(away));
  const stream = (cleanSeed(seed) ^ hashTeam(home) ^ Math.imul(hashTeam(away), 0x85ebca6b)) >>> 0;
  const rng = createPrng(stream);
  const drives = rng.int(9, 12);
  let homeScore = 0;
  let awayScore = 0;
  for (let i = 0; i < drives; i++) {
    const homeChance = Math.min(
      0.62,
      Math.max(0.12, 0.31 + (offenseRating(homeTeam) - awayTeam.stats.defense) * 0.035),
    );
    const awayChance = Math.min(
      0.62,
      Math.max(0.12, 0.28 + (offenseRating(awayTeam) - homeTeam.stats.defense) * 0.035),
    );
    if (rng.chance(homeChance)) homeScore += rng.chance(0.72) ? 7 : 3;
    if (rng.chance(awayChance)) awayScore += rng.chance(0.72) ? 7 : 3;
  }
  return { homeScore, awayScore };
}

function mergeTally(target: MvpTally, source: MvpTally): void {
  for (const [key, entry] of Object.entries(source)) {
    if (!entry || typeof entry.name !== 'string' || !isFactionId(entry.faction)) continue;
    const td = cleanScore(entry.td);
    const cas = cleanScore(entry.cas);
    const current = target[key];
    if (current) {
      current.td += td;
      current.cas += cas;
    } else {
      target[key] = { name: entry.name, faction: entry.faction, td, cas };
    }
  }
}

function chooseMvp(run: BowlRun): MvpAward {
  const championId = factionOf(run.bowl.champion ?? run.bowl.teams[0]!);
  const ranked = Object.entries(run.mvpTally)
    .map(([key, entry]) => ({ key, entry, points: entry.td * 6 + entry.cas * 2 }))
    .sort(
      (a, b) =>
        b.points - a.points ||
        Number(b.entry.faction === championId) - Number(a.entry.faction === championId) ||
        a.entry.name.localeCompare(b.entry.name) ||
        a.key.localeCompare(b.key),
    );
  const best = ranked[0];
  if (best)
    return { playerName: best.entry.name, factionId: best.entry.faction, stat: best.points };
  const fallback = getFaction(championId).stars[0]?.name ?? `${championId} MVP`;
  return { playerName: fallback, factionId: championId, stat: 0 };
}

function completeRun(run: BowlRun): void {
  if (!isComplete(run.bowl)) return;
  run.stage = 'complete';
  tentMvp(run.bowl, chooseMvp(run));
}

/** Feed a match's score and per-player tally into the run; ties favour the human (home). */
export function recordHumanResult(
  run: BowlRun,
  homeScore: number,
  awayScore: number,
  tally: MvpTally = {},
): BowlRun {
  if (!nextHumanMatch(run)) return run;
  const home = cleanScore(homeScore);
  const away = cleanScore(awayScore);
  mergeTally(run.mvpTally, tally);
  if (run.stage === 'semi') {
    recordSemifinal(run.bowl, 'semi-1', home, away);
    run.results.push({ slot: 'semi-1', homeScore: home, awayScore: away });
    const [cpuHome, cpuAway] = run.bowl.semifinals[1]!;
    const sim = simulateCpuMatch(cpuHome, cpuAway, run.seed);
    recordSemifinal(run.bowl, 'semi-2', sim.homeScore, sim.awayScore);
    run.results.push({ slot: 'semi-2', ...sim });
    run.stage = away > home ? 'eliminated' : 'final';
  } else {
    crownChampion(run.bowl, home, away);
    run.results.push({ slot: 'championship', homeScore: home, awayScore: away });
    completeRun(run);
  }
  return run;
}

/** After elimination, simulate the final so the bracket still crowns a champion. */
export function simulateRemaining(run: BowlRun): BowlRun {
  if (run.stage !== 'eliminated') return run;
  const matchup = championshipMatchup(run.bowl);
  if (!matchup) return run;
  const sim = simulateCpuMatch(matchup[0], matchup[1], run.seed);
  crownChampion(run.bowl, sim.homeScore, sim.awayScore);
  run.results.push({ slot: 'championship', ...sim });
  completeRun(run);
  return run;
}

/**
 * `lastResult` (PlayResult) records the scoring team and each casualty's
 * *victim*, never the carrier or tackler by name. Approximate the Hole of Flame
 * tally by crediting a star of the scoring team (WR/TE on passes, RB on runs)
 * and a defensive star of the opposing team for each casualty inflicted.
 * `factions` maps this match's home/away ids so keys stay stable across the run.
 */
export interface TallySnapResult {
  touchdown: boolean;
  scoringTeam: 'home' | 'away' | null;
  kind: string;
  casualties: readonly { team: 'home' | 'away' }[];
}

export function tallySnap(
  tally: MvpTally,
  result: TallySnapResult,
  factions: { home: FactionId; away: FactionId },
): MvpTally {
  const next: MvpTally = { ...tally };
  const credit = (faction: FactionId, positions: readonly string[], stat: 'td' | 'cas'): void => {
    const roster = getFaction(faction).stars;
    const star =
      positions.map((position) => roster.find((s) => s.position === position)).find(Boolean) ??
      roster[0];
    if (!star) return;
    const key = tallyKey({ faction, name: star.name });
    const entry = next[key] ?? { name: star.name, faction, td: 0, cas: 0 };
    next[key] = { ...entry, [stat]: entry[stat] + 1 };
  };
  if (result.touchdown && result.scoringTeam) {
    const passing = result.kind.includes('PASS');
    credit(factions[result.scoringTeam], passing ? ['WR', 'TE', 'QB'] : ['RB', 'QB'], 'td');
  }
  for (const casualty of result.casualties ?? []) {
    credit(casualty.team === 'home' ? factions.away : factions.home, ['DL', 'LB', 'DB'], 'cas');
  }
  return next;
}

export function serializeBowlRun(run: BowlRun): string {
  return JSON.stringify({ ...run, v: 1 });
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function isTeam(value: unknown): value is BracketTeam {
  return (
    isRecord(value) &&
    isFactionId(value.factionId) &&
    typeof value.name === 'string' &&
    typeof value.crestColor === 'string' &&
    typeof value.seed === 'number' &&
    Number.isInteger(value.seed)
  );
}

function isBowl(value: unknown): value is MonsterBowl {
  if (!isRecord(value)) return false;
  if (!Array.isArray(value.teams) || value.teams.length !== 4 || !value.teams.every(isTeam))
    return false;
  if (!Array.isArray(value.semifinals) || value.semifinals.length !== 2) return false;
  if (
    !value.semifinals.every(
      (pair) => Array.isArray(pair) && pair.length === 2 && pair.every(isTeam),
    )
  ) {
    return false;
  }
  if (!isRecord(value.winners)) return false;
  for (const slot of SLOTS) {
    const winner = value.winners[slot];
    if (winner !== undefined && !isTeam(winner)) return false;
  }
  if (value.champion !== null && !isTeam(value.champion)) return false;
  if (value.runnerUp !== null && !isTeam(value.runnerUp)) return false;
  const mvp = value.mvp;
  if (
    mvp !== null &&
    !(
      isRecord(mvp) &&
      typeof mvp.playerName === 'string' &&
      isFactionId(mvp.factionId) &&
      isCount(mvp.stat)
    )
  ) {
    return false;
  }
  return typeof value.ceremonyTriggered === 'boolean';
}

function isResult(value: unknown): value is BowlMatchResult {
  return (
    isRecord(value) &&
    (SLOTS as readonly unknown[]).includes(value.slot) &&
    isCount(value.homeScore) &&
    isCount(value.awayScore)
  );
}

function isTallyEntry(value: unknown): value is MvpTallyEntry {
  return (
    isRecord(value) &&
    typeof value.name === 'string' &&
    isFactionId(value.faction) &&
    isCount(value.td) &&
    isCount(value.cas)
  );
}

const RETIRED_STAR_NAMES: readonly [RegExp, string][] = [
  [/\blombardi\b/i, 'McSlab'],
  [/\bfitzgerald\b/i, 'Fracturo'],
];

/** Refresh a retired visible name, preserving the rest of the saved string. */
function currentName(oldName: string): string {
  return RETIRED_STAR_NAMES.reduce(
    (name, [pattern, replacement]) => name.replace(pattern, replacement),
    oldName,
  );
}

/** The canonical MVP tally key: one entry per faction and star. */
function tallyKey(entry: Pick<MvpTallyEntry, 'faction' | 'name'>): string {
  return `${entry.faction}:${entry.name}`;
}

/**
 * A tally entry loaded from storage before the rename may carry a retired star
 * name. Re-key it to the canonical `${faction}:${name}` so points are never
 * split across two keys, and refuse anything a malformed save could smuggle in:
 * a key that does not match the entry's own identity (could keep a stale star
 * name), or counters whose sum would no longer be a valid non-negative integer.
 * `null` means "not representable" — the caller starts a fresh run.
 */
function canonicalizeTally(tally: MvpTally): MvpTally | null {
  const merged: MvpTally = {};
  for (const [key, entry] of Object.entries(tally)) {
    if (key !== tallyKey(entry)) return null;
    const name = currentName(entry.name);
    const canonicalKey = tallyKey({ faction: entry.faction, name });
    const existing = merged[canonicalKey];
    if (existing) {
      const td = existing.td + entry.td;
      const cas = existing.cas + entry.cas;
      if (!Number.isSafeInteger(td) || !Number.isSafeInteger(cas)) return null;
      existing.td = td;
      existing.cas = cas;
    } else {
      merged[canonicalKey] = { name, faction: entry.faction, td: entry.td, cas: entry.cas };
    }
  }
  return merged;
}

/**
 * Older saves stored the franchise name as it was when the run began. Faction
 * ids are stable, so refresh the displayed names from the canonical registry:
 * a saved run keeps its bracket and stats but never shows a retired name.
 */
function refreshNames(run: BowlRun): BowlRun | null {
  const tally = canonicalizeTally(run.mvpTally);
  if (!tally) return null;
  const team = (t: BracketTeam): BracketTeam => ({
    ...t,
    name: getFaction(factionOf(t)).name,
  });
  const bowl = run.bowl;
  bowl.teams = bowl.teams.map(team);
  bowl.semifinals = bowl.semifinals.map((pair) => pair.map(team) as [BracketTeam, BracketTeam]);
  for (const slot of SLOTS) {
    const winner = bowl.winners[slot];
    if (winner) bowl.winners[slot] = team(winner);
  }
  bowl.champion = bowl.champion ? team(bowl.champion) : null;
  bowl.runnerUp = bowl.runnerUp ? team(bowl.runnerUp) : null;
  if (bowl.mvp) bowl.mvp.playerName = currentName(bowl.mvp.playerName);
  run.mvpTally = tally;
  return run;
}

/** Any unknown version, bad JSON or shape mismatch starts a fresh run (never throws). */
export function loadBowlRun(raw: string | null | undefined): BowlRun | null {
  if (typeof raw !== 'string') return null;
  try {
    const value: unknown = JSON.parse(raw);
    if (!isRecord(value)) return null;
    if (
      value.v !== 1 ||
      typeof value.seed !== 'number' ||
      !Number.isFinite(value.seed) ||
      !isFactionId(value.humanFaction) ||
      !(value.arena === 'home' || isArenaId(value.arena)) ||
      !isDifficulty(value.difficulty) ||
      !(STAGES as readonly unknown[]).includes(value.stage) ||
      !isBowl(value.bowl) ||
      !Array.isArray(value.results) ||
      !value.results.every(isResult) ||
      !isRecord(value.mvpTally) ||
      !Object.values(value.mvpTally).every(isTallyEntry)
    ) {
      return null;
    }
    const run = value as unknown as BowlRun;
    const wonSemi = run.bowl.winners['semi-1'] !== undefined;
    if (wonSemi !== (run.stage !== 'semi')) return null;
    if (run.stage === 'complete' && (!run.bowl.champion || !run.bowl.ceremonyTriggered))
      return null;
    return refreshNames(run);
  } catch {
    return null;
  }
}
