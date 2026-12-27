#!/usr/bin/env node
/**
 * Play a real match on the stage in Chrome, with real keys, and bring back what it looked like:
 * pictures at four window sizes, the script time per frame, and ten seconds of frames for a clip.
 *
 *   npm run build
 *   node tools/stage/record.mjs football OUT_FOLDER pictures stops speed clip
 *
 * The clip is a raw file, gzipped: one byte of red, green and blue per game pixel, frame after
 * frame. `clip.json` next to it has its size and frame rate, ready for ffmpeg.
 */
/* global window, requestAnimationFrame */
import { spawn } from 'node:child_process';
import { createWriteStream, mkdirSync, writeFileSync } from 'node:fs';
import { cpus, loadavg } from 'node:os';
import { join } from 'node:path';
import { createGzip } from 'node:zlib';
import { chromium } from '@playwright/test';
import { DRIVERS } from './drivers.mjs';

const [sport, out, ...jobs] = process.argv.slice(2);
const port = Number(process.env.E2E_PORT ?? 47613);
const driver = DRIVERS[sport];
if (!driver || !out) throw new Error('usage: record.mjs football|hockey OUT_FOLDER [jobs]');
mkdirSync(out, { recursive: true });

const WINDOWS = [
  { name: '1366x768', viewport: { width: 1366, height: 768 } },
  { name: '1920x1080', viewport: { width: 1920, height: 1080 } },
  { name: '390x844', viewport: { width: 390, height: 844 }, deviceScaleFactor: 3, touch: true },
  { name: '844x390', viewport: { width: 844, height: 390 }, deviceScaleFactor: 3, touch: true },
];

const browser = await chromium.launch();
const server = spawn('node', ['scripts/serve-dist.mjs'], {
  env: { ...process.env, E2E_PORT: String(port) },
  stdio: 'inherit',
});
process.on('exit', () => server.kill());
const home = `http://127.0.0.1:${port}`;
for (let tries = 0; !(await fetch(home).catch(() => null))?.ok; tries++) {
  if (tries > 40) throw new Error('the server did not answer');
  await new Promise((r) => setTimeout(r, 250));
}

async function open({ viewport, deviceScaleFactor = 1, touch = false }, url = driver.url) {
  const context = await browser.newContext({
    viewport,
    deviceScaleFactor,
    hasTouch: touch,
    isMobile: touch,
  });
  await context.addInitScript(() => {
    window.localStorage.setItem('mla.football.seenControls', '1');
    window.localStorage.setItem('mla.football.skipSetup', '1');
    window.localStorage.setItem('mla.hockey.skipSetup', '1');
  });
  const page = await context.newPage();
  page.on('pageerror', (e) => console.error(`page error: ${e.message}`));
  page.on('console', (m) => m.type() === 'error' && console.error(`console: ${m.text()}`));
  await page.goto(`${home}${url}`);
  await page.waitForFunction(() => window.__stage?.players.length > 0, null, { timeout: 30_000 });
  return page;
}

/** Let the driver play until `done` says so. */
async function playUntil(page, player, done, limit = 60_000) {
  const end = Date.now() + limit;
  while (Date.now() < end) {
    const state = await player.look(page);
    if (done(state)) return true;
    await player.act(page, state);
    await page.waitForTimeout(40);
  }
  return false;
}

async function pictures() {
  for (const size of WINDOWS) {
    const page = await open(size);
    const player = driver.create();
    for (const [name, done] of Object.entries(driver.moments)) {
      const path = join(out, `${sport}-${size.name}-${name}.png`);
      let found = false;
      // The match goes on while the picture is taken: it counts only if the moment lasted.
      for (let shot = 0; shot < 8; shot++) {
        found = await playUntil(page, player, done);
        await page.screenshot({ path, scale: 'device' });
        if (!found || done(await player.look(page))) break;
      }
      console.log(`${path}${found ? '' : '  (moment not reached)'}`);
    }
    await page.context().close();
  }
}

/**
 * Reads how long the page's scripts were on the processor and how many frames it showed. Unlike
 * the clock on the wall this does not count the time in which other programs had the processor.
 */
async function processorMeter(page) {
  const inspector = await page.context().newCDPSession(page);
  await inspector.send('Performance.enable', { timeDomain: 'threadTicks' });
  await page.evaluate(() => {
    window.__frames = 0;
    const count = () => {
      window.__frames++;
      requestAnimationFrame(count);
    };
    requestAnimationFrame(count);
  });
  return async () => {
    const { metrics } = await inspector.send('Performance.getMetrics');
    const script = metrics.find(({ name }) => name === 'ScriptDuration').value * 1000;
    return { script, frames: await page.evaluate(() => window.__frames) };
  };
}

