/**
 * Onboarding — the first-run controls card and the in-viewport prompt strip.
 *
 * Pure DOM (no Phaser). The prompt strip is `position: fixed` to the bottom of the
 * viewport so the current instruction is visible at any canvas scale (at 1280×720
 * the 2× canvas pushes the control bar below the fold). The controls card is shown
 * on the first huddle, dismissed by key, pad or tap (the press never also picks a
 * play), remembered in `localStorage`, and reopened with `?`/H.
 */

import { getFaction, safeStorage, type FactionId } from '@monster-league/shared-core';

export const SEEN_CONTROLS_KEY = 'mla.football.seenControls';

/** Keys that reopen the card once dismissed (`?` is Shift+/ on most layouts). */
const REOPEN_KEYS = new Set(['?', 'h', 'H']);

const SCROLL_HINT = 'Scroll for more ↓';

export interface Onboarding {
  /** True while the card is up (the scene pauses its clocks meanwhile). */
  isOpen(): boolean;
  /** Consume a controller dismissal just like a key or tap. */
  dismiss(): void;
  /** Update the in-viewport prompt strip text. */
  setPrompt(text: string): void;
  /** Remove the prompt strip, any open card and the capturing key listener.
   *  Does not count as the player having read the card. */
  dispose(): void;
}

export function hasSeenControls(storage: Pick<Storage, 'getItem'> | null): boolean {
  try {
    return storage?.getItem(SEEN_CONTROLS_KEY) === '1';
  } catch {
    return false;
  }
}

/** Who is reading the card and who they are about to play. */
export interface ControlsCardOptions {
  /** Touch players get the on-screen button names instead of keyboard keys. */
  touch?: boolean;
  /** The away team, named in the goal line. */
  opponent?: FactionId;
}

const KEYBOARD_ROWS: [string, string][] = [
  ['Huddle', 'J / K / L call a play'],
  ['Pre-snap', 'L hikes the ball'],
  ['Run', 'WASD run · J dive · L turbo'],
  ['Pass', 'L opens receiver windows · J / K / L throw'],
  ['Kick', 'Hold L, let go mid-meter'],
  ['Defense', 'WASD steer defender · K switch · J dive tackle'],
  ['Sound', 'M mutes / unmutes'],
  ['This card', '? or H reopens it'],
];

const TOUCH_ROWS: [string, string][] = [
  ['Huddle', 'A / B / C call a play'],
  ['Pre-snap', 'C hikes the ball'],
  ['Run', 'D-pad run · A dive · hold C for turbo'],
  ['Pass', 'C opens receiver windows · A / B / C throw'],
  ['Kick', 'Hold C, let go mid-meter'],
  ['Defense', 'D-pad steer defender · B switch · A dive tackle'],
];

/** Short team names used in the How to Play goal line. */
const SHORT_NAMES: Partial<Record<FactionId, string>> = {
  deadskins: 'Stiffs',
};

/** The short franchise name, independent of how many words the full name has. */
function teamName(id: FactionId): string {
  return SHORT_NAMES[id] ?? getFaction(id).name.split(' ').at(-1)!;
}

/** The controls card content: goal, attack direction and the working controls. */
export function buildControlsCard(doc: Document, options: ControlsCardOptions = {}): HTMLElement {
  const { touch = false, opponent = 'deadskins' } = options;
  const card = doc.createElement('div');
  card.className = 'gsn-controls-card';
  card.setAttribute('data-testid', 'controls-card');
  card.setAttribute('role', 'dialog');
  card.setAttribute('aria-label', 'How to play');
  const rows = touch ? TOUCH_ROWS : KEYBOARD_ROWS;
  const keyRows = rows.map(([k, v]) => `<li><b>${k}</b> <span>${v}</span></li>`).join('');
  card.innerHTML =
    '<div class="gsn-controls-card__guide">' +
    '<h2 class="gsn-controls-card__title">HOW TO PLAY</h2>' +
    `<p><b>Goal:</b> score more than the ${teamName(opponent)}. Lose 4 monsters and you forfeit.</p>` +
    '<p><b>Attack:</b> drive <b>→ right</b> toward the glowing arrow in the end zone.</p>' +
    `<ul class="gsn-controls-card__keys">${keyRows}</ul>` +
    '</div>' +
    `<p class="gsn-controls-card__dismiss" data-alternate="${SCROLL_HINT}"><span>${touch ? 'Tap GOT IT to start.' : 'Press any key to start, or A on a pad.'}</span></p>` +
    '<button class="gsn-controls-card__close" type="button" data-testid="controls-close">GOT IT</button>';
  return card;
}

