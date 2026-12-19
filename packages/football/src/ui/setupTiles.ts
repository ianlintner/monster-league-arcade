/**
 * setupTiles — shared option tile / stat strip builders for the pre-match
 * setup screen (ML-LEAGUE L2). Extracted so setupScreen.ts stays under the
 * ARCHITECTURE.md ~400-line ceiling as the Players row lands.
 */
import { ARENAS, FACTIONS, assetUrl } from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import { toSimFaction, type MatchDifficulty, type MatchSetup } from '../scenes/matchSetup';
import { FACTION_SHEET } from '../scenes/spriteRenderer';

/** L6: exhibition stays byte-identical; Monster Bowl is 1P and picks only your faction. */
export type SetupMode = 'exhibition' | 'bowl';
export const MODE_OPTIONS: readonly { id: SetupMode; name: string; detail: string }[] = [
  { id: 'exhibition', name: 'Exhibition', detail: 'One match · choose both teams' },
  { id: 'bowl', name: 'Monster Bowl', detail: '4-team bracket · you vs the field' },
];

export const DIFFICULTIES: readonly { id: MatchDifficulty; name: string; detail: string }[] = [
  { id: 'easy', name: 'Easy', detail: 'No nasties · slower pursuit' },
  { id: 'normal', name: 'Normal', detail: 'Balanced · classic arcade' },
  { id: 'nasty', name: 'Nasty', detail: 'Full nasties · fast pursuit' },
];

export const PLAYER_OPTIONS: readonly { id: '1' | '2'; name: string; detail: string }[] = [
  { id: '1', name: '1P vs CPU', detail: 'Classic · CPU owns the away team' },
  { id: '2', name: '2P hot-seat', detail: 'P1 home · P2 away · CPU off' },
];

export function statDetail(
  species: string,
  stats: { speed: number; power: number; passing: number; defense: number },
): HTMLElement {
  const wrap = el('span', 'gsn-setup__tile-stats');
  wrap.append(el('span', 'gsn-setup__species', species));
  for (const [key, value] of Object.entries(stats)) {
    // Compact numeric strip: 2x2 micro-grid, no 60px of vertical bars.
    wrap.append(el('span', 'gsn-setup__stat', `${key.slice(0, 3).toUpperCase()} ${value}/10`));
  }
  return wrap;
}

export function optionTile(
  testId: string,
  value: string,
  name: string,
  image: string | null,
  detail: HTMLElement,
  onPick: () => void,
): HTMLButtonElement {
  const tile = el('button', 'gsn-setup__tile');
  tile.type = 'button';
  tile.dataset.value = value;
  tile.dataset.testid = testId;
  if (image !== null) {
    const icon = el('img');
    icon.src = image;
    icon.alt = '';
    icon.decoding = 'async';
    tile.append(icon);
  }
  tile.append(el('span', 'gsn-setup__tile-name', name), detail);
  tile.addEventListener('click', onPick);
  return tile;
}

/** Row ids shared by the keyboard state machine and the option helpers. */
export type SetupRowId = 'mode' | 'home' | 'away' | 'arena' | 'players' | 'difficulty' | 'kickoff';
export type SetupOptionRowId = Exclude<SetupRowId, 'kickoff'>;

/** The value a row highlights, given the setup and the L6 mode switch. */
export function setupValueOf(id: SetupOptionRowId, state: MatchSetup, mode: SetupMode): string {
  if (id === 'mode') return mode;
  if (id === 'home') return state.home;
  if (id === 'away') return state.away;
  if (id === 'arena') return state.arena;
  if (id === 'players') return String(state.players);
  return state.difficulty;
}

/** The ids cycled by A/D on a row. */
export function setupOptionsFor(id: SetupOptionRowId): string[] {
  if (id === 'mode') return MODE_OPTIONS.map((option) => option.id);
  if (id === 'arena') return ARENAS.map((arena) => arena.id);
  if (id === 'difficulty') return DIFFICULTIES.map((diff) => diff.id);
  if (id === 'players') return PLAYER_OPTIONS.map((option) => option.id);
  return FACTIONS.map((faction) => faction.id);
}

/** All tiles for one row, kept here so setupScreen.ts stays under ~400 lines. */
export function setupOptionButtons(
  id: SetupOptionRowId,
  onPick: (id: SetupOptionRowId, value: string) => void,
): HTMLButtonElement[] {
  if (id === 'mode')
    return MODE_OPTIONS.map((option) =>
      optionTile(
        `option-mode-${option.id}`,
        option.id,
        option.name,
        null,
        el('span', 'gsn-setup__tile-stats', option.detail),
        () => onPick(id, option.id),
      ),
    );
  if (id === 'home' || id === 'away')
    return FACTIONS.map((faction) =>
      optionTile(
        `option-${id}-${faction.id}`,
        faction.id,
        faction.name,
        assetUrl(`assets/sprites/crest_${FACTION_SHEET[toSimFaction(faction.id)]}.png`),
        statDetail(faction.species, faction.stats),
        () => onPick(id, faction.id),
      ),
    );
  if (id === 'arena')
    return ARENAS.map((arena) =>
      optionTile(
        `option-arena-${arena.id}`,
        arena.id,
        arena.name,
        assetUrl(`assets/arenas/${arena.id.replaceAll('-', '_')}_turf.png`),
        el('span', 'gsn-setup__tile-stats', arena.hazards.join(' · ')),
        () => onPick(id, arena.id),
      ),
    );
  if (id === 'players')
    return PLAYER_OPTIONS.map((option) =>
      optionTile(
        `option-players-${option.id}`,
        option.id,
        option.name,
        null,
        el('span', 'gsn-setup__tile-stats', option.detail),
        () => onPick(id, option.id),
      ),
    );
  return DIFFICULTIES.map((diff) =>
    optionTile(
      `option-difficulty-${diff.id}`,
      diff.id,
      diff.name,
      null,
      el('span', 'gsn-setup__tile-stats', diff.detail),
      () => onPick(id, diff.id),
    ),
  );
}
