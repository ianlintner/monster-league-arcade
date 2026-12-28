/** What the browser tests of the workshop share: open a screen, look at it, find its hidden text. */
import { expect, type Locator, type Page } from '@playwright/test';
import { tap } from '../keys';

export interface View {
  screen: string;
  ready: boolean;
  arena: string | null;
  grid: { w: number; h: number; zoom: number; css: number };
  hots: { id: string; seen: Box; box: Box }[];
  cost: number;
  device: string;
  choosing: boolean;
  paused: boolean;
  phase: string | null;
}
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

export const view = (page: Page): Promise<View> =>
  page.evaluate(() => (window as unknown as { __ui16: () => View }).__ui16());

export async function open(page: Page, query: string): Promise<View> {
  await page.goto(`/lab/ui.html?${query}`);
  await page.waitForFunction(
    () => (window as unknown as { __ui16?: () => { ready: boolean } }).__ui16?.().ready === true,
  );
  return view(page);
}

/** The sentence of the screen, what its buttons do, and the field behind it. */
export const words = (page: Page): Locator =>
  page.getByTestId('ui16-live').locator('[role="status"]');
export const actions = (page: Page): Locator => page.getByTestId('ui16-actions');
export const field = (page: Page): Locator => page.getByTestId('field');

/** Wait until a press counts for a card: not in the first moment after the cards have come up. */
export const choosing = (page: Page): Promise<void> =>
  expect.poll(async () => (await view(page)).choosing).toBe(true);

/**
 * Push a direction. It counts only while it is down, so it is held for longer than a frame takes on
 * a slow machine, and not long enough to count twice.
 */
export const push = (page: Page, key: string): Promise<void> => tap(page, key, 100);
