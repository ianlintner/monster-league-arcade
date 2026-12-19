import '@monster-league/shared-core/styles.css';
import { setCrtEnabled, isCrtEnabled } from '@monster-league/shared-core/ui';

const CRT_STORAGE_KEY = 'gsn-crt';

function readCrt(): boolean {
  try {
    return localStorage.getItem(CRT_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function writeCrt(on: boolean): void {
  try {
    localStorage.setItem(CRT_STORAGE_KEY, on ? '1' : '0');
  } catch {
    /* storage unavailable: ignore */
  }
}

/** Paint the visible state (label + LED) on a CRT toggle button. */
function paintCrtButton(btn: HTMLButtonElement, on: boolean): void {
  let label = btn.querySelector<HTMLElement>('.gsn-crt-label');
  if (!label) {
    // Existing pages ship a plain "CRT Scanlines" text node. Replace it with
    // an explicit label so every route shows the same ON/OFF state.
    const original = btn.textContent?.trim() || 'CRT Scanlines';
    btn.textContent = '';
    label = document.createElement('span');
    label.className = 'gsn-crt-label';
    label.textContent = original;
    const led = document.createElement('span');
    led.className = 'gsn-crt-led';
    led.setAttribute('aria-hidden', 'true');
    btn.append(led, label);
  }
  const led = btn.querySelector<HTMLElement>('.gsn-crt-led');
  label.textContent = `CRT Scanlines: ${on ? 'ON' : 'OFF'}`;
  btn.setAttribute('aria-pressed', String(on));
  btn.dataset.crtState = on ? 'on' : 'off';
  if (led) led.dataset.on = String(on);
}

/** Inject the CRT overlay and wire up any `[data-crt-toggle]` button. */
export function initChrome(): void {
  document.body.classList.add('gsn-app');
  const overlay = document.createElement('div');
  overlay.className = 'gsn-crt-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  document.body.append(overlay);

  const saved = readCrt();
  setCrtEnabled(saved);
  document.querySelectorAll<HTMLButtonElement>('[data-crt-toggle]').forEach((btn) => {
    paintCrtButton(btn, saved);
    btn.addEventListener('click', () => {
      setCrtEnabled(!isCrtEnabled());
      paintCrtButton(btn, isCrtEnabled());
      writeCrt(isCrtEnabled());
    });
  });
}
