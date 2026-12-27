import { expect, type CDPSession, type Page } from '@playwright/test';
import { playSkater, type RinkView } from '../packages/hockey/src/sim/testPlayer';
import { padStick, padTap } from './gamepad';
import { advance, hockeyState, skipFaceoff, type HockeyWindow } from './hockey-page';

type Order = 'shoot' | 'pass' | 'check' | 'switch';
interface Point {
  x: number;
  y: number;
}

/**
 * A person's hands on the controls. They only ever press keys, buttons or the screen, so
 * whatever they get the match to do went through the page, like it does for a player.
 */
export interface Hands {
  /** Skate this way until told otherwise; {0, 0} lets go. */
  skate(way: Point): Promise<void>;
  /** Press and let go of one order. */
  order(order: Order): Promise<void>;
}

/** Arrow keys, and the keys the control bar names. */
export function onKeyboard(page: Page): Hands {
  const KEYS = { shoot: 'Space', pass: 'KeyE', check: 'ShiftLeft', switch: 'KeyQ' } as const;
  const held = new Set<string>();
  const hold = async (key: string, on: boolean): Promise<void> => {
    if (on === held.has(key)) return;
    if (on) held.add(key);
    else held.delete(key);
    await page.keyboard[on ? 'down' : 'up'](key);
  };
  return {
    async skate({ x, y }) {
      // The nearest of eight ways.
      await hold('ArrowLeft', x < -0.38);
      await hold('ArrowRight', x > 0.38);
      await hold('ArrowUp', y < -0.38);
      await hold('ArrowDown', y > 0.38);
    },
    order: (order) => page.keyboard.press(KEYS[order]),
  };
}

/** The stick and the four face buttons of the simulated controller (`installFakeGamepad`). */
export function onGamepad(page: Page): Hands {
  const BUTTONS = { shoot: 'A', pass: 'B', check: 'C', switch: 'SWITCH' } as const;
  return {
    skate: ({ x, y }) => padStick(page, x, y),
    order: (order) => padTap(page, BUTTONS[order]),
  };
}

