import { initChrome } from './chrome';
import { buildScorebug } from '@monster-league/shared-core/ui';
import { AudioManager, InputManager, mountTouchControls } from '@monster-league/shared-core';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import { bootHockey } from '@monster-league/hockey';
import type { HockeyDebugHandle, ScoreSnapshot } from '@monster-league/hockey';
import { asCpu, asFaction, parseClockText, parseSeed } from './hockeyUrl';
import { applyCanvasBox, fitCanvasInPage } from './hockeyLayout';

initChrome();
document.body.classList.add('gsn-hockey-live');

const params = new URLSearchParams(location.search);
const home = asFaction(params.get('home'), 'nightstalkers');
const away = asFaction(params.get('away'), 'ghouls');
const humans = params.get('humans') === 'away' ? (['away'] as const) : (['home'] as const);
const cfg = {
  seed: parseSeed(params.get('seed')),
  homeFaction: home,
  awayFaction: away,
  humans: [...humans],
  homeCpu: asCpu(params.get('cpu'), 'easy'),
  awayCpu: asCpu(params.get('cpu'), 'normal'),
};

/** `?look=new` shows the match on the new stage. Nothing links to it yet. */
const newLook = params.get('look') === 'new';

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

/**
 * The DOM scorebug mirrors the canvas HUD from one snapshot: both read the
 * scene's `scoreSnapshot`, and this replaces the row only when a displayed
 * value actually changed, never once per tick.
 */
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

/** Height the controls below the rink need to stay on screen at this viewport. */
function reserveBelow(): number {
  // Measured, not guessed: whatever the control bar / touch pads actually take
  // below the bezel plus the page's bottom padding. display:none costs nothing
  // here — pads visibility is gated in CSS by [data-hockey-pads='on'] (set by
  // padsWanted()), so a desktop viewport reserves no touch-pad height.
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
  // Small margins between stage, banner and pads.
  return padsH + barH + bottomPad + 12;
}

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
  // Phaser FIT (re)reads the parent box and the canvas bounds on refresh(), and
  // also rewrites the canvas style to the parent's size; put our 16:9 box back
  // and refresh once more so pointer coordinates use the box actually drawn.
  // Guarded: Phaser can emit `resize` from inside refresh, so we do not
  // re-enter relayout from our own call.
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
let refreshing = false;

/** Show the match on the new stage, which fills the window. Its code loads only here. */
async function startOnStage(): Promise<void> {
  const input = new InputManager();
  const pad = mountTouchControls({ input });
  const [{ openStagePage }, { bootHockeyStage }] = await Promise.all([
    import('./stagePage'),
    import('@monster-league/hockey/stage'),
  ]);
  const touch = (): boolean => pad.offsetHeight > 0;
  await bootHockeyStage(openStagePage(pad), { config: cfg, input, audio, touch });
}

if (newLook) {
  void startOnStage();
} else if (host) {
  const render = mountScorebug(scorebug);
  render({ home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' });
  // The rink slot (the bezel around the canvas) is the page's gameplay focus
  // target. Wire it before boot so Phaser's parent element is already the
  // focusable slot; clicking or tapping the rink focuses it, and gameplay keys
  // apply only while it has focus (buttons keep their own Space/Enter/Tab).
  host.setAttribute('tabindex', '0');
  host.dataset.hockeyFocus = 'rink';
  host.addEventListener('pointerdown', () => host.focus({ preventScroll: true }));
  game = bootHockey(host, {
    config: cfg,
    audioSink: audio,
    reducedMotion: reduced,
    onScore: render,
  });
  // Phaser creates the canvas right after boot; size it once it exists. Any
  // later Phaser resize (rotations, zoom, dpr) re-applies the same box so the
  // canvas style and pointer coordinates never drift apart.
  game.events.once('ready', relayout);
  game.scale?.on?.('resize', relayout);
  setTimeout(relayout, 0);
}

/**
 * Wire the touch pads to the scene's input model: every order the keyboard can
 * give (switch skater, pass, check, turbo hold, shoot) is a button here.
 */
function wireTouchPads(): void {
  const scene = (): HockeyDebugHandle | undefined =>
    (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh;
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

relayout();
window.addEventListener('resize', relayout);
window.addEventListener('orientationchange', relayout);
