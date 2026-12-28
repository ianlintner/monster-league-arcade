import { initChrome } from './chrome';
import {
  AudioManager,
  getFaction,
  mountTouchControls,
  unmountTouchControls,
  type InputManager,
} from '@monster-league/shared-core';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import { bootHockey } from '@monster-league/hockey';
import {
  createHockeyInput,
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
import type { MatchConfig, TeamId } from '@monster-league/hockey/sim';
import { asCpu, asFaction, parseSeed } from './hockeyUrl';
import { applyCanvasBox, fitCanvasInPage } from './hockeyLayout';
import { wireOrderPads } from './hockeyPads';
import { mountScorebug } from './hockeyScorebug';
import { showOnStage, wantsNewLook } from './newLook';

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
const initialSetup: HockeySetup = directConfig ? urlSetup : loadHockeySetup();
const newLook = wantsNewLook(location.search);
/** The team of a single player. Only the new look can be asked for the away team. */
const solo: TeamId = newLook && params.get('humans') === 'away' ? 'away' : 'home';

/** The setup of the match on the ice; a rematch reuses it even without storage. */
let current = initialSetup;
/** The controls of the match on the ice. */
let controls: InputManager | null = null;

const OPENING: ScoreSnapshot = { home: 0, away: 0, period: 1, clock: '1:00', phase: 'FACEOFF' };
const renderScorebug = mountScorebug(document.getElementById('scorebug'));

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
/** Leaves a match on the new stage and gives the window back; null in the ordinary look. */
let leaveStage: (() => void) | null = null;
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

/** What the arcade pad does on the ice, for players who hear the buttons instead of seeing them. */
const STAGE_PAD = {
  A: 'A — shoot, or go on',
  B: 'B — pass, or switch skater',
  C: 'C — turbo, or body check',
  START: 'START — pause',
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
 * A match about to start. Whichever look shows it gets this very object, so neither can decide
 * for itself who plays for whom, or with which dice.
 */
interface Match {
  readonly setup: HockeySetup;
  readonly config: MatchConfig;
  readonly input: InputManager;
  /** A menu button started it, and not the address. */
  readonly playerStarted: boolean;
}

/**
 * Boot (or reboot) the match. Reboot replaces the Phaser game cleanly. A match the
 * player asked for (a menu button) also takes the keyboard; a page load does not.
 */
function startMatch(setup: HockeySetup, playerStarted = true): void {
  current = setup;
  document.body.dataset.hockeyMatch = 'on';
  renderPrompt(setup.players);
  renderScorebug(setup, OPENING);
  // Phaser tears the old game down on its next frame. Forget its handle now, so
  // Pause can never reach the finished match while the new one is loading.
  delete (window as unknown as { __mlh?: HockeyDebugHandle }).__mlh;
  game?.destroy?.(true);
  game = null;
  leaveStage?.();
  leaveStage = null;
  if (!host) return;
  const input = createHockeyInput(setup.players);
  controls = input;
  const config = hockeyConfigFor(setup, matchSeed(playerStarted), solo);
  const show = newLook ? startOnStage : startInPage;
  show(host, { setup, config, input, playerStarted });
}

function startInPage(rink: HTMLElement, { setup, config, input, playerStarted }: Match): void {
  game = bootHockey(rink, {
    config,
    input,
    audioSink: audio,
    reducedMotion: reduced,
    onScore: (snap) => renderScorebug(setup, snap),
    onPauseToggle: togglePause,
    onMatchEnd: (result) => {
      document.body.dataset.hockeyMatch = 'over';
      overlay.showResults({
        ...result,
        homeName: getFaction(setup.home).name,
        awayName: getFaction(setup.away).name,
        players: setup.players,
      });
    },
  });
  game.events.once('ready', relayout);
  game.scale?.on?.('resize', relayout);
  setTimeout(relayout, 0);
  if (playerStarted) focusRink();
}

/** The same match behind `?look=new`, or in the page after all when that cannot be loaded. */
function startOnStage(rink: HTMLElement, match: Match): void {
  const { setup, config, input } = match;
  const pad = mountTouchControls({ input, labels: STAGE_PAD });
  const leave = showOnStage({
    pad,
    load: async () => {
      const { loadHockeyStage } = await import('@monster-league/hockey/stage');
      return loadHockeyStage({
        config,
        input,
        audio,
        touch: () => pad.offsetHeight > 0,
        newSeed: () => matchSeed(true),
        onScore: (snap) => renderScorebug(setup, snap),
        onChangeTeams: () => {
          leaveStage?.();
          leaveStage = null;
          document.body.dataset.hockeyMatch = 'over';
          overlay.showSetup();
        },
      });
    },
    instead: () => {
      unmountTouchControls(pad);
      // The ordinary rink has order pads of its own. The page need not keep room for this one.
      document.body.classList.remove('gsn-touch-ready');
      startInPage(rink, match);
    },
  });
  leaveStage = () => {
    leave();
    unmountTouchControls(pad);
  };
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
  solo,
  onFaceoff: (setup) => {
    // Only what the player chose here is theirs to keep. A match link is not.
    saveHockeySetup(setup);
    startMatch(setup);
  },
  onResume: resumeMatch,
  onRestart: () => startMatch(current),
  onBack: () => {
    // Relative, like every other link: the hub serves this site from a sub-path.
    window.location.href = '../';
  },
});

wireOrderPads(document, () => controls);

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

renderPrompt(initialSetup.players);
if (!shouldShowHockeySetup(location.search)) {
  startMatch(initialSetup, false);
} else {
  overlay.showSetup();
  renderScorebug(initialSetup, OPENING);
}

relayout();
window.addEventListener('resize', relayout);
window.addEventListener('orientationchange', relayout);
