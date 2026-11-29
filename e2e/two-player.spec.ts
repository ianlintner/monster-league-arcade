import { type Page } from '@playwright/test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from './fixtures';
import { trackErrors } from './errors';
import { P1, P2, tap } from './keys';
import { screenshotDir } from './screenshot-path';

/**
 * L4 2P hot-seat: real-keyboard proof that P2 (Arrows + Z/X/C) owns the away
 * team on both sides of the ball and that no CPU coach ever calls a play.
 * Every action is a key/tap; `window.__mlf` is read-only evidence.
 */
test.use({ viewport: { width: 1280, height: 720 } });
test.setTimeout(240_000);

interface Snap {
  mode: string;
  phase: string;
  down: number;
  possession: string;
  players: number;
  controllers: { home: string; away: string };
  cpuPlayId: string | null;
  carrierId: string | null;
  carrierX: number | null;
  awayCharges: number;
  activeEffects: string[];
}

const snap = (page: Page): Promise<Snap> =>
  page.evaluate(() => {
    const h = (window as unknown as { __mlf?: Record<string, unknown> }).__mlf ?? {};
    const s = h.session as
      | {
          phase?: string;
          half?: number;
          effects?: { active?: string[] };
          charges?: { remaining(team: string, half: number): string[] };
        }
      | undefined;
    const actors = (h.actors ?? []) as { id: string; x: number }[];
    const carrierId = (h.carrierId as string | null) ?? null;
    const setup = (h.setup as (() => { players: number }) | undefined)?.();
    return {
      mode: String(h.mode ?? ''),
      phase: String(s?.phase ?? ''),
      down: Number(h.down ?? 0),
      possession: String(h.possession ?? ''),
      players: Number(setup?.players ?? 0),
      controllers: (h.controllers as (() => { home: string; away: string }) | undefined)?.() ?? {
        home: '?',
        away: '?',
      },
      cpuPlayId: (h.cpuPlayId as string | null) ?? null,
      carrierId,
      carrierX: actors.find((a) => a.id === carrierId)?.x ?? null,
      awayCharges: s?.charges && s.half ? s.charges.remaining('away', s.half).length : 0,
      activeEffects: s?.effects?.active ?? [],
    };
  });

const mode = async (page: Page): Promise<string> => (await snap(page)).mode;

/** Track every non-null `cpuPlayId` seen during the match (read-only watcher). */
async function watchCpu(page: Page): Promise<void> {
  await page.evaluate(() => {
    const watch: { cpuCalls: string[] } = { cpuCalls: [] };
    (window as unknown as { __twoPWatch: typeof watch }).__twoPWatch = watch;
    window.setInterval(() => {
      const h = (window as unknown as { __mlf?: { cpuPlayId?: string | null } }).__mlf;
      if (h?.cpuPlayId) watch.cpuCalls.push(h.cpuPlayId);
    }, 16);
  });
}

/** P1 drives one home down with real J/L keys; returns once the whistle clears. */
async function playHomeDown(page: Page): Promise<void> {
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('PICK');
  const s = await snap(page);
  await tap(page, s.down >= 4 ? P1.C : P1.A);
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('PRE_SNAP');
  await tap(page, P1.C); // hike
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('LIVE');
  await page.keyboard.down(P1.right);
  await page.waitForTimeout(700);
  await page.keyboard.up(P1.right);
  await expect.poll(async () => mode(page), { timeout: 20_000 }).not.toBe('LIVE');
  await page.waitForTimeout(120);
}

test('2P hot-seat: P2 calls, snaps and steers the away team; CPU never coaches', async ({
  page,
}) => {
  const errors = trackErrors(page);
  await page.goto('/football/?players=2&quarter=30');
  await expect(page.locator('#game canvas')).toBeVisible();
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('PICK');
  expect((await snap(page)).players).toBe(2);
  await watchCpu(page);

  // Home opening drive belongs to P1: the prompt uses J/K/L, never Z/X/C.
  expect((await snap(page)).controllers).toEqual({ home: 'P1', away: 'P2' });
  await expect(page.locator('.gsn-control-bar__prompt')).toContainText('P1');
  await expect(page.locator('.gsn-control-bar__prompt')).toContainText('[A=J]');
  expect((await snap(page)).possession).toBe('home');

  const deadline = Date.now() + 150_000;
  for (;;) {
    const current = await snap(page);
    if (current.possession === 'away' && current.mode === 'PICK') break;
    expect(Date.now(), 'home possession never flipped in 2P').toBeLessThan(deadline);
    if (current.possession === 'away') {
      // Kickoff/handoff banner may show a transient away flag; wait for its huddle.
      await page.waitForTimeout(100);
      continue;
    }
    await playHomeDown(page);
  }

  // Change of possession: the SAME keyboard now belongs to P2 for the away team.
  const prompt = page.locator('.gsn-control-bar__prompt');
  await expect(prompt).toContainText('P2');
  await expect(prompt).toContainText('[A=Z]');
  await expect(page.getByTestId('huddle-player')).toContainText('P2');
  writeFileSync(
    join(screenshotDir, 'mlleague-2p.png'),
    await page.screenshot({ animations: 'disabled' }),
  );

  await tap(page, P2.A); // play call with Z
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('PRE_SNAP');
  await expect(prompt).toContainText('[C=C] Hike');
  expect((await snap(page)).cpuPlayId).toBeNull();

  const before = (await snap(page)).awayCharges;
  expect(before).toBeGreaterThan(0);
  // P2 nasty combo Z → C → Z (A → C → A) spends one away charge.
  await tap(page, P2.A);
  await page.waitForTimeout(120);
  await tap(page, P2.C);
  await page.waitForTimeout(120);
  await tap(page, P2.A);
  await expect
    .poll(async () => (await snap(page)).activeEffects.join(','), { timeout: 5_000 })
    .toMatch(/DYNAMITE_PITCH|PUMPKIN_BOMB_PASS/);
  expect((await snap(page)).awayCharges).toBe(before - 1);

  await tap(page, P2.C); // hike with C
  await expect.poll(async () => mode(page), { timeout: 10_000 }).toBe('LIVE');
  const startX = (await snap(page)).carrierX;
  expect(startX).not.toBeNull();
  await page.keyboard.down(P2.right);
  let maxX = startX!;
  for (let i = 0; i < 10; i += 1) {
    await page.waitForTimeout(90);
    const x = (await snap(page)).carrierX;
    if (x !== null) maxX = Math.max(maxX, x);
  }
  await page.keyboard.up(P2.right);
  expect(maxX, 'away carrier must move toward +x when P2 holds ArrowRight').toBeGreaterThan(
    startX! + 0.5,
  );

  const cpuCalls = await page.evaluate(
    () => (window as unknown as { __twoPWatch: { cpuCalls: string[] } }).__twoPWatch.cpuCalls,
  );
  expect(cpuCalls, 'no CPU coach may call a play in 2P').toEqual([]);
  expect((await snap(page)).cpuPlayId).toBeNull();
  expect(errors).toEqual([]);
});