async function speed() {
  const page = await open(WINDOWS[1]);
  const player = driver.create();
  let particles = 0;
  /** Keep the air full. The last call may come when the page is already closed. */
  const fill = () =>
    page
      .evaluate(() => window.__stage.flurry(300))
      .then(
        (n) => (particles = n),
        () => {},
      );
  const playFor = (seconds) => {
    const end = Date.now() + seconds * 1000;
    return playUntil(page, player, () => {
      if (Date.now() > end) return true;
      void fill();
      return false;
    });
  };
  const read = await processorMeter(page);
  const before = await read();
  await playFor(12);
  const after = await read();
  const onProcessor = (after.script - before.script) / (after.frames - before.frames);
  const { times, bodies, grid } = await page.evaluate(() => ({
    times: [...window.__stage.frameTimes],
    bodies: window.__stage.players.length,
    grid: window.__stage.grid,
  }));
  times.sort((a, b) => a - b);
  const at = (share) => Number(times[Math.floor((times.length - 1) * share)].toFixed(2));
  const result = {
    sport,
    machine: `${cpus()[0].model}, ${cpus().length} threads`,
    browser: `Chromium ${browser.version()}`,
    picture: `${grid.width}x${grid.height}`,
    bodies,
    particles,
    frames: times.length,
    milliseconds: { median: at(0.5), p95: at(0.95), p99: at(0.99), max: at(1) },
    // All scripts of the page on average, the ones that play and watch it included.
    processorMilliseconds: Number(onProcessor.toFixed(2)),
    machineLoad: Number(loadavg()[0].toFixed(1)),
  };
  writeFileSync(join(out, `${sport}-speed.json`), `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify(result));

  // Where the time goes, from a separate stretch of play: watching costs time itself.
  const inspector = await page.context().newCDPSession(page);
  await inspector.send('Profiler.enable');
  await inspector.send('Profiler.start');
  await playFor(6);
  const { profile } = await inspector.send('Profiler.stop');
  const own = new Map();
  profile.samples.forEach((id, i) => own.set(id, (own.get(id) ?? 0) + profile.timeDeltas[i]));
  const names = new Map();
  for (const { id, callFrame } of profile.nodes) {
    const name = callFrame.functionName || `line ${callFrame.lineNumber}:${callFrame.columnNumber}`;
    names.set(name, (names.get(name) ?? 0) + (own.get(id) ?? 0) / 1000);
  }
  const costly = [...names].sort((a, b) => b[1] - a[1]).slice(0, 14);
  for (const [name, time] of costly) console.log(`  ${time.toFixed(0).padStart(6)} ms  ${name}`);
  await page.context().close();
}

/** Runs in the page: keep every frame of the picture for so many seconds. */
function film(seconds) {
  const { picture } = window.__stage;
  const { width, height, pixels } = picture;
  const reel = (window.__film = { width, height, frames: [], times: [], done: false });
  const from = performance.now();
  const shoot = () => {
    const now = performance.now() - from;
    const frame = new Uint8Array(width * height * 3);
    for (let i = 0, o = 0; i < pixels.length; i++) {
      frame[o++] = pixels[i] & 255;
      frame[o++] = (pixels[i] >> 8) & 255;
      frame[o++] = (pixels[i] >> 16) & 255;
    }
    reel.frames.push(frame);
    reel.times.push(now);
    if (now < seconds * 1000) requestAnimationFrame(shoot);
    else reel.done = true;
  };
  requestAnimationFrame(shoot);
}

async function clip(seconds = 10) {
  const page = await open({ viewport: { width: 960, height: 540 } });
  const player = driver.create();
  await playUntil(page, player, driver.clipFrom);
  await page.evaluate(film, seconds);
  await playUntil(page, player, (state) => state.filmed, (seconds + 20) * 1000);
  const { width, height, times } = await page.evaluate(() => {
    const { width, height, times } = window.__film;
    return { width, height, times };
  });
  const file = createWriteStream(join(out, `${sport}-clip.rgb.gz`));
  const zip = createGzip({ level: 4 });
  zip.pipe(file);
  // Frames at an even 60 a second, whatever the machine managed.
  const count = Math.floor((times.at(-1) / 1000) * 60);
  let shown = 0;
  let last = -1;
  let bytes = null;
  for (let i = 0; i < count; i++) {
    while (shown + 1 < times.length && times[shown + 1] <= (i * 1000) / 60) shown++;
    if (shown !== last) {
      const text = await page.evaluate((n) => {
        const frame = window.__film.frames[n];
        let binary = '';
        for (let at = 0; at < frame.length; at += 32768) {
          binary += String.fromCharCode(...frame.subarray(at, at + 32768));
        }
        return window.btoa(binary);
      }, shown);
      bytes = Buffer.from(text, 'base64');
      last = shown;
    }
    if (!zip.write(bytes)) await new Promise((r) => zip.once('drain', r));
  }
  zip.end();
  await new Promise((r) => file.once('close', r));
  const facts = { width, height, fps: 60, frames: count, shot: times.length };
  writeFileSync(join(out, `${sport}-clip.json`), `${JSON.stringify(facts)}\n`);
  console.log(`clip ${JSON.stringify(facts)}`);
  await page.context().close();
}

/** The moments in which play stands still: breaks, penalties and results. */
async function stops() {
  for (const size of WINDOWS) {
    const page = await open(size, driver.stopsUrl);
    for (const [name, go] of Object.entries(driver.stops)) {
      const there = await page.evaluate(go);
      await page.waitForTimeout(1200);
      const path = join(out, `${sport}-${size.name}-${name}.png`);
      await page.screenshot({ path, scale: 'device' });
      const words = JSON.stringify(await page.evaluate(() => window.__stage.words));
      console.log(path, there ? words : '(moment not reached)');
    }
    await page.context().close();
  }
}

const JOBS = { pictures, stops, speed, clip };
let failed = false;
try {
  for (const job of jobs.length > 0 ? jobs : Object.keys(JOBS)) await JOBS[job]();
} catch (error) {
  console.error(error);
  failed = true;
}
await browser.close();
process.exit(failed ? 1 : 0);
