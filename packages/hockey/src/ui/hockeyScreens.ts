/**
 * One DOM overlay host drives hockey's four screens: match setup, How to Play,
 * pause and results. No Phaser state lives here; every button calls back into
 * the page entry, which owns the match lifecycle.
 *
 * Every screen works the same three ways: keyboard (WASD or arrows move,
 * J/Space/Enter choose, Escape goes back), gamepad (stick or d-pad, A, B) and
 * pointer/tap. While a screen is open the rest of the page is inert.
 */
import { FACTIONS, InputManager, KEY_MAPS, type FactionId } from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import type { TeamId } from '../sim/types';
import { howToList, resultCard, type HockeyResult } from './hockeyPanels';
import { CPU_IDS, FACTION_IDS, normalizeHockeySetup, type HockeySetup } from './hockeySetup';

export type { HockeyResult };
export type HockeyOverlayKind = 'setup' | 'howto' | 'pause' | 'results';

export interface HockeyOverlayOptions {
  host: HTMLElement;
  win?: Window;
  /** Milliseconds; injectable for tests. */
  now?: () => number;
  initial?: HockeySetup;
  /** The team of a single player, the "you" of these screens: home unless the page says else. */
  solo?: TeamId;
  onFaceoff: (setup: HockeySetup) => void;
  onResume?: () => void;
  onRestart?: () => void;
  onBack?: () => void;
}

export interface HockeyOverlayHandle {
  kind: HockeyOverlayKind | null;
  showSetup(): void;
  showHowTo(returnTo: HockeyOverlayKind | null): void;
  showPause(): void;
  showResults(result: HockeyResult): void;
  close(): void;
}

/** Setup's cursor stops, top to bottom: four option rows, then the three buttons. */
const OPTION_ROWS = ['home', 'away', 'cpu', 'players'] as const;
const ACTION_ROWS = ['howto', 'hub', 'faceoff'] as const;
type OptionRow = (typeof OPTION_ROWS)[number];
type Row = OptionRow | (typeof ACTION_ROWS)[number];
const ROWS: readonly Row[] = [...OPTION_ROWS, ...ACTION_ROWS];
const isOption = (id: Row): id is OptionRow => (OPTION_ROWS as readonly Row[]).includes(id);

/** SHOOT is also "choose": ignore it briefly so a mashed key cannot skip the result. */
const RESULT_GUARD_MS = 600;
/** How far a stick must lean before it moves the cursor. */
const STICK_STEP = 0.5;

const TITLES: Record<HockeyOverlayKind, string> = {
  setup: 'MATCH SETUP',
  howto: 'HOW TO PLAY',
  pause: 'PAUSED',
  results: 'FINAL HORN',
};
const SUBTITLES: Record<HockeyOverlayKind, string> = {
  setup: '3 skaters and a goalie a side. Three 60-second periods.',
  howto: '',
  pause: 'The clock and the puck are frozen.',
  results: '',
};

interface Choice {
  value: string;
  label: string;
  swatch?: string;
}

function choicesFor(id: OptionRow): Choice[] {
  if (id === 'cpu')
    return CPU_IDS.map((c) => ({ value: c, label: c[0]!.toUpperCase() + c.slice(1) }));
  if (id === 'players')
    return [
      { value: '1', label: '1 Player' },
      { value: '2', label: '2 Players' },
    ];
  return FACTION_IDS.map((value: FactionId) => {
    const faction = FACTIONS.find((f) => f.id === value);
    return { value, label: faction?.name ?? value, swatch: faction?.colors.jersey };
  });
}