/** Resolve the card options at the moment the card is built, not at mount. */
export type ControlsOptionsSource = ControlsCardOptions | (() => ControlsCardOptions);

/** Mount the prompt strip + controls card. The caller owns `dispose()`. */
export function mountOnboarding(
  doc: Document = document,
  win: Window = window,
  options: ControlsOptionsSource = {},
  releaseInput?: () => void,
): Onboarding {
  const prompt = doc.createElement('div');
  prompt.className = 'gsn-onboard-prompt';
  prompt.setAttribute('data-testid', 'onboard-prompt');
  prompt.setAttribute('role', 'status');
  doc.body.append(prompt);

  let card: HTMLElement | null = null;
  let disposed = false;
  let stopGuide: (() => void) | undefined;

  const removeCard = (): void => {
    stopGuide?.();
    stopGuide = undefined;
    card?.remove();
    card = null;
  };
  /** The player dismissed the card: remember that they have seen it. */
  const close = (): void => {
    if (!card) return;
    releaseInput?.();
    removeCard();
    safeStorage.setItem(SEEN_CONTROLS_KEY, '1');
  };
  const open = (): void => {
    if (card || disposed) return;
    releaseInput?.();
    // Input mode can flip after mount (a hybrid that touches the screen adds the
    // touch class), so the rows are chosen when the card actually opens.
    const resolved = typeof options === 'function' ? options() : options;
    card = buildControlsCard(doc, resolved);
    card.addEventListener('click', close);
    doc.body.append(card);

    // Keep the action visible and tell touch players when a swipe reveals more.
    const guide = card.querySelector<HTMLElement>('.gsn-controls-card__guide')!;
    const hint = card.querySelector<HTMLElement>('.gsn-controls-card__dismiss')!;
    const message = hint.querySelector('span')!;
    const ready = message.textContent!;
    const updateHint = (): void => {
      const more = guide.scrollHeight - guide.clientHeight - guide.scrollTop > 1;
      const text = more ? SCROLL_HINT : ready;
      if (message.textContent === text) return;
      hint.dataset.alternate = more ? ready : SCROLL_HINT;
      message.textContent = text;
    };
    // Font loads and rotation can rewrap the rows even without a window resize.
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updateHint);
    observer?.observe(guide);
    observer?.observe(guide.querySelector('.gsn-controls-card__keys')!);
    guide.addEventListener('scroll', updateHint);
    win.addEventListener('resize', updateHint);
    stopGuide = () => {
      observer?.disconnect();
      guide.removeEventListener('scroll', updateHint);
      win.removeEventListener('resize', updateHint);
    };
    updateHint();
  };

  // Capture phase on `window` runs before the InputManager's bubble listener, so the
  // dismissing key (and every key while the card is up) never reaches the game.
  const onKey = (e: KeyboardEvent): void => {
    if (card) {
      e.preventDefault();
      e.stopImmediatePropagation();
      if (!e.repeat) close();
      return;
    }
    if (REOPEN_KEYS.has(e.key) && !e.repeat) {
      e.stopImmediatePropagation();
      open();
    }
  };
  win.addEventListener('keydown', onKey, true);

  if (!hasSeenControls(safeStorage)) open();

  return {
    isOpen: () => card !== null,
    dismiss: close,
    setPrompt: (text) => {
      if (prompt.textContent !== text) prompt.textContent = text;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      win.removeEventListener('keydown', onKey, true);
      // Not `close()`: a match torn down under an unread card must show it again.
      removeCard();
      prompt.remove();
    },
  };
}
