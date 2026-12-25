/**
 * DOM setup screen shown before the football match boots (ML-LEAGUE tickets 2 & 6).
 *
 * The pure helpers at the top of this module keep the versioned save and the L2
 * bypass seam independent of the DOM, so both can be unit-tested. The interactive
 * screen is mounted only when the URL carries no setup parameter and the e2e
 * skip key is absent; an explicit `?mode=bowl` always opens the bowl setup.
 */
import {
  FACTIONS,
  InputManager,
  KEY_MAPS,
  type ArenaId,
  type FactionId,
} from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import {
  DEFAULT_SETUP,
  normalizeSetup,
  type MatchDifficulty,
  type MatchSetup,
} from '../scenes/matchSetup';
import {
  setupOptionButtons,
  setupOptionsFor,
  setupValueOf,
  type SetupMode,
  type SetupOptionRowId,
  type SetupRowId,
} from './setupTiles';

/** Last confirmed setup: `{ "v": 1, ...MatchSetup }`. */
export const SETUP_STORAGE_KEY = 'monster-league:setup:v1';
/** E2E seam: existing gameplay specs boot straight into the match. */
export const SKIP_SETUP_KEY = 'mla.football.skipSetup';

type ReadStorage = Pick<Storage, 'getItem'> | null;
type WriteStorage = Pick<Storage, 'getItem' | 'setItem'> | null;

/**
 * Bring the focused tile inside the scrolling option list without scrolling the
 * page. `focus({ preventScroll: true })` keeps the browser from jumping the
 * viewport, so the scroller must be moved explicitly.
 *
 * The target must be the tile itself, not its whole row: in a short landscape
 * frame a row is taller than the scroller, so aligning the row can leave the
 * selected tile completely outside the visible strip. When the target is taller
 * than the scroller, align its top edge so the first part stays on screen.
 */
export function revealRow(rows: HTMLElement | null, target: HTMLElement | null): void {
  if (!rows || !target) return;
  const rowsBox = rows.getBoundingClientRect();
  const targetBox = target.getBoundingClientRect();
  const top = targetBox.top - rowsBox.top + rows.scrollTop;
  const bottom = top + targetBox.height;
  const margin = 6;
  const maxScroll = Math.max(0, rows.scrollHeight - rows.clientHeight);
  const set = (value: number): void => {
    rows.scrollTop = Math.max(0, Math.min(maxScroll, value));
  };
  if (targetBox.height > rowsBox.height - 2 * margin) {
    // Taller than the window: keep its top visible, never push it above the fold.
    set(top - margin);
  } else if (top < rows.scrollTop + margin) {
    set(top - margin);
  } else if (bottom > rows.scrollTop + rows.clientHeight - margin) {
    set(bottom - rows.clientHeight + margin);
  }
}

/** Any setup param (including future Players/Difficulty/Mode rows) bypasses the screen. */
const SETUP_PARAMS = ['home', 'away', 'arena', 'players', 'difficulty', 'mode'];