/** One finger on the ice, another for the order pads, both down at once when they need to be. */
export async function onTouchScreen(page: Page): Promise<Hands & { touch: Touch }> {
  const touch = new Touch(await page.context().newCDPSession(page));
  const middle = async (testId: string): Promise<Point> => {
    const box = (await page.getByTestId(testId).boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  const pads: Record<Order, Point> = {
    shoot: await middle('pad-shoot'),
    pass: await middle('pad-pass'),
    check: await middle('pad-check'),
    switch: await middle('pad-switch'),
  };
  const ice = (await page.locator('#game canvas').boundingBox())!;
  return {
    touch,
    async skate({ x, y }) {
      if (x === 0 && y === 0) return touch.lift(1);
      const { screen } = await page.evaluate(
        () => (window as HockeyWindow).__mlh!.state().controlled,
      );
      const scale = ice.width / 960;
      const inside = (v: number, low: number, size: number): number =>
        Math.min(low + size - 4, Math.max(low + 4, v));
      await touch.put(1, {
        x: inside(ice.x + screen.x * scale + x * 70, ice.x, ice.width),
        y: inside(ice.y + screen.y * scale + y * 70, ice.y, ice.height),
      });
    },
    async order(order) {
      await touch.put(2, pads[order]);
      await touch.lift(2);
    },
  };
}

/** Real multi-touch: every finger stays down until it is lifted. */
export class Touch {
  private readonly fingers = new Map<number, Point>();
  constructor(private readonly cdp: CDPSession) {}

  /** Put a finger down, or slide it if it is down already. */
  async put(id: number, at: Point): Promise<void> {
    const type = this.fingers.has(id) ? 'touchMove' : 'touchStart';
    this.fingers.set(id, at);
    await this.send(type, [...this.fingers.keys()]);
  }

  async lift(id: number): Promise<void> {
    if (!this.fingers.has(id)) return;
    // The protocol takes an end that names the finger which left.
    await this.send('touchEnd', [id]);
    this.fingers.delete(id);
  }

  private async send(type: 'touchStart' | 'touchMove' | 'touchEnd', ids: number[]): Promise<void> {
    const touchPoints = ids.map((id) => ({ id, ...this.fingers.get(id)! }));
    await this.cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
  }
}

/** Everything a player can see, and how much has happened so far. */
interface View extends RinkView {
  phase: string;
  me: string;
  happened: number;
}

const look = (page: Page): Promise<View> =>
  page.evaluate(() => {
    const h = (window as HockeyWindow).__mlh!;
    const { phase, controlled, puck } = h.state();
    const players = h.skaters().filter((p) => p.penaltyBox <= 0);
    return { phase, puck, players, me: controlled.id, happened: h.events().length };
  });

/** What `me` was seen doing since entry `from`. */
const deeds = (page: Page, from: number, me: string): Promise<string[]> =>
  page.evaluate(
    ([since, who]) =>
      (window as HockeyWindow)
        .__mlh!.events(since as number)
        .filter((e) => e.player === who)
        .map((e) => e.kind),
    [from, me] as const,
  );

/** Play until `done` says so: chase the puck, hit whoever has it, carry it round them and shoot. */
async function playUntil(page: Page, hands: Hands, done: (view: View) => boolean): Promise<View> {
  for (let i = 0; i < 4000; i++) {
    const view = await look(page);
    if (done(view)) return view;
    if (view.phase === 'PLAY') {
      const { move, shoot, check } = playSkater(view, view.me);
      await hands.skate(move);
      if (shoot) await hands.order('shoot');
      if (check) await hands.order('check');
    }
    await advance(page, 6);
  }
  throw new Error('that never happened');
}

/**
 * The other side has a say too: a hit can come first, or the puck is gone again. So a moment
 * that went wrong is tried again. It counts tries and not seconds, which a busy machine eats up.
 */
export async function withinTries(run: () => Promise<void>, tries = 20): Promise<void> {
  for (let left = tries - 1; ; left--) {
    try {
      return await run();
    } catch (error) {
      if (left <= 0) throw error;
    }
  }
}

/** Give one order at a good moment and look at what it did. One that never works fails. */
async function expectOrder(
  page: Page,
  hands: Hands,
  order: Order,
  moment: (view: View) => boolean,
  effect: (before: View, after: View, did: string[]) => void,
): Promise<void> {
  await withinTries(async () => {
    const before = await playUntil(page, hands, moment);
    await hands.order(order);
    await advance(page, 2);
    effect(before, await look(page), await deeds(page, before.happened, before.me));
  });
}

/** Give every order in live play and see that it does what it says. */
export async function expectEveryOrderToWork(page: Page, hands: Hands): Promise<void> {
  const live = (view: View): boolean => view.phase === 'PLAY';
  const count = (did: string[], kind: string): number => did.filter((k) => k === kind).length;
  const mine = (view: View): boolean => live(view) && view.puck.carrier === view.me;

  await expectOrder(page, hands, 'shoot', mine, (before, after, did) => {
    expect(count(did, 'shot'), 'one press, one shot').toBe(1);
    expect(after.puck.carrier, 'a shot releases the puck').not.toBe(before.me);
  });
  await expectOrder(page, hands, 'pass', mine, (before, after, did) => {
    expect(count(did, 'pass'), 'one press, one pass').toBe(1);
    expect(after.puck.carrier, 'a pass leaves the stick').not.toBe(before.me);
  });
  const inReach = (view: View): boolean => live(view) && playSkater(view, view.me).check;
  await expectOrder(page, hands, 'check', inReach, (before, after, did) => {
    expect(count(did, 'check'), 'one press, one check that lands').toBe(1);
    expect(after.puck.carrier, 'it knocks the puck loose').not.toBe(before.puck.carrier);
  });
  // While my team has the puck, its carrier is always mine: there is nobody to switch to.
  const free = (view: View): boolean => live(view) && !view.puck.carrier?.startsWith('home');
  await expectOrder(page, hands, 'switch', free, (before, after) => {
    expect(after.puck.carrier ?? '', 'my team did not get the puck just now').not.toMatch(/^home/);
    expect(after.me, 'switch changes the skater').not.toBe(before.me);
  });
  await hands.skate({ x: 0, y: 0 });
}

/** A new match by hand: from its face-off to the first horn, and SHOOT to end the break. */
export async function playTheFirstPeriod(page: Page, hands: Hands): Promise<void> {
  await skipFaceoff(page);
  await playUntil(page, hands, ({ phase }) => phase === 'PERIOD_END');
  await hands.skate({ x: 0, y: 0 });
  const mine = await page.evaluate(() =>
    (window as HockeyWindow)
      .__mlh!.events()
      .filter((e) => e.team === 'home')
      .map((e) => e.kind),
  );
  expect(mine, 'a whole period has shots in it').toContain('shot');
  await advance(page, 130);
  expect(await hockeyState(page)).toMatchObject({ phase: 'PERIOD_END', period: 1 });
  await hands.order('shoot');
  await advance(page, 2);
  expect(await hockeyState(page)).toMatchObject({ phase: 'FACEOFF', period: 2 });
}
