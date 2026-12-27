/**
 * One DOM overlay host drives hockey's four screens: match setup, How to Play,
 * pause and results. No Phaser state lives here; every button calls back into
 * the page entry, which owns the match lifecycle.
 *
 * Keyboard rows use the shared InputManager maps (WASD/J/Space like football),
 * the same InputManager drives gamepad, and pointer/tap works on phones.
 */
import { FACTIONS, InputManager, KEY_MAPS, type FactionId } from '@monster-league/shared-core';
import { el } from '@monster-league/shared-core/ui';
import { CPU_IDS, FACTION_IDS, normalizeHockeySetup, type HockeySetup } from './hockeySetup';

export type HockeyOverlayKind = 'setup' | 'howto' | 'pause' | 'results';

export interface HockeyResult {
  home: number;
  away: number;
  winner: 'home' | 'away' | null;
  reason: string;
  shootout: { home: number; away: number } | null;
  homeName: string;
  awayName: string;
}

export interface HockeyOverlayOptions {
  host: HTMLElement;
  win?: Window;
  initial?: HockeySetup;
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

const factionName = (id: FactionId): string =>
  FACTIONS.find((f) => f.id === id)?.name ?? id.toUpperCase();

const cpuLabel = (id: string): string => id[0]!.toUpperCase() + id.slice(1);

const ROWS = ['home', 'away', 'cpu', 'players', 'howto', 'faceoff'] as const;
type Row = (typeof ROWS)[number];

/** Mount the overlay. Only one screen is in the DOM at a time. */
export function mountHockeyOverlay(opts: HockeyOverlayOptions): HockeyOverlayHandle {
  const win = opts.win ?? window;
  let setup = normalizeHockeySetup(opts.initial ?? {});
  let kind: HockeyOverlayKind | null = null;
  let returnTo: HockeyOverlayKind | null = null;
  let row = 0;
  let result: HockeyResult | null = null;

  const panel = el('section', 'gsn-hockey-overlay__panel');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-label', 'Hockey match menu');
  const screen = el('div', 'gsn-hockey-overlay');
  screen.dataset.testid = 'hockey-overlay';
  screen.hidden = true; // visible only while a screen is open (see open/close)
  screen.append(panel);
  opts.host.replaceChildren(screen);

  const button = (label: string, testid: string, action: () => void): HTMLButtonElement => {
    const b = el('button', 'gsn-btn gsn-hockey-btn', label);
    b.type = 'button';
    b.dataset.testid = testid;
    b.addEventListener('click', action);
    return b;
  };

  function optionRow(id: Row, label: string, hint: string): HTMLElement {
    const wrap = el('div', 'gsn-hockey-row');
    wrap.dataset.row = id;
    wrap.dataset.testid = `hockey-row-${id}`;
    const caption = el('div', 'gsn-hockey-row__label');
    caption.append(el('span', undefined, label), el('small', undefined, hint));
    const options = el('div', 'gsn-hockey-row__options');
    const values =
      id === 'home' || id === 'away'
        ? FACTION_IDS.map((f) => ({ value: f, label: factionName(f) }))
        : id === 'cpu'
          ? CPU_IDS.map((c) => ({ value: c, label: cpuLabel(c) }))
          : [
              { value: '1', label: '1 Player' },
              { value: '2', label: '2 Players' },
            ];
    for (const value of values) {
      const b = el('button', 'gsn-hockey-tile', value.label);
      b.type = 'button';
      b.dataset.value = value.value;
      b.setAttribute('aria-pressed', 'false');
      b.addEventListener('click', () => {
        pick(id, value.value);
        b.focus({ preventScroll: true });
      });
      options.append(b);
    }
    wrap.append(caption, options);
    return wrap;
  }

  function pick(id: Row, value: string): void {
    if (id === 'home' || id === 'away') {
      const team = value as FactionId;
      if (team === setup[id === 'home' ? 'away' : 'home']) {
        setup = { ...setup, [id === 'home' ? 'away' : 'home']: setup[id] };
      }
      setup = { ...setup, [id]: team };
    } else if (id === 'cpu') {
      setup = { ...setup, cpu: value as HockeySetup['cpu'] };
    } else if (id === 'players') {
      setup = { ...setup, players: value === '2' ? 2 : 1 };
    }
    row = ROWS.indexOf(id);
    render(true);
  }

  const title = el('h2', 'gsn-hockey-overlay__title');
  const subtitle = el('p', 'gsn-hockey-overlay__sub');
  const rows = el('div', 'gsn-hockey-rows');
  rows.dataset.testid = 'hockey-setup-rows';
  rows.append(
    optionRow('home', 'HOME TEAM', 'W/S row · A/D pick'),
    optionRow('away', 'AWAY TEAM', 'W/S row · A/D pick'),
    optionRow('cpu', 'CPU LEVEL', 'Easy · Normal · Nasty'),
    optionRow('players', 'PLAYERS', '1 or 2 local players'),
  );
  const howtoRow = el('div', 'gsn-hockey-row gsn-hockey-row--action');
  howtoRow.dataset.row = 'howto';
  howtoRow.append(button('HOW TO PLAY', 'hockey-howto-open', () => showHowTo(kind)));
  const faceoffRow = el('div', 'gsn-hockey-row gsn-hockey-row--action');
  faceoffRow.dataset.row = 'faceoff';
  faceoffRow.append(button('FACE OFF', 'hockey-faceoff', () => start()));
  rows.append(howtoRow, faceoffRow);

  const actions = el('div', 'gsn-hockey-actions');
  panel.append(title, subtitle, rows, actions);

  function start(): void {
    close();
    opts.onFaceoff({ ...setup });
  }

  function open(next: HockeyOverlayKind): void {
    kind = next;
    screen.dataset.screen = next;
    screen.hidden = false;
    win.document.body.classList.add('gsn-hockey-menu-open');
    opts.host.hidden = false;
    panel.querySelectorAll('.gsn-hockey-result, .gsn-hockey-howto').forEach((n) => n.remove());
    panel.replaceChildren(title, subtitle, rows, actions);
    title.textContent =
      next === 'setup'
        ? 'MATCH SETUP'
        : next === 'howto'
          ? 'HOW TO PLAY'
          : next === 'pause'
            ? 'PAUSED'
            : 'FINAL HORN';
    subtitle.textContent =
      next === 'setup'
        ? '3 skaters + a goalie a side · three 60-second periods · ties go to a shootout'
        : next === 'howto'
          ? 'Skate, pass, shoot, check and burst past the other monster.'
          : next === 'pause'
            ? 'The clock and puck are frozen.'
            : '';
    rows.hidden = next === 'howto' || next === 'pause' || next === 'results';
    actions.replaceChildren();
    if (next === 'setup') {
      rows.hidden = false;
      actions.append(
        el('p', 'gsn-hockey-legend', 'W/S row · A/D option · J/Space choose · Esc back'),
      );
    } else if (next === 'howto') {
      const list = el('div', 'gsn-hockey-howto');
      list.dataset.testid = 'hockey-howto';
      const lines = [
        ['WASD / ARROWS', 'Skate. Drag on the rink to steer on a phone.'],
        ['SPACE / SHOOT', 'Fire on the puck. A stranger can score on Easy.'],
        ['E / PASS', 'Dump it to a team-mate when you are carrying.'],
        ['SHIFT / CHECK', 'Body check a rival; hold it for turbo.'],
        ['Q / SWITCH', 'Take control of another skater.'],
        ['P / PAUSE', 'Freeze the match; resume or head back to the arcade.'],
        [
          'GAMEPAD',
          'Stick or D-pad skates, A shoots, B passes, C checks and holds turbo, Start pauses.',
        ],
      ];
      for (const [key, text] of lines) {
        const line = el('p', 'gsn-hockey-howto__line');
        line.append(el('b', undefined, key), el('span', undefined, text));
        list.append(line);
      }
      list.append(
        el(
          'p',
          'gsn-hockey-howto__line',
          'Three short periods, face-offs, board rebounds and a penalty-for-carnage rule. Ties go straight to a three-round shootout.',
        ),
      );
      panel.insertBefore(list, actions);
      actions.append(button('BACK', 'hockey-howto-back', () => open(returnTo ?? 'setup')));
    } else if (next === 'pause') {
      actions.append(
        button('RESUME', 'hockey-resume', () => {
          close();
          opts.onResume?.();
        }),
        button('RESTART MATCH', 'hockey-pause-restart', () => {
          close();
          opts.onRestart?.();
        }),
        button('ARCADE HUB', 'hockey-pause-hub', () => {
          close();
          opts.onBack?.();
        }),
      );
    } else {
      const r = result!;
      const head = el('div', 'gsn-hockey-result');
      head.dataset.testid = 'hockey-result';
      head.append(
        el('span', 'gsn-hockey-result__score', `${r.home} - ${r.away}`),
        el(
          'span',
          'gsn-hockey-result__verdict',
          r.winner ? `${r.winner === 'home' ? r.homeName : r.awayName} WINS` : 'TIE GAME',
        ),
        el(
          'span',
          'gsn-hockey-result__detail',
          r.reason === 'SHOOTOUT'
            ? `SHOOTOUT ${r.shootout?.home ?? 0} - ${r.shootout?.away ?? 0}`
            : r.reason === 'CARNAGE'
              ? 'WIN BY CARNAGE'
              : 'FINAL SCORE',
        ),
      );
      panel.insertBefore(head, actions);
      actions.append(
        button('PLAY AGAIN', 'hockey-play-again', () => {
          close();
          opts.onRestart?.();
        }),
        button('CHANGE SETUP', 'hockey-change-setup', () => open('setup')),
        button('ARCADE HUB', 'hockey-results-hub', () => {
          close();
          opts.onBack?.();
        }),
      );
    }
    render(false);
    if (!padLoopRunning) {
      padLoopRunning = true;
      win.requestAnimationFrame(tick);
    }
    // Focus the first actionable button so keyboard and gamepad Enter work.
    win.requestAnimationFrame(() => {
      const first =
        actions.querySelector<HTMLButtonElement>('button') ??
        rows.querySelector<HTMLButtonElement>('button');
      first?.focus({ preventScroll: true });
    });
  }

  function showResults(next: HockeyResult): void {
    result = next;
    // Remove any earlier result/How-to block before inserting this one.
    panel.querySelectorAll('.gsn-hockey-result, .gsn-hockey-howto').forEach((n) => n.remove());
    open('results');
  }

  function showHowTo(back: HockeyOverlayKind | null): void {
    returnTo = back;
    panel.querySelectorAll('.gsn-hockey-result, .gsn-hockey-howto').forEach((n) => n.remove());
    open('howto');
  }

  /**
   * Pause is only reachable from live play: a results, setup or How-to screen
   * is never replaced by the pause dialog (the gamepad Start edge and the P
   * key both arrive here, and a stray Start must not clobber a visible screen).
   */
  function showPause(): void {
    if (kind !== null && kind !== 'pause') return;
    open('pause');
  }

  function render(focus: boolean): void {
    screen.dataset.home = setup.home;
    screen.dataset.away = setup.away;
    screen.dataset.cpu = setup.cpu;
    screen.dataset.players = String(setup.players);
    screen.dataset.activeRow = ROWS[row]!;
    for (const [id, value] of [
      ['home', setup.home],
      ['away', setup.away],
      ['cpu', setup.cpu],
      ['players', String(setup.players)],
    ] as const) {
      const wrap = rows.querySelector<HTMLElement>(`[data-row="${id}"]`);
      wrap?.classList.toggle('is-active', ROWS[row] === id);
      for (const tile of wrap?.querySelectorAll<HTMLButtonElement>('button') ?? []) {
        const selected = tile.dataset.value === value;
        tile.setAttribute('aria-pressed', String(selected));
        tile.classList.toggle('is-selected', selected);
      }
    }
    howtoRow.classList.toggle('is-active', ROWS[row] === 'howto');
    faceoffRow.classList.toggle('is-active', ROWS[row] === 'faceoff');
    if (focus && kind === 'setup') {
      const target =
        ROWS[row] === 'faceoff'
          ? faceoffRow.querySelector('button')
          : ROWS[row] === 'howto'
            ? howtoRow.querySelector('button')
            : rows.querySelector<HTMLButtonElement>(
                `[data-row="${ROWS[row]}"] button[aria-pressed="true"]`,
              );
      target?.focus({ preventScroll: true });
    }
  }

  function moveRow(delta: number): void {
    if (kind !== 'setup') return;
    row = (row + delta + ROWS.length) % ROWS.length;
    render(true);
  }
  function cycle(delta: number): void {
    if (kind !== 'setup') return;
    const id = ROWS[row]!;
    if (id === 'howto' || id === 'faceoff') return;
    const wrap = rows.querySelector<HTMLElement>(`[data-row="${id}"]`)!;
    const tiles = [...wrap.querySelectorAll<HTMLButtonElement>('button')];
    const at = tiles.findIndex((t) => t.getAttribute('aria-pressed') === 'true');
    pick(id, tiles[(at + delta + tiles.length) % tiles.length]!.dataset.value!);
  }

  const map = KEY_MAPS[0];
  const actionsForKeys: Array<[string[], () => void]> = [
    [map.up, () => moveRow(-1)],
    [map.down, () => moveRow(1)],
    [map.left, () => cycle(-1)],
    [map.right, () => cycle(1)],
    [
      map.A,
      () => (kind === 'setup' ? (ROWS[row] === 'faceoff' ? start() : moveRow(1)) : undefined),
    ],
  ];
  function onKey(event: KeyboardEvent): void {
    // Nothing of the overlay's is on screen until a screen is opened. The host
    // (`opts.host`) is hidden then, not `screen`, and a returning player who
    // skipped setup would otherwise have Space/J/WASD swallowed by this
    // capture-phase listener before the page's own controls ever see them.
    if (kind === null || screen.hidden) return;
    if (event.code === 'Escape') {
      event.preventDefault();
      if (kind === 'howto') open(returnTo ?? 'setup');
      else if (kind === 'pause') {
        close();
        opts.onResume?.();
      }
      return;
    }
    const action = actionsForKeys.find(([codes]) => codes.includes(event.code));
    if (!action || event.repeat) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    action[1]();
  }
  win.addEventListener('keydown', onKey, true);

  // One InputManager serves gamepad nav; the keyboard has its own capture-phase
  // listener above. Poll edges so a quick pad tap is never missed.
  const pad = new InputManager();
  pad.attach(win);
  let padLoopRunning = false;
  let prevX = 0;
  let prevY = 0;
  const tick = (): void => {
    if (screen.hidden) {
      padLoopRunning = false;
      return;
    }
    const snap = pad.poll(0);
    if (snap.y < 0 && prevY >= 0) moveRow(-1);
    else if (snap.y > 0 && prevY <= 0) moveRow(1);
    else if (snap.x < 0 && prevX >= 0) cycle(-1);
    else if (snap.x > 0 && prevX <= 0) cycle(1);
    if (snap.pressed.A && kind === 'setup' && ROWS[row] === 'faceoff') start();
    prevX = snap.x;
    prevY = snap.y;
    win.requestAnimationFrame(tick);
  };
  win.requestAnimationFrame(tick);

  function close(): void {
    kind = null;
    screen.hidden = true;
    delete screen.dataset.screen;
    panel.querySelectorAll('.gsn-hockey-result, .gsn-hockey-howto').forEach((n) => n.remove());
    win.document.body.classList.remove('gsn-hockey-menu-open');
  }

  return {
    get kind() {
      return kind;
    },
    showSetup: () => open('setup'),
    showHowTo,
    showPause,
    showResults,
    close,
  };
}
