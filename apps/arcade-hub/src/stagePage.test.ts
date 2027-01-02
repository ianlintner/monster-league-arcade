import { afterEach, describe, expect, it } from 'vitest';
import { openStagePage } from './stagePage';

/** A finger leaves something. Tells whether the browser may still take it for a tap. */
const lift = (from: HTMLElement): boolean =>
  from.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));

describe('the page around a match on the stage', () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.body.className = '';
  });

  function open() {
    const page = openStagePage();
    const target = document.createElement('div');
    page.host.append(target);
    return { page, target };
  }

  it('lets no finger tap what comes to light when it leaves the match', () => {
    const { page, target } = open();
    expect(lift(target)).toBe(true);
    page.close();
    expect(lift(target)).toBe(false);
  });

  it('gives the window back as it was', () => {
    const { page } = open();
    expect(document.body.classList.contains('stage-live')).toBe(true);
    page.close();
    expect(document.body.childElementCount).toBe(0);
    expect(document.body.className).toBe('');
  });
});
