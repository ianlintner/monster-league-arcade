import {
  AudioManager,
  InputManager,
  mountTouchControls,
  safeStorage,
} from '@monster-league/shared-core';
import { initChrome } from './chrome';
import { unlockOnFirstGesture, wireMuteControls } from './audioControls';
import { startVisit } from './footballVisit';
import { wantsNewLook } from './newLook';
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
const storage = safeStorage;
let game: ReturnType<typeof bootFootball> | null = null;
let activeScreen: { close(): void } | null = null;
/** Stops the live-HUD watchers (see `watchLiveHud`); null when no match is on. */
let stopWatchingHud: (() => void) | null = null;
const urlSetup = setupFromSearch(window.location.search);
const bowlEntry = new URLSearchParams(window.location.search).get('mode') === 'bowl';
/** Leaves a match on the new stage and gives the window back; null in the ordinary look. */
let leaveStage: (() => void) | null = null;

/** Tear down the previous match before showing a setup or bracket screen. */
function stopMatch(): void {
  document.body.classList.remove('gsn-match-live');
  window.removeEventListener('resize', refitForWindow);
  stopWatchingHud?.();
  stopWatchingHud = null;
  game?.destroy(true);
  game = null;
  leaveStage?.();
  leaveStage = null;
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
  // the new look may have other teams by the time it gives up
  const inPage = (chosen = setup): void => startInPage(chosen, bowl);
  if (!wantsNewLook(window.location.search)) inPage();
  else leaveStage = startVisit({ setup, title: false, bowl: bowl ?? null, audio }, inPage);
}

