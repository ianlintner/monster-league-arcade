import { initChrome } from './chrome';
import { buildScorebug } from '@monster-league/shared-core/ui';
import { AudioManager } from '@monster-league/shared-core';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import { bootHockey } from '@monster-league/hockey';
import {
  DEFAULT_HOCKEY_SETUP,
  hockeyConfigFor,
  loadHockeySetup,
  mountHockeyOverlay,
  normalizeHockeySetup,
  saveHockeySetup,
  shouldShowHockeySetup,
  type HockeySetup,
} from '@monster-league/hockey';
import type { HockeyDebugHandle, ScoreSnapshot } from '@monster-league/hockey';
import { asCpu, asFaction, parseClockText, parseSeed } from './hockeyUrl';
import { applyCanvasBox, fitCanvasInPage } from './hockeyLayout';
import { SKIP_HOCKEY_SETUP_KEY } from '@monster-league/hockey';

initChrome();
document.body.classList.add('gsn-hockey-live');

const params = new URLSearchParams(location.search);
const directConfig =
  params.has('home') || params.has('away') || params.has('cpu') || params.has('seed');
const urlSetup: HockeySetup = normalizeHockeySetup({
  home: asFaction(params.get('home'), DEFAULT_HOCKEY_SETUP.home),
  away: asFaction(params.get('away'), DEFAULT_HOCKEY_SETUP.away),
  cpu: asCpu(params.get('cpu'), DEFAULT_HOCKEY_SETUP.cpu),
  players: params.get('players') === '2' ? 2 : 1,
});
const initialSetup: HockeySetup = directConfig ? urlSetup : loadHockeySetup(window.localStorage);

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

/** Height the controls below the rink need to stay on screen at this viewport. */
function reserveBelow(): number {
  const padsEl = document.querySelector<HTMLElement>('[data-testid="touch-pads"]');
  const barEl = document.querySelector<HTMLElement>('[data-testid="control-bar"]');
  const padsH =
    padsEl && getComputedStyle(padsEl).display !== 'none'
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
  const box = fitCanvasInPage({
    innerWidth: window.innerWidth,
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

/** Boot (or reboot) the match. Reboot replaces the Phaser game cleanly. */
function startMatch(setup: HockeySetup, focusRink = true): void {
  saveHockeySetup(setup, window.localStorage);
  try {
    window.localStorage.setItem(SKIP_HOCKEY_SETUP_KEY, '1');
  } catch {
    /* private mode */
  }
  home = setup.home;
  away = setup.away;
  document.body.dataset.hockeyMatch = 'on';
  renderScorebug({ home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' });
  game?.destroy?.(true);
  game = null;
  if (!host) return;
  host.setAttribute('tabindex', '0');
  host.dataset.hockeyFocus = 'rink';
  host.addEventListener('pointerdown', () => host.focus({ preventScroll: true }));
  game = bootHockey(host, {
    config: hockeyConfigFor(setup, parseSeed(params.get('seed'))),
    audioSink: audio,
    reducedMotion: reduced,
    onScore: renderScorebug,
    onPauseToggle: togglePause,
    onMatchEnd: (result) => {
      document.body.dataset.hockeyMatch = 'over';
      overlay.showResults({
        ...result,
        homeName: factionName(home),
        awayName: factionName(away),
      });
    },
  });
  game.events.once('ready', relayout);
  game.scale?.on?.('resize', relayout);
  setTimeout(relayout, 0);
  if (focusRink) window.requestAnimationFrame(() => host.focus({ preventScroll: true }));
}

function factionName(id: HockeySetup['home']): string {
  return id.toUpperCase().replace(/S$/, '');
}

const overlay = mountHockeyOverlay({
  host: document.getElementById('hockey-overlay') ?? document.body,
  initial: initialSetup,
  onFaceoff: (setup) => startMatch(setup),
  onResume: () => scene()?.pause(false),
  onRestart: () => startMatch(initialSetupFromStorage()),
  onBack: () => {
    window.location.href = '/';
  },
});

function initialSetupFromStorage(): HockeySetup {
  return loadHockeySetup(window.localStorage);
}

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
    s.pause(false);
    overlay.close();
  } else {
    s.pause(true);
    overlay.showPause();
  }
}
document
  .querySelectorAll<HTMLElement>('[data-testid="hockey-pause"]')
  .forEach((button) => button.addEventListener('click', togglePause));
window.addEventListener('keydown', (event) => {
  if (event.code === 'KeyP' && !event.repeat && document.body.dataset.hockeyMatch) {
    event.preventDefault();
    // The page owns the keyboard P pause: stop it here so the scene's
    // InputManager never latches KeyP as a gamepad START edge and toggles twice.
    event.stopImmediatePropagation();
    togglePause();
  }
});

if (!shouldShowHockeySetup(location.search, window.localStorage)) {
  startMatch(initialSetup, false);
} else {
  overlay.showSetup();
  renderScorebug({ home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' });
}

relayout();
window.addEventListener('resize', relayout);
window.addEventListener('orientationchange', relayout);
