/**
 * Somebody who plays the new look, with real keys or with real fingers. The fingers know no more than
 * the picture shows: they go where a button is drawn at this moment, and nowhere when there is none.
 */
import { expect, type Page } from '@playwright/test';
import { Touch } from './hockey-hands';
import { P1 } from './keys';

export type Button = 'A' | 'B' | 'C' | 'START';
export type Way = 'up' | 'down' | 'left' | 'right';
interface Point {
  x: number;
  y: number;
}

export interface Hands {
  /** Press and let go, for as long as a thumb does. */
  press(button: Button): Promise<void>;
  /** Keep a button down, or let go of it. */
  hold(button: Button, down: boolean): Promise<void>;
  /** Push the stick, or let go of it with no way at all. */
  steer(...ways: Way[]): Promise<void>;
}

/** Milliseconds that a finger stays down. */
const PRESS = 70;

export function onKeys(page: Page): Hands {
  const held = new Set<string>();
  const set = async (key: string, down: boolean): Promise<void> => {
    if (down === held.has(key)) return;
    if (down) held.add(key);
    else held.delete(key);
    await page.keyboard[down ? 'down' : 'up'](key);
  };
  return {
    async press(button) {
      await set(P1[button], true);
      await page.waitForTimeout(PRESS);
      await set(P1[button], false);
    },
    hold: (button, down) => set(P1[button], down),
    async steer(...ways) {
      for (const way of ['up', 'down', 'left', 'right'] as const) {
        await set(P1[way], ways.includes(way));
      }
    },
  };
}

/** What `window.__screen` tells, as far as a finger needs it. */
interface Offer {
  readonly grid: { scale: number; dpr: number };
  readonly hots: readonly { id: string; seen: { x: number; y: number; w: number; h: number } }[];
  readonly pad: { stick: Point & { r: number }; buttons: Record<string, Point> } | null;
}

/** Where a button is drawn right now, in pixels of the page. */
export const drawnAt = (page: Page, button: string): Promise<Point | null> =>
  page.evaluate((id) => {
    const { __screen: screen } = window as unknown as { __screen?: Offer };
    const picture = document.querySelector('[data-testid="stage"]')?.getBoundingClientRect();
    if (!screen || !picture) return null;
    const { grid, hots, pad } = screen;
    const css = grid.scale / grid.dpr;
    const place = ({ x, y }: { x: number; y: number }) => ({
      x: picture.x + x * css,
      y: picture.y + y * css,
    });
    if (id === 'stick') return pad && place(pad.stick);
    const round = pad?.buttons[id];
    if (round) return place(round);
    const target = hots.find((hot) => hot.id === id)?.seen;
    return target ? place({ x: target.x + target.w / 2, y: target.y + target.h / 2 }) : null;
  }, button);

/** Two thumbs on the glass. Pressing something that is not there fails. */
export interface Thumbs extends Hands {
  /** Touch anything the picture offers, by its name: a button, or a line of a menu. */
  tap(target: string): Promise<void>;
}

export async function onGlass(page: Page): Promise<Thumbs> {
  const touch = new Touch(await page.context().newCDPSession(page));
  const [LEFT, RIGHT] = [1, 2];
  let stick: Point | null = null;
  const find = async (button: string): Promise<Point> => {
    let at: Point | null = null;
    await expect
      .poll(async () => (at = await drawnAt(page, button)), { message: button })
      .not.toBe(null);
    return at!;
  };
  const tap = async (target: string): Promise<void> => {
    await touch.put(RIGHT, await find(target));
    await page.waitForTimeout(PRESS);
    await touch.lift(RIGHT);
  };
  return {
    tap,
    press: tap,
    async hold(button, down) {
      if (down) await touch.put(RIGHT, await find(button));
      else await touch.lift(RIGHT);
    },
    async steer(...ways) {
      if (!ways.length) {
        stick = null;
        return touch.lift(LEFT);
      }
      if (!stick) {
        stick = await drawnAt(page, 'stick');
        if (!stick) return;
        await touch.put(LEFT, stick);
      }
      const push = (one: Way, other: Way): number =>
        (ways.includes(one) ? 45 : 0) - (ways.includes(other) ? 45 : 0);
      await touch.put(LEFT, {
        x: stick.x + push('right', 'left'),
        y: stick.y + push('down', 'up'),
      });
    },
  };
}

