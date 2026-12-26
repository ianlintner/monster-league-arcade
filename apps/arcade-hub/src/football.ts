import { AudioManager, InputManager, mountTouchControls } from '@monster-league/shared-core';
import { initChrome } from './chrome';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import {
  bootFootball,
  buildScorebug,
  discardBowlRun,
  loadSavedSetup,
  mountBracketScreen,
  mountSetupScreen,
  nextHumanMatch,
  normalizeSetup,
  readBowlRun,
  recordHumanResult,
  saveSetup,
  setupFromSearch,
  shouldShowSetup,
  simulateRemaining,
  startBowlRun,
  writeBowlRun,
  type BowlHandoff,
  type BowlRun,
  type MatchSetup,
} from '@monster-league/football';
import type { HudState } from '@monster-league/football';

initChrome();

// Mount the enriched GSN 66.6 scorebug at boot; MatchScene syncs its live value
// cells (score, clock, play clock, down/distance, casualty skulls, bribe badge)
// in place every frame via the debug-handle session state. The setup screen
// (or the L2 query seam) decides which factions the scorebug starts with.
function initialHud(setup: MatchSetup): HudState {
  return {
    home: { faction: setup.home, score: 0, casualties: 0 },
    away: { faction: setup.away, score: 0, casualties: 0 },
    quarter: 1,
    clockSeconds: 180,
    playClockSeconds: 25,
    possession: 'home',
    down: 1,
    yardsToGo: 10,
    los: 25,
    bribedRefTeam: null,
    demonRefActive: false,
    availableNasties: ['PUMPKIN_BOMB_PASS', 'DYNAMITE_PITCH', 'BRIBE_REF'],
    banner: '',
    difficulty: setup.difficulty,
  };
}

// One AudioManager for the page. No AudioContext exists until the first real
// gesture (keydown/pointer/gamepad) unlocks it, so autoplay policy is respected.
const audio = new AudioManager();
unlockOnFirstGesture(audio); // before the first-run card's capture handler
audio.attachAutoUnlock();
wireMuteControls(audio);

const host = document.getElementById('game');
const storage = window.localStorage;
let game: ReturnType<typeof bootFootball> | null = null;
let activeScreen: { close(): void } | null = null;
/** Watches the live HUD rows so a height change (ref badge, wrapped prompt, banner) re-fits the field. */
let hudObserver: ResizeObserver | null = null;
const urlSetup = setupFromSearch(window.location.search);
const bowlEntry = new URLSearchParams(window.location.search).get('mode') === 'bowl';

/** Tear down the previous match before showing a setup or bracket screen. */
function stopMatch(): void {
  document.body.classList.remove('gsn-match-live');
  window.removeEventListener('resize', fitField);
  hudObserver?.disconnect();
  hudObserver = null;
  game?.destroy(true);
  game = null;
  document.querySelectorAll('[data-testid="touch-controls"]').forEach((node) => node.remove());
  document.getElementById('banner')?.replaceChildren();
  if (host) {
    host.hidden = true;
    host.replaceChildren();
  }
}

function closeScreen(): void {
  activeScreen?.close();
  activeScreen = null;
}

function startMatch(setup: MatchSetup, bowl?: BowlHandoff): void {
  closeScreen();
  saveSetup(setup, storage);
  document.body.classList.add('gsn-match-live');
  document.getElementById('scorebug')?.replaceChildren(buildScorebug(initialHud(setup)));
  if (!host) return;
  host.hidden = false;
  // One manager per page: the scene polls it, the on-screen pad presses it, and
  // the keyboard listener the scene attaches feeds the same instance.
  const input = new InputManager();
  mountTouchControls({ input });
  game = bootFootball(host, {
    production: import.meta.env.PROD,
    audio,
    input,
    setup,
    bowl: bowl ?? null,
  });
  // Phaser mounts the canvas synchronously; defer one frame for the scale pass.
  requestAnimationFrame(() => {
    fitField();
    window.addEventListener('resize', fitField);
    observeLiveHud();
  });
}

/** Display the setup screen, including the L6 Monster Bowl mode switch. */
function showSetup(): void {
  stopMatch();
  closeScreen();
  const setupHost = document.getElementById('setup');
  if (!setupHost) return;
  activeScreen = mountSetupScreen({
    host: setupHost,
    initial: loadSavedSetup(storage) ?? urlSetup,
    initialMode: bowlEntry ? 'bowl' : undefined,
    onKickoff: (setup, mode) => {
      if (mode !== 'bowl') {
        startMatch(setup);
        return;
      }
      const run = startBowlRun(setup.home, { difficulty: setup.difficulty, arena: 'home' });
      writeBowlRun(run, storage);
      showBracket(run);
    },
  });
}

