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

function begin() {
  const code = later<string>();
  const pictures = later<void>();
  const [stop, instead] = [vi.fn(), vi.fn()];
  const leave = showOnStage({
    pad: document.createElement('div'),
    load: () => code.promise,
    start: async () => {
      await pictures.promise;
      return stop;
    },
    instead,
  });
  return { code, pictures, stop, instead, leave };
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

  it('is asked for by the address', () => {
    expect(wantsNewLook('?home=ghouls&look=new')).toBe(true);
    expect(wantsNewLook('?look=old')).toBe(false);
    expect(wantsNewLook('')).toBe(false);
  });

  it('fills the window as long as it lasts', async () => {
    const { code, pictures, stop, instead, leave } = begin();
    await settled();
    expect(open()).toBe(false);
    code.resolve('code');
    await settled();
    expect(open()).toBe(true);
    expect(document.querySelector('.stage-host')!.textContent).toBe('LOADING');
    pictures.resolve();
    await settled();
    expect(document.querySelector('.stage-host')!.textContent).toBe('');
    leave();
    leave();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(open()).toBe(false);
    expect(count('.stage-host')).toBe(0);
    expect(instead).toHaveBeenCalledTimes(0);
    expect(count(NOTICE)).toBe(0);
  });

  it.each(['code', 'pictures'] as const)('is the ordinary one when its %s fail', async (what) => {
    const { code, pictures, instead } = begin();
    if (what === 'pictures') code.resolve('code');
    await settled();
    (what === 'code' ? code : pictures).reject(new Error('HTTP 503'));
    await settled();
    expect(instead).toHaveBeenCalledTimes(1);
    expect(open()).toBe(false);
    expect(count('.stage-host')).toBe(0);
    expect(document.querySelector(NOTICE)!.textContent).toMatch(/could not be loaded/);
  });

  it('is the ordinary one when its pictures hang, and stays so when they come after all', async () => {
    vi.useFakeTimers();
    const { code, pictures, stop, instead } = begin();
    code.resolve('code');
    await import('./stagePage');
    await vi.advanceTimersByTimeAsync(29_000);
    expect(open()).toBe(true);
    expect(instead).toHaveBeenCalledTimes(0);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(open()).toBe(false);
    expect(instead).toHaveBeenCalledTimes(1);
    pictures.resolve();
    await vi.advanceTimersByTimeAsync(100);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(open()).toBe(false);
  });

  it('is not disturbed any more once it runs', async () => {
    vi.useFakeTimers();
    const { code, pictures, stop, instead } = begin();
    code.resolve('code');
    pictures.resolve();
    await import('./stagePage');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(open()).toBe(true);
    expect(instead).toHaveBeenCalledTimes(0);
    expect(stop).toHaveBeenCalledTimes(0);
  });

  it('never starts when it was left before its code came', async () => {
    const { code, stop, leave } = begin();
    leave();
    code.resolve('code');
    await settled();
    expect(open()).toBe(false);
    expect(stop).toHaveBeenCalledTimes(0);
  });

  it('does not play on unseen when it was left before its pictures came', async () => {
    const { code, pictures, stop, leave } = begin();
    code.resolve('code');
    await settled();
    leave();
    expect(open()).toBe(false);
    pictures.resolve();
    await settled();
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('starts nothing at all when it was left and then fails', async () => {
    const { code, pictures, instead, leave } = begin();
    code.resolve('code');
    await settled();
    leave();
    pictures.reject(new Error('HTTP 503'));
    await settled();
    expect(instead).toHaveBeenCalledTimes(0);
    expect(count(NOTICE)).toBe(0);
  });
});
