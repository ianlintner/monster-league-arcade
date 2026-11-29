/**
 * DOM setup screen shown before the football match boots (ML-LEAGUE ticket 2).
 *
 * The pure helpers at the top of this module keep the versioned save and the L2
 * bypass seam independent of the DOM, so both can be unit-tested. The interactive
 * screen is mounted only when the URL carries no setup parameter and the e2e
 * skip key is absent.
 */
import {
  ARENAS,
  FACTIONS,
  InputManager,
  KEY_MAPS,
  assetUrl,
  type ArenaId,
  type FactionId,
} from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import {
  DEFAULT_SETUP,
  normalizeSetup,
  toSimFaction,
  type MatchDifficulty,
  type MatchSetup,
} from '../scenes/matchSetup';
import { FACTION_SHEET } from '../scenes/spriteRenderer';
import { optionTile, PLAYER_OPTIONS, statDetail } from './setupTiles';

/** Last confirmed setup: `{ "v": 1, ...MatchSetup }`. */
export const SETUP_STORAGE_KEY = 'monster-league:setup:v1';
/** E2E seam: existing gameplay specs boot straight into the match. */
export const SKIP_SETUP_KEY = 'mla.football.skipSetup';

type ReadStorage = Pick<Storage, 'getItem'> | null;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'> | null;

/** Any setup param (including future Players/Difficulty/Mode rows) bypasses the screen. */
const SETUP_PARAMS = ['home', 'away', 'arena', 'players', 'difficulty', 'mode'];

export function shouldShowSetup(search: string, storage: ReadStorage): boolean {
  const params = new URLSearchParams(search);
  if (SETUP_PARAMS.some((key) => params.has(key))) return false;
  try {
    if (storage?.getItem(SKIP_SETUP_KEY) === '1') return false;
  } catch {
    /* private mode: fall through to the screen */
  }
  return true;
}

/** Read a versioned setup; invalid JSON or an unknown version never throws. */
export function loadSavedSetup(storage: ReadStorage): MatchSetup | null {
  let raw: string | null = null;
  try {
    raw = storage?.getItem(SETUP_STORAGE_KEY) ?? null;
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || (parsed as { v?: unknown }).v !== 1) return null;
    return normalizeSetup(parsed as Record<string, unknown>);
  } catch {
    return null;
  }
}

/** Persist the confirmed setup; storage failures (private mode) are non-fatal. */
export function saveSetup(setup: MatchSetup, storage: WriteStorage): void {
  try {
    storage?.setItem(SETUP_STORAGE_KEY, JSON.stringify({ v: 1, ...setup }));
  } catch {
    /* private mode: the match still starts */
  }
}

type RowId = 'home' | 'away' | 'arena' | 'players' | 'difficulty' | 'kickoff';
const ROWS: readonly RowId[] = ['home', 'away', 'arena', 'players', 'difficulty', 'kickoff'];
const OPTION_ROWS: readonly Exclude<RowId, 'kickoff'>[] = [
  'home',
  'away',
  'arena',
  'players',
  'difficulty',
];
const DIFFICULTIES: readonly { id: MatchDifficulty; name: string; detail: string }[] = [
  { id: 'easy', name: 'Easy', detail: 'No nasties · slower pursuit' },
  { id: 'normal', name: 'Normal', detail: 'Balanced · classic arcade' },
  { id: 'nasty', name: 'Nasty', detail: 'Full nasties · fast pursuit' },
];

export interface SetupScreenOptions {
  host: HTMLElement;
  initial?: MatchSetup;
  win?: Window;
  onKickoff: (setup: MatchSetup) => void;
}

export interface SetupScreenHandle {
  element: HTMLElement;
  close: () => void;
}