/** Display a bowl run's bracket and own every button's side effect. */
function showBracket(run: BowlRun, resume = false): void {
  stopMatch();
  closeScreen();
  const setupHost = document.getElementById('setup');
  if (!setupHost) return;
  activeScreen = mountBracketScreen({
    host: setupHost,
    run,
    resume,
    onPrimary: () => {
      if (resume) {
        showBracket(run);
        return;
      }
      if (run.stage === 'complete') {
        discardBowlRun(storage);
        showSetup();
        return;
      }
      if (run.stage === 'eliminated') {
        const done = simulateRemaining(run);
        writeBowlRun(done, storage);
        showBracket(done);
        return;
      }
      const next = nextHumanMatch(run);
      if (!next) {
        showBracket(run);
        return;
      }
      const setup = normalizeSetup({
        home: next.home,
        away: next.away,
        arena: next.arena,
        players: 1,
        difficulty: run.difficulty,
      });
      startMatch(setup, {
        slot: next.slot,
        // The run owns the accumulated MVP total. Each match starts the scene
        // with an EMPTY tally so it reports only this match's delta, which
        // `recordHumanResult` merges into `run.mvpTally` exactly once. Seeding
        // this with the running total double-counts every score from the semi.
        tally: {},
        onComplete: (result) => {
          const updated = recordHumanResult(run, result.homeScore, result.awayScore, result.tally);
          writeBowlRun(updated, storage);
          // Destroy Phaser outside its own update loop.
          requestAnimationFrame(() => showBracket(updated));
        },
      });
    },
    onSecondary: () => {
      discardBowlRun(storage);
      showSetup();
    },
  });
}

const savedRun = readBowlRun(storage);
if (savedRun) {
  showBracket(savedRun, true);
} else if (host && shouldShowSetup(window.location.search, storage)) {
  showSetup();
} else {
  startMatch(urlSetup);
}

// Integer-scale the 640×360 backing canvas to the largest nearest-neighbour
// multiple that fits both viewport and bezel (e.g. 2x at a roomy 1280-wide
// stage); the CRT cup uses pixelated rendering, so non-integer CSS scaling would
// smear the 48×48 sprites. When the integer step would overflow the bezel —
// 2x = 1280px inside a ~1100px bezel at a 1280px viewport — fall back to a
// fluid fit; a smeared field is better than a document horizontal scrollbar.
// Phaser runs `Scale.NONE`, so it never touches the canvas style — only the
// 640 attribute size — and this routine owns the CSS dimensions. Re-run on
// resize so a widened window re-targets the next integer step.
const CANVAS_BACKING_W = 640;
const CANVAS_BACKING_H = 360;
function applyIntegerScale(): void {
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas');
  if (!canvas || !host) return;
  const availW = Math.min(window.innerWidth, document.documentElement.clientWidth);
  let availH = Math.min(window.innerHeight, document.documentElement.clientHeight);
  // Landscape phone: leave room for the compact top strip so the 16:9 field
  // stays fully on screen instead of pushing the touch pad below the fold.
  if (document.body.classList.contains('gsn-match-live') && availH <= 500) {
    const strip =
      document.getElementById('scorebug')?.getBoundingClientRect().bottom ??
      document.querySelector('.gsn-header')?.getBoundingClientRect().bottom ??
      0;
    availH = Math.max(240, availH - strip - 18);
    // The field is the star in landscape: size it from the remaining height
    // and keep its 16:9 ratio, rather than stretching to the bezel's width.
    // Clamp by the bezel's usable width too: on a narrow landscape phone the
    // height-derived width (e.g. 633px at 667x390) would exceed the viewport
    // and produce a horizontal scrollbar despite the 100dvh CSS rule.
    const bezelStyle = getComputedStyle(host);
    const bezelInnerW =
      host.clientWidth -
      parseFloat(bezelStyle.paddingLeft) -
      parseFloat(bezelStyle.paddingRight) -
      parseFloat(bezelStyle.borderLeftWidth) -
      parseFloat(bezelStyle.borderRightWidth);
    const maxFieldW = Math.max(240, Math.min(availW, bezelInnerW > 0 ? bezelInnerW : availW));
    const fieldH = Math.max(
      160,
      Math.min(availH, Math.round((maxFieldW * CANVAS_BACKING_H) / CANVAS_BACKING_W)),
    );
    host.style.width = '';
    canvas.style.maxWidth = '100%';
    canvas.style.width = `${Math.round((fieldH * CANVAS_BACKING_W) / CANVAS_BACKING_H)}px`;
    canvas.style.height = `${fieldH}px`;
    return;
  }
  const widthScale = Math.floor(availW / CANVAS_BACKING_W);
  const heightScale = Math.floor(availH / CANVAS_BACKING_H);
  const scale = Math.max(1, Math.min(widthScale, Math.max(1, heightScale)));

  // The bezel is a shrink-to-fit flex item: without an explicit width it collapses
  // to the canvas's 640px intrinsic size. Fill the stage so a fluid canvas has room.
  host.style.width = '100%';
  const bezelStyle = getComputedStyle(host);
  const bezelInnerW =
    host.clientWidth - parseFloat(bezelStyle.paddingLeft) - parseFloat(bezelStyle.paddingRight);

  if (
    scale >= 1 &&
    widthScale >= 1 &&
    heightScale >= 1 &&
    CANVAS_BACKING_W * scale <= bezelInnerW
  ) {
    // Integer-scale to the largest nearest-neighbour multiple that fits. Reverts
    // the shared `max-width:100%` clamp so the integer-sized canvas isn't smeared.
    host.style.width = '';
    canvas.style.maxWidth = 'none';
    canvas.style.width = `${CANVAS_BACKING_W * scale}px`;
    canvas.style.height = `${CANVAS_BACKING_H * scale}px`;
    return;
  }

  // Narrow/short viewport (< 640 wide), or an integer scale that would overflow
  // the bezel: fit the bezel's content width exactly.
  canvas.style.maxWidth = '100%';
  canvas.style.width = bezelInnerW > 0 ? `${bezelInnerW}px` : '100%';
  canvas.style.height = 'auto';
}