/** What a player of football sees at a glance. */
export interface Glance {
  mode: string;
  /** Cards are up and can be chosen. */
  choosing: boolean;
  /** Half time or the final score has the whole picture. */
  covers: boolean;
  over: boolean;
  quarter: number;
  down: number;
  mine: boolean;
  score: { home: number; away: number };
  pass: boolean;
  kick: boolean;
  /** The letters are over the receivers. */
  windows: boolean;
  /** What the last play was by the rules, like RUN, and whether the ball changed hands. */
  last: { kind: string; turnover: boolean; points: boolean } | null;
}

/** Null while there is no match. */
export const glance = (page: Page): Promise<Glance | null> =>
  page.evaluate(() => {
    interface Session {
      phase: string;
      quarter: number;
      down: number;
      possession: 'home' | 'away';
      score: { home: number; away: number };
      selectedOffensePlayId: string | null;
      lastResult: { kind: string; turnover: boolean; scoringTeam?: string | null } | null;
    }
    const { __mlf: match, __stage: stage } = window as unknown as {
      __mlf?: { mode: string; isPassPlay: boolean; windowsOpen: boolean; session: Session };
      __stage?: { ui: { choosing: boolean; covers: boolean } };
    };
    if (!match || !stage || !document.querySelector('[data-testid="stage"]')) return null;
    const { session, mode } = match;
    const last = session.lastResult;
    return {
      mode,
      choosing: stage.ui.choosing,
      covers: stage.ui.covers,
      over: session.phase === 'GAME_OVER' && stage.ui.covers,
      quarter: session.quarter,
      down: session.down,
      mine: session.possession === 'home',
      score: { ...session.score },
      pass: match.isPassPlay,
      kick: /^(PUNT|FIELD_GOAL)$/.test(session.selectedOffensePlayId ?? ''),
      windows: match.windowsOpen,
      last: last && {
        kind: last.kind,
        turnover: last.turnover,
        points: Boolean(last.scoringTeam),
      },
    };
  });

/** What the hidden text next to the picture says, which is what a banner or a menu shows. */
export const heard = (page: Page): Promise<string> =>
  page.getByTestId('ui16-live').evaluate((live) => live.textContent ?? '');

/** Asks whether cards are up and can be chosen. */
export const choosing = (page: Page) => async (): Promise<boolean | undefined> =>
  (await glance(page))?.choosing;

/** From the title of football to the first cards. `look` is called on every screen on the way. */
export async function toTheCards(
  page: Page,
  hands: Hands,
  look: (screen: string) => Promise<void> = async () => {},
): Promise<void> {
  await expect.poll(() => heard(page), { timeout: 20_000 }).toMatch(/^Monster League/);
  await look('title');
  await hands.press('START');
  await expect.poll(() => heard(page)).toMatch(/^Pick your team/);
  await look('teams');
  await hands.press('A');
  await expect.poll(() => heard(page)).toMatch(/ against /);
  await look('match-up');
  await hands.press('A');
  await expect.poll(choosing(page), { timeout: 15_000 }).toBe(true);
  await look('cards');
}

/**
 * Play on until something is so: call a play, snap, run or throw, and on to the next one. A person
 * would do no better than look and press, and that is all this does.
 */
export async function playUntil(
  page: Page,
  hands: Hands,
  done: (now: Glance) => boolean,
  seconds = 120,
): Promise<Glance> {
  const end = Date.now() + seconds * 1000;
  let calls = 0;
  let busy = '';
  let since = Date.now();
  for (;;) {
    const now = await glance(page);
    if (now && done(now)) {
      await hands.steer();
      return now;
    }
    if (Date.now() > end) throw new Error(`after ${seconds} s still ${JSON.stringify(now)}`);
    if (now && now.mode !== busy) [busy, since] = [now.mode, Date.now()];
    const waited = Date.now() - since;
    if (!now) await page.waitForTimeout(50);
    else if (now.covers) await hands.press('A');
    else if (now.choosing) {
      await hands.steer();
      // two runs and a pass; on fourth down the third card goes for it
      await hands.press(
        now.mine && now.down === 4 ? 'C' : (['A', 'C', 'A'] as const)[calls++ % 3]!,
      );
      await expect.poll(async () => (await glance(page))?.choosing).not.toBe(true);
    } else if (now.mode === 'PRE_SNAP' && now.mine) await hands.press('C');
    else if (now.mode === 'LIVE' && now.mine) {
      if (now.kick) {
        await hands.hold('C', true);
        await page.waitForTimeout(500);
        await hands.hold('C', false);
      } else if (!now.pass) await hands.steer('up');
      else if (now.windows) await hands.press((['A', 'B', 'C'] as const)[calls % 3]!);
      else if (waited > 700) await hands.press('C');
    } else if (now.mode === 'LIVE') await hands.steer('down');
    else await hands.steer();
    await page.waitForTimeout(40);
  }
}