/** Mount the pre-match screen (keyboard, gamepad, and pointer). */
export function mountSetupScreen(opts: SetupScreenOptions): SetupScreenHandle {
  const win = opts.win ?? window;
  const state: MatchSetup = normalizeSetup(opts.initial ?? DEFAULT_SETUP);
  let row = 0;
  let raf = 0;
  let closed = false;

  const screen = el('section', 'gsn-setup');
  screen.dataset.testid = 'setup-screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Match setup');
  const head = el('header', 'gsn-setup__head');
  head.append(
    el('span', 'gsn-setup__brand', 'GSN 66.6'),
    el('h1', 'gsn-setup__title', 'MATCH SETUP'),
    el(
      'p',
      'gsn-setup__intro',
      'Choose your monsters. Choose your turf. Then let the carnage begin.',
    ),
  );
  screen.append(head);

  const rows = el('div', 'gsn-setup__rows');
  const tiles: Partial<Record<RowId, HTMLButtonElement[]>> = {};
  const rowEls: Partial<Record<RowId, HTMLElement>> = {};
  const kickoff = el('button', 'gsn-setup__kick');
  kickoff.type = 'button';
  kickoff.dataset.testid = 'setup-kickoff';
  kickoff.append(el('span', undefined, 'KICK OFF'), el('small', undefined, 'J / SPACE'));

  function makeRow(id: RowId, label: string, hint: string, options: HTMLButtonElement[]): void {
    const rowEl = el('div', 'gsn-setup__row');
    rowEl.dataset.row = id;
    rowEl.dataset.testid = `row-${id}`;
    const caption = el('div', 'gsn-setup__label');
    caption.append(el('span', undefined, label), el('small', undefined, hint));
    const optionsEl = el(
      'div',
      options.length === 3 ? 'gsn-setup__options gsn-setup__options--3' : 'gsn-setup__options',
    );
    optionsEl.append(...options);
    rowEl.append(caption, optionsEl);
    rows.append(rowEl);
    tiles[id] = options;
    rowEls[id] = rowEl;
  }

  const factionOptions = (side: 'home' | 'away'): HTMLButtonElement[] =>
    FACTIONS.map((faction) => {
      const sheet = FACTION_SHEET[toSimFaction(faction.id)];
      return optionTile(
        `option-${side}-${faction.id}`,
        faction.id,
        faction.name,
        assetUrl(`assets/sprites/crest_${sheet}.png`),
        statDetail(faction.species, faction.stats),
        () => {
          if (side === 'home') {
            state.home = faction.id;
            state.arena = faction.homeArena;
            if (state.away === faction.id)
              state.away =
                DEFAULT_SETUP.away === faction.id ? DEFAULT_SETUP.home : DEFAULT_SETUP.away;
          } else {
            state.away = faction.id;
          }
          row = side === 'home' ? 0 : 1;
          render(true);
        },
      );
    });

  makeRow('home', 'HOME FACTION', 'A / D to change', factionOptions('home'));
  makeRow('away', 'AWAY FACTION', 'A / D to change', factionOptions('away'));
  makeRow(
    'arena',
    'ARENA',
    'A / D to change',
    ARENAS.map((arena) =>
      optionTile(
        `option-arena-${arena.id}`,
        arena.id,
        arena.name,
        assetUrl(`assets/arenas/${arena.id.replaceAll('-', '_')}_turf.png`),
        el('span', 'gsn-setup__tile-stats', arena.hazards.join(' · ')),
        () => {
          state.arena = arena.id;
          row = 2;
          render(true);
        },
      ),
    ),
  );
  // 2P decides the away controller; the Difficulty row below becomes inert.
  makeRow(
    'players',
    'PLAYERS',
    'A / D to change',
    PLAYER_OPTIONS.map((option) =>
      optionTile(
        `option-players-${option.id}`,
        option.id,
        option.name,
        null,
        el('span', 'gsn-setup__tile-stats', option.detail),
        () => {
          state.players = option.id === '2' ? 2 : 1;
          row = 3;
          render(true);
        },
      ),
    ),
  );
  makeRow(
    'difficulty',
    'CPU DIFFICULTY',
    'A / D to change',
    DIFFICULTIES.map((diff) =>
      optionTile(
        `option-difficulty-${diff.id}`,
        diff.id,
        diff.name,
        null,
        el('span', 'gsn-setup__tile-stats', diff.detail),
        () => {
          state.difficulty = diff.id;
          row = 4;
          render(true);
        },
      ),
    ),
  );
  const kickRow = el('div', 'gsn-setup__row gsn-setup__row--action');
  kickRow.dataset.row = 'kickoff';
  kickRow.dataset.testid = 'row-kickoff';
  kickRow.append(kickoff);
  rows.append(kickRow);
  rowEls.kickoff = kickRow;
  screen.append(rows);
  const warning = el('p', 'gsn-setup__warning', 'HOME AND AWAY MUST DIFFER');
  warning.dataset.testid = 'setup-warning';
  warning.hidden = true;
  screen.append(
    warning,
    el('footer', 'gsn-setup__foot', 'W/S row · A/D option · J/SPACE confirm · K back · or tap'),
  );

  const valueOf = (id: RowId): string =>
    id === 'home'
      ? state.home
      : id === 'away'
        ? state.away
        : id === 'arena'
          ? state.arena
          : id === 'players'
            ? String(state.players)
            : state.difficulty;
  const optionsFor = (id: RowId): string[] =>
    id === 'arena'
      ? ARENAS.map((a) => a.id)
      : id === 'difficulty'
        ? DIFFICULTIES.map((d) => d.id)
        : id === 'players'
          ? PLAYER_OPTIONS.map((p) => p.id)
          : FACTIONS.map((f) => f.id);

  function render(focus = false): void {
    const active = ROWS[row]!;
    screen.dataset.activeRow = active;
    screen.dataset.home = state.home;
    screen.dataset.away = state.away;
    screen.dataset.arena = state.arena;
    screen.dataset.players = String(state.players);
    screen.dataset.difficulty = state.difficulty;
    for (const id of OPTION_ROWS) {
      // 2P is CPU-free: the Difficulty tiles stay visible but cannot be picked.
      const disabled = id === 'difficulty' && state.players === 2;
      for (const tile of tiles[id] ?? []) {
        const selected = tile.dataset.value === valueOf(id);
        tile.setAttribute('aria-pressed', String(selected));
        tile.setAttribute('aria-disabled', String(disabled));
        tile.disabled = disabled;
        tile.classList.toggle('is-selected', selected);
      }
      rowEls[id]?.classList.toggle('is-active', id === active);
      rowEls[id]?.classList.toggle('is-disabled', disabled);
    }
    rowEls.kickoff?.classList.toggle('is-active', active === 'kickoff');
    const conflict = state.home === state.away;
    warning.hidden = !conflict;
    kickoff.disabled = conflict;
    kickoff.setAttribute('aria-disabled', String(conflict));
    if (focus) {
      const tile = (tiles[active] ?? []).find((t) => t.dataset.value === valueOf(active));
      if (active === 'kickoff') kickoff.focus({ preventScroll: true });
      else tile?.focus({ preventScroll: true });
    }
  }

  function close(): void {
    if (closed) return;
    closed = true;
    win.removeEventListener('keydown', onKey, true);
    win.cancelAnimationFrame(raf);
    screen.remove();
  }

  function kickoffNow(): void {
    if (state.home === state.away) {
      render(true);
      return;
    }
    close();
    opts.onKickoff({ ...state });
  }

  const moveRow = (delta: number): void => {
    // 2P skips the disabled Difficulty row entirely in keyboard navigation.
    const nav = ROWS.filter((id) => id !== 'difficulty' || state.players === 1);
    const at = Math.max(0, nav.indexOf(ROWS[row]!));
    row = ROWS.indexOf(nav[(at + delta + nav.length) % nav.length]!);
    render(true);
  };
  const cycle = (delta: number): void => {
    const id = ROWS[row]!;
    if (id === 'kickoff') return;
    const options = optionsFor(id);
    const index = options.indexOf(valueOf(id));
    const next = options[(index + delta + options.length) % options.length]!;
    if (id === 'arena') state.arena = next as ArenaId;
    else if (id === 'difficulty') state.difficulty = next as MatchDifficulty;
    else if (id === 'players') state.players = next === '2' ? 2 : 1;
    else if (id === 'home') {
      state.home = next as FactionId;
      state.arena = FACTIONS.find((f) => f.id === next)?.homeArena ?? state.arena;
      if (state.away === next) {
        state.away = DEFAULT_SETUP.away === next ? DEFAULT_SETUP.home : DEFAULT_SETUP.away;
      }
    } else state.away = next as FactionId;
    render(true);
  };
  const confirm = (): void => {
    if (row === ROWS.length - 1) kickoffNow();
    else moveRow(1);
  };
  const back = (): void => {
    if (row > 0) moveRow(-1);
  };

  const map = KEY_MAPS[0];
  const actions: Array<[string[], () => void]> = [
    [map.up, () => moveRow(-1)],
    [map.down, () => moveRow(1)],
    [map.left, () => cycle(-1)],
    [map.right, () => cycle(1)],
    [map.A, confirm],
    [map.B, back],
  ];
  function onKey(event: KeyboardEvent): void {
    const action = actions.find(([codes]) => codes.includes(event.code));
    if (!action || event.repeat) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action[1]();
  }
  win.addEventListener('keydown', onKey, true);
  kickoff.addEventListener('click', kickoffNow);

  // Gamepad only: the keyboard is handled above so its listener can own the
  // capture phase and keep gameplay keys from leaking into the setup.
  const pad = new InputManager();
  let previousX = 0;
  let previousY = 0;
  const tick = (): void => {
    if (closed) return;
    const snap = pad.poll(0);
    if (snap.y < 0 && previousY >= 0) moveRow(-1);
    else if (snap.y > 0 && previousY <= 0) moveRow(1);
    else if (snap.x < 0 && previousX >= 0) cycle(-1);
    else if (snap.x > 0 && previousX <= 0) cycle(1);
    if (snap.pressed.A) confirm();
    if (snap.pressed.B) back();
    previousX = snap.x;
    previousY = snap.y;
    raf = win.requestAnimationFrame(tick);
  };
  raf = win.requestAnimationFrame(tick);

  opts.host.replaceChildren(screen);
  render(true);
  return { element: screen, close };
}