/** Room kept under the field for the play-result banner and the pinned prompt. */
const DESKTOP_FOOTER_PX = 98;

/** Smallest field height we will shrink to before accepting a scroll instead. */
const MIN_FIELD_HEIGHT = 180;

function fitField(): void {
  applyIntegerScale();
  keepFieldOnScreen();
}

/**
 * Watch every row that can change the footer reserve while a match is live: the
 * scorebug (the ref-status badge appears/disappears), the banner host, the pinned
 * prompt and the control bar. A ResizeObserver callback fires after layout, so
 * `keepFieldOnScreen` measures the new heights instead of the old constant.
 */
function observeLiveHud(): void {
  if (typeof ResizeObserver === 'undefined') return;
  hudObserver?.disconnect();
  hudObserver = new ResizeObserver(() => fitField());
  const targets = [
    document.getElementById('scorebug'),
    document.getElementById('banner'),
    document.querySelector('.gsn-onboard-prompt'),
    document.querySelector('.gsn-control-bar'),
  ];
  for (const el of targets) if (el) hudObserver.observe(el);
}

/**
 * How much vertical room the desktop layout must leave free below the field: the
 * pinned prompt strip (fixed to the bottom of the viewport) plus, when one is
 * showing, the play-result banner above it. Measured live so a tall HUD row (the
 * ref-status badge, a wrapped prompt, a two-line banner) cannot push the result
 * under the prompt, as a fixed constant could.
 */
function desktopFooterReserve(): number {
  const prompt = document.querySelector<HTMLElement>('[data-testid="onboard-prompt"]');
  const promptTop =
    prompt && prompt.getClientRects().length > 0
      ? window.innerHeight - prompt.getBoundingClientRect().top
      : 0;
  const banner = document.querySelector<HTMLElement>('#banner > .gsn-banner--kinetic');
  const bannerH = banner ? banner.offsetHeight + 8 : 0;
  return Math.max(DESKTOP_FOOTER_PX, promptTop + bannerH + 8);
}

/**
 * Mouse-and-keyboard screens only (phones have their own layouts): when the field
 * (plus whatever the control bar / banner / pinned prompt need underneath) would
 * run off the bottom of the window, shrink the field to the height that is left.
 * A laptop player otherwise loses the lower rows of the field and every play
 * result below the fold.
 */
function keepFieldOnScreen(): void {
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas');
  if (!canvas || !host || !window.matchMedia('(min-width: 641px) and (pointer: fine)').matches)
    return;
  const field = canvas.getBoundingClientRect();
  const top = field.top + window.scrollY;
  const bezelBottom = host.getBoundingClientRect().bottom - field.bottom;
  const room = Math.floor(
    window.innerHeight - top - bezelBottom - desktopFooterReserve(),
  );
  const height = Math.max(MIN_FIELD_HEIGHT, room);
  if (field.height <= height) return;
  host.style.width = '';
  canvas.style.height = `${height}px`;
  canvas.style.width = `${Math.round((height * CANVAS_BACKING_W) / CANVAS_BACKING_H)}px`;
}