/** A match in the ordinary look, between the bars of the page. */
function startInPage(setup: MatchSetup, bowl?: BowlHandoff): void {
  document.body.classList.add('gsn-match-live');
  document.getElementById('scorebug')?.replaceChildren(buildScorebug(initialHud(setup)));
  if (!host) return;
  host.hidden = false;
  // One manager per page: the scene polls it, the on-screen pad presses it, and
  // the keyboard listener the scene attaches feeds the same instance.
  const input = new InputManager();
  mountTouchControls({ input });
  const production = import.meta.env.PROD;
  game = bootFootball(host, { production, audio, input, setup, bowl: bowl ?? null });
  // Phaser mounts the canvas synchronously; defer one frame for the scale pass.
  requestAnimationFrame(() => {
    refitForWindow();
    window.addEventListener('resize', refitForWindow);
    stopWatchingHud?.();
    stopWatchingHud = watchLiveHud();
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
        // Only what the player chose here is theirs to keep. A match link is not.
        saveSetup(setup, storage);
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

/** A cup that was left, the setup screen, or straight into the match of a link. */
function begin(): void {
  const asks = Boolean(host) && shouldShowSetup(window.location.search, storage);
  // The new look has a title of its own. The cup is still played from the ordinary one.
  const fresh = wantsNewLook(window.location.search) && !bowlEntry;
  const savedRun = fresh ? null : readBowlRun(storage);
  if (savedRun) showBracket(savedRun, true);
  else if (!asks) startMatch(urlSetup);
  else if (fresh)
    leaveStage = startVisit({ setup: urlSetup, title: true, bowl: null, audio }, (chosen) =>
      chosen ? startMatch(chosen) : begin(),
    );
  else showSetup();
}
begin();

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
/** Matches the "Small phone, no room between the thumbs" block in styles.css. */
const SMALL_PHONE_QUERY =
  '(max-width: 559px) and (max-height: 540px) and (pointer: coarse), ' +
  '(max-width: 374px) and (max-height: 600px) and (pointer: coarse)';
/** Thumb pad, the instruction slot above it, and the bezel edges. */
const UPRIGHT_PAD_PX = 196;
function applyIntegerScale(): void {
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas');
  if (!canvas || !host) return;
  const availW = Math.min(window.innerWidth, document.documentElement.clientWidth);
  let availH = Math.min(window.innerHeight, document.documentElement.clientHeight);
  // Landscape phone: leave room for the compact top strip so the 16:9 field
  // stays fully on screen instead of pushing the touch pad below the fold.
  // A small phone held upright also keeps the pad and the instruction slot clear.
  const upright =
    window.innerHeight > window.innerWidth && window.matchMedia(SMALL_PHONE_QUERY).matches;
  if (document.body.classList.contains('gsn-match-live') && (availH <= 500 || upright)) {
    const strip =
      document.getElementById('scorebug')?.getBoundingClientRect().bottom ??
      document.querySelector('.gsn-header')?.getBoundingClientRect().bottom ??
      0;
    availH = Math.max(upright ? 160 : 240, availH - strip - (upright ? UPRIGHT_PAD_PX : 18));
    // The field is the star in landscape: size it from the remaining height
    // and keep its 16:9 ratio, rather than stretching to the bezel's width.
    // Clamp by the bezel's usable width too: on a narrow landscape phone the
    // height-derived width (e.g. 633px at 667x390) would exceed the viewport
    // and produce a horizontal scrollbar despite the 100dvh CSS rule.
    // Measure the bezel at full width: left to shrink around the current canvas it
    // would make every re-fit a little narrower than the last. `clientWidth` already
    // excludes the borders.
    host.style.width = '100%';
    const bezelStyle = getComputedStyle(host);
    const bezelInnerW =
      host.clientWidth - parseFloat(bezelStyle.paddingLeft) - parseFloat(bezelStyle.paddingRight);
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
/** Height of an ordinary result (headline + one line), reserved before the first play. */
const RESULT_BANNER_PX = 46;
/** Clear space between the field, the result banner and the prompt. */
const FOOTER_GAP_PX = 4;
/** Below this the field is no longer playable; let the page scroll instead. */
const MIN_FIELD_HEIGHT = 120;

/** Tallest prompt and result banner seen at this window size. They only grow, so the
 *  field keeps one size from play to play instead of pumping with every banner. */
let promptRoom = 0;
let bannerRoom = RESULT_BANNER_PX;

function fitField(): void {
  applyIntegerScale();
  keepFieldOnScreen();
  positionNastyDrawer();
}

/**
 * Desktop (fine pointer, not a hybrid that took a real touch): pin the pre-snap
 * Dirty Tricks panel into the gap between the scorebug above and the control bar
 * below. CSS alone cannot know where either sits, and fixed `bottom`/`top` values
 * covered text at narrow or short sizes. Inline offsets are cleared off-desktop so
 * the coarse/touch rules own the panel there. Guarded against re-entrancy by only
 * writing changed values.
 */
function positionNastyDrawer(): void {
  const drawer = document.querySelector<HTMLElement>('[data-testid="nasty-presnap-drawer"]');
  if (!drawer) return;
  const desktop =
    !document.body.classList.contains('gsn-touch-ready') &&
    window.matchMedia('(min-width: 641px) and (pointer: fine)').matches;
  if (!desktop || drawer.hidden || drawer.getBoundingClientRect().height === 0) {
    if (drawer.style.top || drawer.style.maxHeight) {
      drawer.style.top = '';
      drawer.style.bottom = '';
      drawer.style.maxHeight = '';
    }
    return;
  }
  const scorebug = document.getElementById('scorebug')?.getBoundingClientRect();
  const controlBar = document
    .querySelector<HTMLElement>('.gsn-control-bar')
    ?.getBoundingClientRect();
  if (!scorebug || !controlBar) return;
  const top = Math.round(scorebug.bottom + 8);
  // Cap to both the control bar and the viewport: at very short heights the
  // page scrolls and the bar sits below the fold, but the panel must stay in it.
  const maxHeight = `${Math.max(0, Math.min(Math.round(controlBar.top - top - 8), window.innerHeight - top - 8))}px`;
  if (drawer.style.top !== `${top}px`) drawer.style.top = `${top}px`;
  if (drawer.style.bottom !== 'auto') drawer.style.bottom = 'auto';
  if (drawer.style.maxHeight !== maxHeight) drawer.style.maxHeight = maxHeight;
}

/** A new window size wraps the text differently: measure the footer from scratch. */
function refitForWindow(): void {
  promptRoom = 0;
  bannerRoom = RESULT_BANNER_PX;
  fitField();
}

/**
 * Re-fit when a HUD row changes height with no window resize: the ref-status badge
 * appears, the prompt or a long result wraps. The prompt strip is mounted by the scene
 * once its art has loaded, well after boot, so pick it up when it joins the page.
 */
function watchLiveHud(): () => void {
  const rows = new ResizeObserver(() => fitField());
  for (const id of ['scorebug', 'banner']) {
    const row = document.getElementById(id);
    if (row) rows.observe(row);
  }
  const controlBar = document.querySelector('.gsn-control-bar');
  if (controlBar) rows.observe(controlBar);
  const drawer = document.querySelector('[data-testid="nasty-presnap-drawer"]');
  if (drawer) rows.observe(drawer);
  let prompt: Element | null = null;
  const findPrompt = (): void => {
    const current = document.querySelector('.gsn-onboard-prompt');
    if (current === prompt) return;
    if (prompt) rows.unobserve(prompt);
    prompt = current;
    if (prompt) rows.observe(prompt);
  };
  const mounts = new MutationObserver(findPrompt);
  mounts.observe(document.body, { childList: true });
  findPrompt();
  return () => {
    rows.disconnect();
    mounts.disconnect();
  };
}

/** Room the desktop layout keeps free under the bezel for the result and the prompt. */
function desktopFooterReserve(): number {
  // The pinned onboard strip is display:none on desktop, so its height is always
  // 0 there; measure the surviving in-flow control bar instead (it wraps taller
  // on narrow windows, and the field must shrink to keep it in view).
  const controlBar = document.querySelector<HTMLElement>('.gsn-control-bar');
  if (controlBar && controlBar.offsetHeight > 0) {
    promptRoom = Math.max(promptRoom, controlBar.offsetHeight);
  }
  const banner = document.querySelector<HTMLElement>('#banner > .gsn-banner--kinetic');
  if (banner) bannerRoom = Math.max(bannerRoom, banner.offsetHeight);
  const stage = host?.parentElement;
  const stageGap = stage ? parseFloat(getComputedStyle(stage).marginBottom) : 0;
  return Math.max(DESKTOP_FOOTER_PX, stageGap + bannerRoom + FOOTER_GAP_PX + promptRoom);
}

/**
 * Mouse-and-keyboard screens only (phones have their own layouts): when the field would
 * run off the bottom of the window, shrink it to the height that is left. A laptop player
 * otherwise loses the lower rows of the field and every play result below the fold.
 */
function keepFieldOnScreen(): void {
  const canvas = host?.querySelector<HTMLCanvasElement>('canvas');
  if (!canvas || !host || !window.matchMedia('(min-width: 641px) and (pointer: fine)').matches)
    return;
  const field = canvas.getBoundingClientRect();
  const top = field.top + window.scrollY;
  const bezelBottom = host.getBoundingClientRect().bottom - field.bottom;
  const room = Math.floor(window.innerHeight - top - bezelBottom - desktopFooterReserve());
  const height = Math.max(MIN_FIELD_HEIGHT, room);
  if (field.height <= height) return;
  host.style.width = '';
  canvas.style.height = `${height}px`;
  canvas.style.width = `${Math.round((height * CANVAS_BACKING_W) / CANVAS_BACKING_H)}px`;
}
