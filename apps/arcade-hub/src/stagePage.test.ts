import { afterEach, describe, expect, it } from 'vitest';
import { openStagePage } from './stagePage';

/** A finger leaves a button. Tells whether the browser may still take it for a tap. */
const lift = (button: HTMLElement): boolean =>
  button.dispatchEvent(new Event('touchend', { bubbles: true, cancelable: true }));

describe('the page around a match on the stage', () => {
  afterEach(() => {
    document.body.replaceChildren();
    document.body.className = '';
  });

  function open() {
    const pad = document.createElement('div');
    const button = document.createElement('button');
    pad.append(button);
    document.body.append(pad);
    return { pad, button, page: openStagePage(pad) };
  }

  it('lets no finger tap what comes to light when it leaves the match', () => {
    const { pad, button, page } = open();
    expect(lift(button)).toBe(true);
    page.close();
    pad.remove();
    expect(lift(button)).toBe(false);
  });

  it('leaves the pad alone when the ordinary match goes on with it', () => {
    const { button, page } = open();
    page.close();
    expect(lift(button)).toBe(true);
  });
});
