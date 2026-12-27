import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mountHockeyOverlay } from './hockeyScreens';
import type { HockeyOverlayHandle } from './hockeyScreens';

/**
 * The overlay listens for keys on the window in the capture phase, so it can
 * stop gameplay/UI keys before they reach the page. That capture must only
 * apply while one of its own screens is open: a returning player who skips
 * setup never opens it, and its listener must then leave Space on a focused
 * chrome button (and every other page key) alone.
 */
describe('hockey overlay keyboard scoping', () => {
  let host: HTMLElement;
  let mute: HTMLButtonElement;
  let overlay: HockeyOverlayHandle;

  beforeEach(() => {
    document.body.replaceChildren();
    host = document.createElement('div');
    host.hidden = true;
    mute = document.createElement('button');
    mute.dataset.testid = 'mute-toggle';
    let toggles = 0;
    mute.addEventListener('click', () => {
      toggles += 1;
      mute.setAttribute('aria-pressed', String(toggles % 2 === 1));
    });
    document.body.append(mute, host);
  });

  afterEach(() => {
    overlay?.close();
    document.body.replaceChildren();
  });

  function key(code: string): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { code, bubbles: true, cancelable: true });
    (document.activeElement ?? document.body).dispatchEvent(event);
    return event;
  }

  it('leaves page keys alone until a screen is actually open', () => {
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
    // Mounted, never shown (the skip-setup boot path).
    expect(host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!.hidden).toBe(true);
    mute.focus();
    const event = key('Space');
    expect(event.defaultPrevented).toBe(false);
    // J is the overlay's choose key too; it must reach the page as well.
    expect(key('KeyJ').defaultPrevented).toBe(false);
    expect(overlay.kind).toBeNull();
  });

  it('owns the navigation keys once the setup screen is open', () => {
    overlay = mountHockeyOverlay({ host, onFaceoff: () => undefined });
    overlay.showSetup();
    expect(overlay.kind).toBe('setup');
    const down = key('KeyS');
    expect(down.defaultPrevented).toBe(true);
    expect(
      host.querySelector<HTMLElement>('[data-testid="hockey-overlay"]')!.dataset.activeRow,
    ).toBe('away');
    const right = key('KeyD');
    expect(right.defaultPrevented).toBe(true);
    // Back to closed: the page keys belong to the page again.
    overlay.close();
    expect(key('Space').defaultPrevented).toBe(false);
  });
});
