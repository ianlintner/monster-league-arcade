import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { showOnStage, wantsNewLook } from './newLook';

/** A promise that is settled by hand. */
function later<T>() {
  let settle!: { resolve(value: T): void; reject(error: Error): void };
  const promise = new Promise<T>((resolve, reject) => (settle = { resolve, reject }));
  return { promise, ...settle };
}
/**
 * Let everything happen that is ready to. The page around the match is fetched on demand as well,
 * and on a busy machine that takes longer than any fixed time.
 */
const settled = async (): Promise<void> => {
  await import('./stagePage');
  await new Promise((done) => setTimeout(done, 20));
};

const open = (): boolean => document.body.classList.contains('stage-live');
const count = (selector: string): number => document.querySelectorAll(selector).length;
const NOTICE = '[data-testid="look-notice"]';

function begin(start: () => void = vi.fn()) {
  const files = later<void>();
  const [stop, instead] = [vi.fn(), vi.fn()];
  const leave = showOnStage({
    load: async () => {
      await files.promise;
      return () => {
        start();
        return stop;
      };
    },
    instead,
  });
  return { files, start, stop, instead, leave };
}

describe('a match in the new look', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    document.body.replaceChildren();
    document.body.className = '';
  });

  // Has to come first: a failure counts for as long as the page lives, and the tests share one.
  it('is for an address that asks for it, until one has failed', async () => {
    expect(wantsNewLook('?home=ghouls&look=new')).toBe(true);
    expect(wantsNewLook('?look=old')).toBe(false);
    expect(wantsNewLook('')).toBe(false);
    const { files } = begin();
    await settled();
    expect(wantsNewLook('?look=new')).toBe(true);
    files.reject(new Error('HTTP 503'));
    await settled();
    expect(wantsNewLook('?look=new')).toBe(false);
  });

  it('fills the window as long as it lasts, also while it is loading', async () => {
    const { files, start, stop, instead, leave } = begin();
    await settled();
    expect(open()).toBe(true);
    expect(document.querySelector('.stage-host')!.textContent).toBe('LOADING');
    expect(start).toHaveBeenCalledTimes(0);
    files.resolve();
    await settled();
    expect(start).toHaveBeenCalledTimes(1);
    expect(document.querySelector('.stage-host')!.textContent).toBe('');
    leave();
    leave();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(open()).toBe(false);
    expect(count('.stage-host')).toBe(0);
    expect(instead).toHaveBeenCalledTimes(0);
    expect(count(NOTICE)).toBe(0);
  });

  /** The player has the ordinary match, once, and knows why. */
  const expectOrdinary = (instead: ReturnType<typeof vi.fn>): void => {
    expect(open()).toBe(false);
    expect(count('.stage-host')).toBe(0);
    expect(instead).toHaveBeenCalledTimes(1);
    expect(document.querySelector(NOTICE)!.textContent).toMatch(/could not be loaded/);
  };

  it.each([
    ['at once', async () => {}],
    ['after a while', settled],
  ])('is the ordinary one when a file fails %s', async (_, wait) => {
    const { files, start, instead } = begin();
    await wait();
    files.reject(new Error('HTTP 503'));
    await settled();
    expectOrdinary(instead);
    expect(start).toHaveBeenCalledTimes(0);
  });

  it('is the ordinary one when a picture that is needed later does not come', async () => {
    let complain!: (error: unknown) => void;
    const [stop, instead] = [vi.fn(), vi.fn()];
    showOnStage({
      load: async (fail) => {
        complain = fail;
        return () => stop;
      },
      instead,
    });
    await settled();
    expect(open()).toBe(true);
    complain(new Error('HTTP 503'));
    complain(new Error('HTTP 503'));
    expect(stop).toHaveBeenCalledTimes(1);
    expectOrdinary(instead);
  });

  it('is the ordinary one when it cannot start', async () => {
    const { files, instead } = begin(() => {
      throw new Error('no canvas');
    });
    files.resolve();
    await settled();
    expectOrdinary(instead);
  });

  it('is the ordinary one when a file hangs, and stays so when it comes after all', async () => {
    vi.useFakeTimers();
    const { files, start, instead } = begin();
    await import('./stagePage');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(open()).toBe(true);
    expect(instead).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expectOrdinary(instead);
    files.resolve();
    await vi.advanceTimersByTimeAsync(100);
    // Both matches have the same controls: one that only starts to be stopped would take them away.
    expect(start).toHaveBeenCalledTimes(0);
    expectOrdinary(instead);
  });

  it('is not disturbed any more once it runs', async () => {
    vi.useFakeTimers();
    const { files, stop, instead } = begin();
    files.resolve();
    await import('./stagePage');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(open()).toBe(true);
    expect(instead).toHaveBeenCalledTimes(0);
    expect(stop).toHaveBeenCalledTimes(0);
  });

  it.each([
    ['at once', async () => {}],
    ['while it is loading', settled],
  ])('never starts when it was left %s', async (_, wait) => {
    const { files, start, instead, leave } = begin();
    await wait();
    leave();
    files.resolve();
    await settled();
    expect(start).toHaveBeenCalledTimes(0);
    expect(instead).toHaveBeenCalledTimes(0);
    expect(open()).toBe(false);
  });

  it('starts nothing at all when it was left and then fails', async () => {
    const { files, instead, leave } = begin();
    await settled();
    leave();
    files.reject(new Error('HTTP 503'));
    await settled();
    expect(instead).toHaveBeenCalledTimes(0);
    expect(count(NOTICE)).toBe(0);
    expect(open()).toBe(false);
  });
});
