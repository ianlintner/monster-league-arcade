import { initChrome } from './chrome';
import { buildScorebug } from '@monster-league/shared-core/ui';
import { AudioManager, getFaction } from '@monster-league/shared-core';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import { bootHockey } from '@monster-league/hockey';
import {
  DEFAULT_HOCKEY_SETUP,
  hockeyConfigFor,
  loadHockeySetup,
  mountHockeyOverlay,
  normalizeHockeySetup,
  saveHockeySetup,
  SETUP_PARAMS,
  shouldShowHockeySetup,
  type HockeySetup,
} from '@monster-league/hockey';
import type { HockeyDebugHandle, ScoreSnapshot } from '@monster-league/hockey';
import { asCpu, asFaction, parseClockText, parseSeed } from './hockeyUrl';
import { applyCanvasBox, fitCanvasInPage } from './hockeyLayout';

initChrome();
document.body.classList.add('gsn-hockey-live');

const params = new URLSearchParams(location.search);
const directConfig = SETUP_PARAMS.some((key) => params.has(key));
const urlSetup: HockeySetup = normalizeHockeySetup({
  home: asFaction(params.get('home'), DEFAULT_HOCKEY_SETUP.home),
  away: asFaction(params.get('away'), DEFAULT_HOCKEY_SETUP.away),
  cpu: asCpu(params.get('cpu'), DEFAULT_HOCKEY_SETUP.cpu),
  players: params.get('players') === '2' ? 2 : 1,
});
const initialSetup: HockeySetup = directConfig ? urlSetup : loadHockeySetup(window.localStorage);

/** The setup of the match on the ice; a rematch reuses it even without storage. */
let current = initialSetup;
let home = initialSetup.home;
let away = initialSetup.away;

const scorebug = document.getElementById('scorebug');

/** Build the shared scorebug for a snapshot, labelled as hockey periods (P1..P3). */
function scorebugRow(snap: ScoreSnapshot): HTMLElement {
  const row = buildScorebug(home, away, {
    homeScore: snap.home,
    awayScore: snap.away,
    quarter: snap.period,
    clockSeconds: parseClockText(snap.clock),
  });
  const meta = row.querySelector('.gsn-scorebug__meta');
  if (meta) meta.textContent = `P${snap.period}`;
  return row;
}

/** The DOM scorebug only re-renders when a displayed value changed. */
function mountScorebug(host: HTMLElement | null): (snap: ScoreSnapshot) => void {
  let shown = '';
  let current: HTMLElement | null = null;
  return (snap) => {
    const key = `${snap.home}/${snap.away}/${snap.period}/${snap.clock}`;
    if (!host || key === shown) return;
    shown = key;
    const next = scorebugRow(snap);
    if (current) current.replaceWith(next);
    else host.replaceChildren(next);
    current = next;
  };
}

const coarse = (): boolean => window.matchMedia?.('(pointer: coarse)').matches ?? false;
const reduced = (): boolean =>
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;

// Touch pads: shown whenever the device has a coarse pointer or the viewport is
// phone-shaped, so a keyboard-less device can reach every order.
function padsWanted(): boolean {
  return coarse() || (window.matchMedia?.('(max-width: 900px)').matches ?? false);
}

const audio = new AudioManager();
unlockOnFirstGesture(audio);
audio.attachAutoUnlock();
wireMuteControls(audio);

