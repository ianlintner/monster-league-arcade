import { afterEach, describe, expect, it, vi } from 'vitest';
import { initChrome } from './chrome';

describe('initChrome', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    localStorage.clear();
  });

  it('does not throw when localStorage throws SecurityError', () => {
    const err = () => {
      throw new DOMException('denied', 'SecurityError');
    };
    vi.stubGlobal('localStorage', { getItem: err, setItem: err });
    document.body.innerHTML = '<button data-crt-toggle></button>';
    expect(() => initChrome()).not.toThrow();
    const btn = document.querySelector<HTMLButtonElement>('[data-crt-toggle]')!;
    expect(btn.getAttribute('aria-pressed')).toBe('false');
    // An error in a listener goes to the window, never to whoever clicked.
    const failed = vi.fn();
    window.addEventListener('error', failed);
    btn.click();
    window.removeEventListener('error', failed);
    expect(failed).not.toHaveBeenCalled();
    expect(btn.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows a visible ON/OFF label and LED that follow clicks', () => {
    document.body.innerHTML = '<button class="gsn-btn" data-crt-toggle>CRT Scanlines</button>';
    initChrome();
    const btn = document.querySelector<HTMLButtonElement>('[data-crt-toggle]')!;
    expect(btn.textContent).toContain('CRT Scanlines: OFF');
    expect(btn.querySelector('.gsn-crt-led')?.getAttribute('data-on')).toBe('false');
    btn.click();
    expect(btn.textContent).toContain('CRT Scanlines: ON');
    expect(btn.querySelector('.gsn-crt-led')?.getAttribute('data-on')).toBe('true');
    expect(btn.getAttribute('aria-pressed')).toBe('true');
    btn.click();
    expect(btn.textContent).toContain('CRT Scanlines: OFF');
  });
});