/** Mount the overlay. Only one screen is in the DOM at a time. */
export function mountHockeyOverlay(opts: HockeyOverlayOptions): HockeyOverlayHandle {
  const win = opts.win ?? window;
  const doc = win.document;
  const now = opts.now ?? ((): number => performance.now());
  const solo = opts.solo ?? 'home';
  let setup = normalizeHockeySetup(opts.initial ?? {});
  let kind: HockeyOverlayKind | null = null;
  let howToReturn: HockeyOverlayKind | null = null;
  let row = 0;
  let result: HockeyResult | null = null;
  /** Setup was opened from the results screen, so Escape goes back there. */
  let setupFromResults = false;
  let armedAt = 0;

  const screen = el('div', 'gsn-hockey-overlay');
  screen.dataset.testid = 'hockey-overlay';
  screen.hidden = true; // visible only while a screen is open (see open/close)
  const panel = el('section', 'gsn-hockey-overlay__panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  const title = el('h2', 'gsn-hockey-overlay__title');
  const subtitle = el('p', 'gsn-hockey-overlay__sub');
  const body = el('div', 'gsn-hockey-overlay__body');
  const actions = el('div', 'gsn-hockey-actions');
  const legend = el('p', 'gsn-hockey-legend', 'W/S row · A/D option · J/Space choose · Esc back');
  panel.append(title, subtitle, body, actions, legend);
  screen.append(panel);
  opts.host.replaceChildren(screen);

  const button = (label: string, testid: string, action: () => void, cta = false) => {
    const b = el('button', `gsn-hockey-btn${cta ? ' gsn-hockey-btn--cta' : ''}`, label);
    b.type = 'button';
    b.dataset.testid = testid;
    b.addEventListener('click', action);
    return b;
  };
  const leave = (then?: () => void) => (): void => {
    close();
    then?.();
  };

  // ── Setup rows (built once; every other screen's content is built on open) ──
  const hints: Partial<Record<OptionRow, HTMLElement>> = {};
  function optionRow(id: OptionRow, label: string): HTMLElement {
    const wrap = el('div', 'gsn-hockey-row');
    wrap.dataset.row = id;
    wrap.dataset.testid = `hockey-row-${id}`;
    const caption = el('div', 'gsn-hockey-row__label');
    hints[id] = el('small');
    caption.append(el('span', undefined, label), hints[id]);
    const choices = choicesFor(id);
    const options = el('div', 'gsn-hockey-row__options');
    options.dataset.count = String(choices.length);
    for (const choice of choices) {
      const b = el('button', 'gsn-hockey-tile');
      b.type = 'button';
      b.dataset.value = choice.value;
      if (choice.swatch) {
        const swatch = el('i', 'gsn-hockey-tile__swatch');
        swatch.style.background = choice.swatch;
        b.append(swatch);
      }
      b.append(el('span', undefined, choice.label));
      b.addEventListener('click', () => pick(id, choice.value));
      options.append(b);
    }
    wrap.append(caption, options);
    return wrap;
  }
  const rows = el('div', 'gsn-hockey-rows');
  rows.dataset.testid = 'hockey-setup-rows';
  rows.append(
    optionRow('home', 'HOME TEAM'),
    optionRow('away', 'AWAY TEAM'),
    optionRow('cpu', 'CPU LEVEL'),
    optionRow('players', 'PLAYERS'),
  );
  const setupButtons: Record<(typeof ACTION_ROWS)[number], HTMLButtonElement> = {
    howto: button('HOW TO PLAY', 'hockey-howto-open', () => showHowTo('setup')),
    hub: button('ARCADE HUB', 'hockey-setup-hub', leave(opts.onBack)),
    faceoff: button(
      'FACE OFF',
      'hockey-faceoff',
      () => leave(() => opts.onFaceoff({ ...setup }))(),
      true,
    ),
  };
  for (const id of ACTION_ROWS) setupButtons[id].dataset.row = id;

  function pick(id: OptionRow, value: string): void {
    if (id === 'home' || id === 'away') {
      const team = value as FactionId;
      const other = id === 'home' ? 'away' : 'home';
      // Taking the rival's team swaps the two, so a match never has the same side twice.
      if (team === setup[other]) setup = { ...setup, [other]: setup[id] };
      setup = { ...setup, [id]: team };
    } else if (id === 'cpu') {
      setup = { ...setup, cpu: value as HockeySetup['cpu'] };
    } else {
      setup = { ...setup, players: value === '2' ? 2 : 1 };
    }
    row = ROWS.indexOf(id);
    render(true);
  }

  function render(focus: boolean): void {
    const active = ROWS[row]!;
    Object.assign(screen.dataset, { ...setup, players: String(setup.players), activeRow: active });
    const single = (team: TeamId): string => (team === solo ? 'You' : 'Computer');
    hints.home!.textContent = setup.players === 2 ? 'Player 1' : single('home');
    hints.away!.textContent = setup.players === 2 ? 'Player 2' : single('away');
    hints.cpu!.textContent = setup.players === 2 ? 'Team-mates' : 'Both teams';
    hints.players!.textContent = 'Player 2 needs keys or a gamepad';
    for (const id of OPTION_ROWS) {
      const wrap = rows.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
      wrap.classList.toggle('is-active', active === id);
      for (const tile of wrap.querySelectorAll<HTMLButtonElement>('button')) {
        const selected = tile.dataset.value === String(setup[id]);
        tile.setAttribute('aria-pressed', String(selected));
        tile.classList.toggle('is-selected', selected);
      }
    }
    if (!focus || kind !== 'setup') return;
    const target = isOption(active)
      ? rows.querySelector<HTMLElement>(`[data-row="${active}"] [aria-pressed="true"]`)
      : setupButtons[active];
    target?.focus({ preventScroll: true });
    target?.scrollIntoView?.({ block: 'nearest' });
  }

  // ── Opening and closing ────────────────────────────────────────────────────
  /** Tab and taps stay in the open menu: everything beside it goes inert. */
  function setPageInert(on: boolean): void {
    if (opts.host === doc.body) return;
    for (const node of opts.host.parentElement?.children ?? [])
      if (node !== opts.host) node.toggleAttribute('inert', on);
  }

  function content(next: HockeyOverlayKind): [HTMLElement[], HTMLElement[]] {
    if (next === 'setup') return [[rows], ACTION_ROWS.map((id) => setupButtons[id])];
    if (next === 'howto')
      return [
        [howToList()],
        [button('BACK', 'hockey-howto-back', () => open(howToReturn ?? 'setup'), true)],
      ];
    if (next === 'pause')
      return [
        [],
        [
          button('RESUME', 'hockey-resume', leave(opts.onResume), true),
          button('RESTART MATCH', 'hockey-pause-restart', leave(opts.onRestart)),
          button('ARCADE HUB', 'hockey-pause-hub', leave(opts.onBack)),
        ],
      ];
    return [
      [resultCard(result!)],
      [
        button('PLAY AGAIN', 'hockey-play-again', leave(opts.onRestart), true),
        button('CHANGE SETUP', 'hockey-change-setup', () => {
          setupFromResults = true;
          row = 0;
          open('setup');
        }),
        button('ARCADE HUB', 'hockey-results-hub', leave(opts.onBack)),
      ],
    ];
  }

  function open(next: HockeyOverlayKind): void {
    kind = next;
    screen.dataset.screen = next;
    screen.hidden = false;
    opts.host.hidden = false;
    doc.body.classList.add('gsn-hockey-menu-open');
    setPageInert(true);
    title.textContent = TITLES[next];
    if (next === 'results' && result?.players === 1 && result.winner)
      title.textContent = result.winner === solo ? 'YOU WIN!' : 'YOU LOSE';
    panel.setAttribute('aria-label', TITLES[next]);
    subtitle.textContent = SUBTITLES[next];
    subtitle.hidden = SUBTITLES[next] === '';
    legend.hidden = next !== 'setup';
    const [inside, buttons] = content(next);
    body.replaceChildren(...inside);
    body.hidden = inside.length === 0;
    body.scrollTop = 0;
    actions.replaceChildren(...buttons);
    armedAt = next === 'results' ? now() + RESULT_GUARD_MS : 0;
    render(true);
    if (next !== 'setup') buttons[0]?.focus({ preventScroll: true });
    // Whatever the pad is doing right now belongs to the game, not to this menu.
    lean = leanOf(pad.poll(0));
    if (!polling) {
      polling = true;
      win.requestAnimationFrame(tick);
    }
  }

  function close(): void {
    kind = null;
    screen.hidden = true;
    delete screen.dataset.screen;
    body.replaceChildren();
    actions.replaceChildren();
    setPageInert(false);
    doc.body.classList.remove('gsn-hockey-menu-open');
  }

  function showHowTo(back: HockeyOverlayKind | null): void {
    howToReturn = back;
    open('howto');
  }

  // ── One set of moves for keyboard and gamepad ──────────────────────────────
  function moveRow(delta: number): void {
    row = (row + delta + ROWS.length) % ROWS.length;
    render(true);
  }

  function moveButton(delta: number): void {
    const buttons = [...actions.querySelectorAll('button')];
    const at = buttons.findIndex((b) => b === doc.activeElement);
    const next = at < 0 ? 0 : (at + delta + buttons.length) % buttons.length;
    buttons[next]?.focus({ preventScroll: true });
  }

  function vertical(delta: number): void {
    if (kind === 'setup') moveRow(delta);
    else if (kind === 'howto') body.scrollTop += delta * 80;
    else moveButton(delta);
  }

  function horizontal(delta: number): void {
    if (kind !== 'setup') {
      moveButton(delta);
      return;
    }
    const id = ROWS[row]!;
    if (isOption(id)) {
      const values = choicesFor(id).map((c) => c.value);
      const at = values.indexOf(String(setup[id]));
      pick(id, values[(at + delta + values.length) % values.length]!);
      return;
    }
    const at = ACTION_ROWS.indexOf(id);
    const next = ACTION_ROWS[(at + delta + ACTION_ROWS.length) % ACTION_ROWS.length]!;
    row = ROWS.indexOf(next);
    render(true);
  }

  function confirm(): void {
    if (now() < armedAt) return;
    const focused = panel.contains(doc.activeElement) ? (doc.activeElement as HTMLElement) : null;
    const id = ROWS[row]!;
    if (kind === 'setup' && isOption(id)) {
      // Tab can put the focus on a tile that is not picked yet: choose it. On the
      // picked one there is nothing left to choose, so go on to the next row.
      if (focused?.getAttribute('aria-pressed') === 'false') focused.click();
      else moveRow(1);
      return;
    }
    const target = kind === 'setup' && !isOption(id) ? setupButtons[id] : focused;
    (target ?? actions.querySelector('button'))?.click();
  }

  function back(): void {
    if (kind === 'howto') open(howToReturn ?? 'setup');
    else if (kind === 'pause') leave(opts.onResume)();
    else if (kind === 'setup') {
      if (setupFromResults && result) open('results');
      else leave(opts.onBack)();
    }
  }

  const [p1, p2] = [KEY_MAPS[0], KEY_MAPS[1]];
  const keyActions: ReadonlyArray<readonly [readonly string[], () => void]> = [
    [[...p1.up, ...p2.up], () => vertical(-1)],
    [[...p1.down, ...p2.down], () => vertical(1)],
    [[...p1.left, ...p2.left], () => horizontal(-1)],
    [[...p1.right, ...p2.right], () => horizontal(1)],
    [p1.A, confirm],
    [['Escape'], back],
  ];
  function onKey(event: KeyboardEvent): void {
    // Nothing of the overlay's is on screen until a screen is opened, and its
    // capture-phase listener must then leave every key to the page.
    if (kind === null) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.code === 'Enter') {
      // A focused button handles Enter itself. Block a held key from walking on
      // through the next screen, and give Enter a target if the focus was lost.
      const lost = !panel.contains(doc.activeElement);
      if (event.repeat || lost) event.preventDefault();
      if (lost && !event.repeat) confirm();
      return;
    }
    const action = keyActions.find(([codes]) => codes.includes(event.code));
    if (!action) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.repeat) action[1]();
  }
  win.addEventListener('keydown', onKey, true);

  // Tab and the pointer move the focus on their own; the cursor row follows it.
  panel.addEventListener('focusin', (event) => {
    if (kind !== 'setup') return;
    const id = (event.target as HTMLElement).closest<HTMLElement>('[data-row]')?.dataset.row;
    const at = ROWS.indexOf(id as Row);
    if (at < 0 || at === row) return;
    row = at;
    render(false);
  });

  // Gamepad only, so it is never attached to the window: the keyboard has its own
  // capture-phase listener above. Polled once a frame while a screen is open.
  const pad = new InputManager();
  let polling = false;
  let lean = { x: 0, y: 0 };
  /** Which way the stick leans, one axis at a time so a sloppy flick moves one step. */
  function leanOf(snap: { x: number; y: number }): { x: number; y: number } {
    const sideways = Math.abs(snap.x) > Math.abs(snap.y);
    const step = (v: number): number => (Math.abs(v) < STICK_STEP ? 0 : Math.sign(v));
    return { x: sideways ? step(snap.x) : 0, y: sideways ? 0 : step(snap.y) };
  }
  function tick(): void {
    if (kind === null) {
      polling = false;
      return;
    }
    const snap = pad.poll(0);
    const was = lean;
    lean = leanOf(snap);
    if (lean.y !== 0 && lean.y !== was.y) vertical(lean.y);
    else if (lean.x !== 0 && lean.x !== was.x) horizontal(lean.x);
    if (snap.pressed.A) confirm();
    else if (snap.pressed.B) {
      // Like football: B steps back up the setup rows instead of leaving.
      if (kind !== 'setup') back();
      else if (row > 0) moveRow(-1);
    }
    win.requestAnimationFrame(tick);
  }

  return {
    get kind() {
      return kind;
    },
    showSetup: () => {
      setupFromResults = false;
      row = 0;
      open('setup');
    },
    showHowTo,
    /**
     * Pause is only reachable from live play: a results, setup or How-to screen
     * is never replaced by the pause dialog (the gamepad Start edge and the P
     * key both arrive here, and a stray Start must not clobber a visible screen).
     */
    showPause: () => {
      if (kind === null || kind === 'pause') open('pause');
    },
    showResults: (next) => {
      result = next;
      open('results');
    },
    close,
  };
}