export function shouldShowSetup(search: string, storage: ReadStorage): boolean {
  const params = new URLSearchParams(search);
  // L6: an explicit Monster Bowl entry (?mode=bowl) opens the bowl setup even
  // with the gameplay skip seam set (the e2e spec uses ?mode=bowl&quarter=10…).
  if (params.get('mode') === 'bowl') return true;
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

/** Keyboard rows; Monster Bowl hides away/arena/players at runtime (L6). */
const ROWS: readonly SetupRowId[] = [
  'home',
  'away',
  'arena',
  'players',
  'difficulty',
  // L6: the mode switch is pointer/KeyM-accessible but deliberately outside
  // the arrow-row order, keeping Exhibition's keyboard flow byte-identical.
  'mode',
  'kickoff',
];
const OPTION_ROWS: readonly SetupOptionRowId[] = [
  'mode',
  'home',
  'away',
  'arena',
  'players',
  'difficulty',
];

export interface SetupScreenOptions {
  host: HTMLElement;
  initial?: MatchSetup;
  /** L6: opening the bowl directly skips the Exhibition mode tile. */
  initialMode?: SetupMode;
  win?: Window;
  onKickoff: (setup: MatchSetup, mode: SetupMode) => void;
}

export interface SetupScreenHandle {
  element: HTMLElement;
  close: () => void;
}

/** Mount the pre-match screen (keyboard, gamepad, and pointer). */
export function mountSetupScreen(opts: SetupScreenOptions): SetupScreenHandle {
  const win = opts.win ?? window;
  const state: MatchSetup = normalizeSetup(opts.initial ?? DEFAULT_SETUP);
  let mode: SetupMode = opts.initialMode ?? 'exhibition';
  let row = 0;
  let raf = 0;
  let closed = false;

  // Rows are indices into ROWS so pointer and keyboard share one state.
  const visibleRows = (): SetupRowId[] => {
    if (mode === 'bowl') return ['home', 'difficulty', 'kickoff'];
    // 2P is CPU-free: arrow navigation skips the disabled Difficulty row.
    return mode === 'exhibition' && state.players === 2
      ? ['home', 'away', 'arena', 'players', 'kickoff']
      : ['home', 'away', 'arena', 'players', 'difficulty', 'kickoff'];
  };
  const isShown = (id: SetupRowId): boolean =>
    mode !== 'bowl' || (id !== 'away' && id !== 'arena' && id !== 'players');
  const goRow = (id: SetupRowId): void => {
    const nav = visibleRows();
    // 'mode' is pointer/KeyM-only and is not an arrow row. A clicked Mode tile
    // must leave the keyboard cursor on a real row (Home), not jump past it.
    row = nav.includes(id) ? ROWS.indexOf(id) : ROWS.indexOf(nav[0]!);
    render(true);
  };

  // The setup owns the frame while it is open: compact broadcast chrome and no
  // touch pad over the options. `close()` always restores the live-match state.
  win.document.body.classList.add('gsn-setup-open');

  const screen = el('section', 'gsn-setup');
  screen.dataset.testid = 'setup-screen';
  screen.setAttribute('role', 'dialog');
  screen.setAttribute('aria-label', 'Match setup');
  const head = el('header', 'gsn-setup__head');
  const legend = el('p', 'gsn-setup__legend');
  legend.append(
    el('span', undefined, 'W/S Row'),
    el('span', undefined, 'A/D Option'),
    el('span', undefined, 'J/Space Confirm'),
    el('span', undefined, 'M Mode'),
  );
  head.append(
    el('span', 'gsn-setup__brand', 'GSN 66.6'),
    el('h1', 'gsn-setup__title', 'MATCH SETUP'),
    legend,
  );
  screen.append(head);

  const rows = el('div', 'gsn-setup__rows');
  const tiles: Partial<Record<SetupRowId, HTMLButtonElement[]>> = {};
  const rowEls: Partial<Record<SetupRowId, HTMLElement>> = {};
  const kickoff = el('button', 'gsn-setup__kick');
  kickoff.type = 'button';
  kickoff.dataset.testid = 'setup-kickoff';
  kickoff.append(el('span', undefined, 'KICK OFF'), el('small', undefined, 'J / SPACE'));

  function makeRow(
    id: SetupOptionRowId,
    label: string,
    hint: string,
    options: HTMLButtonElement[],
  ): void {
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

  // L6: Exhibition keeps every row; Bowl asks only for faction + difficulty.
  const pick = (id: SetupOptionRowId, value: string): void => {
    if (id === 'mode') mode = value as SetupMode;
    else if (id === 'home') {
      state.home = value as FactionId;
      state.arena = FACTIONS.find((f) => f.id === value)?.homeArena ?? state.arena;
      if (state.away === value)
        state.away = DEFAULT_SETUP.away === value ? DEFAULT_SETUP.home : DEFAULT_SETUP.away;
    } else if (id === 'away') state.away = value as FactionId;
    else if (id === 'arena') state.arena = value as ArenaId;
    else if (id === 'players') state.players = value === '2' ? 2 : 1;
    else state.difficulty = value as MatchDifficulty;
    goRow(id);
  };

  makeRow('mode', 'MODE', 'M toggle · A/D pick', setupOptionButtons('mode', pick));
  makeRow('home', 'HOME FACTION', 'W/S row · A/D pick', setupOptionButtons('home', pick));
  makeRow('away', 'AWAY FACTION', 'W/S row · A/D pick', setupOptionButtons('away', pick));
  makeRow('arena', 'ARENA', 'W/S row · A/D pick', setupOptionButtons('arena', pick));
  makeRow('players', 'PLAYERS', 'W/S row · A/D pick', setupOptionButtons('players', pick));
  makeRow(
    'difficulty',
    'CPU DIFFICULTY',
    'W/S row · A/D pick',
    setupOptionButtons('difficulty', pick),
  );
  const kickRow = el('div', 'gsn-setup__row gsn-setup__row--action');
  kickRow.dataset.row = 'kickoff';
  kickRow.dataset.testid = 'row-kickoff';
  const warning = el('p', 'gsn-setup__warning', 'HOME AND AWAY MUST DIFFER');
  warning.dataset.testid = 'setup-warning';
  warning.hidden = true;
  kickRow.append(warning, kickoff);
  // The action sits outside the scrolling option list: Kick Off is always in
  // the frame, while the rows above it scroll inside the panel.
  screen.append(kickRow);
  rowEls.kickoff = kickRow;
  screen.append(rows);

  function render(focus = false, reveal = true): void {
    const active = ROWS[row]!;
    screen.dataset.activeRow = active;
    screen.dataset.mode = mode;
    screen.dataset.home = state.home;
    screen.dataset.away = state.away;
    screen.dataset.arena = state.arena;
    screen.dataset.players = String(state.players);
    screen.dataset.difficulty = state.difficulty;
    for (const id of OPTION_ROWS) {
      const shown = isShown(id);
      const rowEl = rowEls[id];
      if (rowEl) rowEl.hidden = !shown;
      // 2P is CPU-free in Exhibition; Monster Bowl is always 1P, so its
      // Difficulty tiles stay pickable even when a saved 2P setup was loaded.
      const disabled = id === 'difficulty' && mode === 'exhibition' && state.players === 2;
      for (const tile of tiles[id] ?? []) {
        const selected = tile.dataset.value === setupValueOf(id, state, mode);
        tile.setAttribute('aria-pressed', String(selected));
        tile.setAttribute('aria-disabled', String(disabled));
        tile.disabled = disabled;
        tile.classList.toggle('is-selected', selected);
      }
      rowEl?.classList.toggle('is-active', shown && id === active);
      rowEl?.classList.toggle('is-disabled', disabled);
    }
    rowEls.kickoff?.classList.toggle('is-active', active === 'kickoff');
    const conflict = mode === 'exhibition' && state.home === state.away;
    warning.hidden = !conflict;
    kickoff.disabled = conflict;
    kickoff.setAttribute('aria-disabled', String(conflict));
    if (focus) {
      const activeOption = active === 'kickoff' ? null : active;
      const tile = activeOption
        ? (tiles[activeOption] ?? []).find(
            (t) => t.dataset.value === setupValueOf(activeOption, state, mode),
          )
        : undefined;
      if (active === 'kickoff') kickoff.focus({ preventScroll: true });
      else tile?.focus({ preventScroll: true });
      // Reveal the focused tile itself: a row can be taller than the scroller
      // on a landscape phone, so aligning the row leaves the tile off screen.
      // Kick Off lives outside the scroller and needs no reveal.
      if (reveal && active !== 'kickoff') revealRow(rows, tile ?? null);
    }
  }

  /**
   * Size the panel from the frame it occupies, not from a device breakpoint.
   * The host's own top edge and the visible viewport define the budget, so a
   * 390x560 phone, a 750x260 landscape phone and a 1366x768 desktop each get
   * the same rule: header fixed, options scrolling, Kick Off always on screen.
   */
  const frame = (): void => {
    if (closed) return;
    const top = opts.host.getBoundingClientRect().top;
    const frameHeight =
      win.visualViewport?.height ?? win.document.documentElement.clientHeight ?? win.innerHeight;
    // 12px for the host's bottom margin and 12px of breathing room inside the frame.
    const height = Math.max(120, Math.floor(frameHeight - top - 24));
    opts.host.style.setProperty('--gsn-setup-frame-h', `${height}px`);
  };
  win.addEventListener('resize', frame);
  // Mobile URL bars and the on-screen keyboard can change the visible frame
  // without a window resize; visualViewport reports those changes directly.
  win.visualViewport?.addEventListener('resize', frame);

  function close(): void {
    if (closed) return;
    closed = true;
    win.removeEventListener('keydown', onKey, true);
    win.removeEventListener('resize', frame);
    win.visualViewport?.removeEventListener('resize', frame);
    win.cancelAnimationFrame(raf);
    win.document.body.classList.remove('gsn-setup-open');
    opts.host.style.removeProperty('--gsn-setup-frame-h');
    screen.remove();
  }

  function kickoffNow(): void {
    if (mode === 'exhibition' && state.home === state.away) {
      render(true);
      return;
    }
    close();
    opts.onKickoff({ ...state }, mode);
  }

  const moveRow = (delta: number): void => {
    const nav = visibleRows();
    const at = Math.max(0, nav.indexOf(ROWS[row]!));
    const next = nav[(at + delta + nav.length) % nav.length]!;
    row = ROWS.indexOf(next);
    render(true);
  };
  const cycle = (delta: number): void => {
    const id = ROWS[row]!;
    if (id === 'kickoff') return;
    const options = setupOptionsFor(id);
    const index = options.indexOf(setupValueOf(id, state, mode));
    const next = options[(index + delta + options.length) % options.length]!;
    pick(id, next);
  };
  const confirm = (): void => {
    if (ROWS[row] === 'kickoff') kickoffNow();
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
    if (event.code === 'KeyM' && !event.repeat) {
      event.preventDefault();
      event.stopImmediatePropagation();
      pick('mode', mode === 'bowl' ? 'exhibition' : 'bowl');
      return;
    }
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
  frame();
  // The compact-chrome rule changes the host's top edge after the class lands;
  // one frame later re-measure so the panel never spills below the viewport.
  win.requestAnimationFrame(frame);
  // Reveal the initially focused tile too: on a 60px-tall landscape scroller
  // the first tile can sit far below the visible strip until this runs.
  render(true);
  return { element: screen, close };
}