const host = document.getElementById('game');
const stage = (host?.closest('.gsn-stage') as HTMLElement | null) ?? host;
let game: ReturnType<typeof bootHockey> | null = null;
const scene = (): HockeyDebugHandle | undefined =>
  (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh;

const padsEl = document.querySelector<HTMLElement>('[data-testid="touch-pads"]');
/** Sideways phones dock the pads beside the rink (see styles.css), not under it. */
function padsBeside(): boolean {
  return padsEl !== null && getComputedStyle(padsEl).position === 'fixed';
}

/** Height the controls below the rink need to stay on screen at this viewport. */
function reserveBelow(): number {
  const barEl = document.querySelector<HTMLElement>('[data-testid="control-bar"]');
  const padsH =
    padsEl && !padsBeside() && getComputedStyle(padsEl).display !== 'none'
      ? padsEl.getBoundingClientRect().height
      : 0;
  const barH =
    barEl && getComputedStyle(barEl).display !== 'none' ? barEl.getBoundingClientRect().height : 0;
  const chromeEl = document.querySelector('.gsn-chrome');
  const bottomPad = chromeEl ? parseFloat(getComputedStyle(chromeEl).paddingBottom) || 0 : 0;
  return padsH + barH + bottomPad + 12;
}

let refreshing = false;
/** Size the canvas to one 16:9 box from the space left in the viewport. */
function relayout(): void {
  if (!host) return;
  const pads = padsWanted();
  document.body.dataset.hockeyPads = pads ? 'on' : 'off';
  const canvas = host.querySelector('canvas');
  if (!canvas) return;
  const style = getComputedStyle(document.querySelector('.gsn-chrome') ?? document.body);
  const gutterX = parseFloat(style.paddingLeft) || 8;
  // With the pads beside it the stage is only as wide as the room they leave.
  const pageWidth =
    padsBeside() && stage ? stage.getBoundingClientRect().width + gutterX * 2 : window.innerWidth;
  const box = fitCanvasInPage({
    innerWidth: pageWidth,
    innerHeight: window.innerHeight,
    stageTop: stage ? Math.max(0, stage.getBoundingClientRect().top) : 0,
    reserveBelow: reserveBelow(),
    gutterX,
    bezelX: 18,
    devicePixelRatio: window.devicePixelRatio || 1,
  });
  applyCanvasBox(canvas, box);
  if (refreshing) return;
  refreshing = true;
  try {
    game?.scale?.refresh?.();
    applyCanvasBox(canvas, box);
    game?.scale?.refresh?.();
  } finally {
    refreshing = false;
  }
}

const renderScorebug = mountScorebug(scorebug);

const PROMPTS: Record<HockeySetup['players'], ReadonlyArray<readonly [string, string]>> = {
  1: [
    ['WASD / arrows / drag', 'Skate'],
    ['Space', 'Shoot'],
    ['E', 'Pass'],
    ['Shift', 'Check & turbo'],
    ['Q', 'Switch'],
  ],
  2: [
    ['P1 WASD', 'Skate'],
    ['J K L Q', 'Shoot, pass, check, switch'],
    ['P2 Arrows', 'Skate'],
    ['Z X C V', 'Shoot, pass, check, switch'],
  ],
};

/** The control bar lists only the keys this match listens to. */
function renderPrompt(players: HockeySetup['players']): void {
  const prompt = document.querySelector('.gsn-control-bar__prompt');
  prompt?.replaceChildren(
    ...PROMPTS[players].map(([keys, action]) => {
      const item = document.createElement('span');
      const key = document.createElement('b');
      key.textContent = `[${keys}]`;
      item.append(key, ` ${action} `);
      return item;
    }),
  );
}

/** Give the keyboard to the rink: its keys only count while it has the focus. */
function focusRink(): void {
  host?.focus({ preventScroll: true });
}

/**
 * Every match a player starts gets its own dice, so a rematch is a new game with new
 * face-offs. A ?seed= URL (and the direct boot the tests use) stays repeatable.
 */
function matchSeed(playerStarted: boolean): number {
  if (params.has('seed') || !playerStarted) return parseSeed(params.get('seed'));
  return Math.floor(Math.random() * 0x100000000);
}

/**
 * Boot (or reboot) the match. Reboot replaces the Phaser game cleanly. A match the
 * player asked for (a menu button) also takes the keyboard; a page load does not.
 */
function startMatch(setup: HockeySetup, playerStarted = true): void {
  saveHockeySetup(setup, window.localStorage);
  current = setup;
  home = setup.home;
  away = setup.away;
  document.body.dataset.hockeyMatch = 'on';
  renderPrompt(setup.players);
  renderScorebug({ home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' });
  // Phaser tears the old game down on its next frame. Forget its handle now, so
  // Pause can never reach the finished match while the new one is loading.
  delete (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh;
  game?.destroy?.(true);
  game = null;
  if (!host) return;
  game = bootHockey(host, {
    config: hockeyConfigFor(setup, matchSeed(playerStarted)),
    audioSink: audio,
    reducedMotion: reduced,
    onScore: renderScorebug,
    onPauseToggle: togglePause,
    onMatchEnd: (result) => {
      document.body.dataset.hockeyMatch = 'over';
      overlay.showResults({
        ...result,
        homeName: getFaction(home).name,
        awayName: getFaction(away).name,
      });
    },
  });
  game.events.once('ready', relayout);
  game.scale?.on?.('resize', relayout);
  setTimeout(relayout, 0);
  if (playerStarted) focusRink();
}

function resumeMatch(): void {
  scene()?.pause(false);
  focusRink();
}

if (host) {
  host.setAttribute('tabindex', '0');
  host.dataset.hockeyFocus = 'rink';
}

const overlay = mountHockeyOverlay({
  host: document.getElementById('hockey-overlay') ?? document.body,
  initial: initialSetup,
  onFaceoff: (setup) => startMatch(setup),
  onResume: resumeMatch,
  onRestart: () => startMatch(current),
  onBack: () => {
    // Relative, like every other link: the hub serves this site from a sub-path.
    window.location.href = '../';
  },
});

/** Wire the touch pads to the scene's input model. */
function wireTouchPads(): void {
  document.querySelectorAll<HTMLElement>('[data-hockey-order]').forEach((pad) => {
    const order = pad.dataset.hockeyOrder as 'pass' | 'shoot' | 'check' | 'turbo' | 'switch';
    const down = (e: Event): void => {
      e.preventDefault();
      const s = scene();
      if (!s) return;
      if (order === 'switch') s.cycleSkater();
      else s.press(order, true);
      pad.dataset.pressed = 'true';
    };
    const up = (): void => {
      pad.dataset.pressed = 'false';
      if (order === 'turbo') scene()?.press('turbo', false);
    };
    pad.addEventListener('pointerdown', down);
    pad.addEventListener('pointerup', up);
    pad.addEventListener('pointercancel', up);
    pad.addEventListener('pointerleave', up);
    pad.addEventListener('contextmenu', (e) => e.preventDefault());
    // Keep the focus on the rink: losing it would drop every held key.
    pad.addEventListener('mousedown', (e) => e.preventDefault());
  });
}
wireTouchPads();

/** Pause control: the toolbar button, the P key and gamepad Start share one path. */
function togglePause(): void {
  const s = scene();
  if (!s || document.body.dataset.hockeyMatch !== 'on') return;
  // Only live play (overlay closed) or an already-paused match can toggle:
  // a results / setup / How-to screen is never replaced by the pause dialog.
  if (overlay.kind !== null && overlay.kind !== 'pause') return;
  if (s.isPaused()) {
    overlay.close();
    resumeMatch();
  } else {
    s.pause(true);
    overlay.showPause();
  }
}
document
  .querySelectorAll<HTMLElement>('[data-testid="hockey-pause"]')
  .forEach((button) => button.addEventListener('click', togglePause));
window.addEventListener('keydown', (event) => {
  if (event.code !== 'KeyP' || event.repeat || !document.body.dataset.hockeyMatch) return;
  if (event.ctrlKey || event.metaKey || event.altKey) return; // Ctrl+P is still Print
  event.preventDefault();
  togglePause();
});

renderPrompt(initialSetup.players);
if (!shouldShowHockeySetup(location.search, window.localStorage)) {
  startMatch(initialSetup, false);
} else {
  overlay.showSetup();
  renderScorebug({ home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' });
}

relayout();
window.addEventListener('resize', relayout);
window.addEventListener('orientationchange', relayout);
