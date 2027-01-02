#!/usr/bin/env node
/**
 * A line of scrimmage with the characters of `public/assets/characters`, drawn by the stage of the
 * game, without a browser. It shows whether new sheets fit: three locked blocks, the passer behind
 * them with his runner, and the others further out.
 *
 *   npm ci
 *   node tools/stage/lineup.mjs OUT.png [reapers|stiffs] [WIDTHxHEIGHT] [ENLARGE]
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';
import sharp from 'sharp';
import { ballInHand, withBall } from './ball-in-hand.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const assets = join(root, 'public', 'assets');
const [out, attack = 'reapers', shape = '480x270', enlarge = '1'] = process.argv.slice(2);

const TEAMS = {
  reapers: {
    passer: 'skeleton-qb',
    runner: 'skeleton-runner',
    line: 'skeleton-defender',
    second: 'skeleton-qb',
  },
  stiffs: {
    passer: 'zombie-runner',
    runner: 'zombie-runner',
    line: 'zombie-lineman',
    second: 'zombie-defender',
  },
};
if (!out || !TEAMS[attack])
  throw new Error('usage: lineup.mjs OUT.png [reapers|stiffs] [480x270] [3]');
const us = TEAMS[attack];
const them = TEAMS[attack === 'reapers' ? 'stiffs' : 'reapers'];
/** Yards from the near back line. */
const LINE = 48;
/** The next frame of a character has this many numbers. */
const NUMBERS = 9;

/** The code of the game, as one module that Node can run. */
async function gameCode() {
  const folder = await mkdtemp(join(tmpdir(), 'lineup-'));
  const outfile = join(folder, 'stage.mjs');
  try {
    await build({
      stdin: {
        contents: `
          export * from './packages/shared-core/src/stage/index';
          export { FOOTBALL_LENS, Graveyard } from './packages/football/src/stage/graveyard';
          export { ballAt, gripOf } from './packages/football/src/stage/ball';`,
        resolveDir: root,
      },
      bundle: true,
      platform: 'node',
      format: 'esm',
      outfile,
      define: { 'import.meta.env.BASE_URL': '"/"' },
      logLevel: 'error',
    });
    return await import(pathToFileURL(outfile).href);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

const game = await gameCode();
const readJson = async (path) => JSON.parse(await readFile(join(assets, path), 'utf8'));

async function readPixels(path) {
  const image = sharp(join(assets, path)).ensureAlpha();
  const { data, info } = await image.raw().toBuffer({ resolveWithObject: true });
  return { width: info.width, height: info.height, data: new Uint8ClampedArray(data) };
}

/** A character with every move of its file; the game itself asks for the moves it knows. */
async function character(name) {
  const note = await readJson(`characters/${name}.json`);
  const files = game.SIZE_STEPS.map((step) => note.sizes[step].sheet);
  const sheets = await Promise.all(files.map((file) => readPixels(`characters/${file}`)));
  const colour = new Map(note.colours.home.map((rgb, i) => [parseInt(rgb, 16), i + 1]));
  const numbered = sheets.map(({ width, data }) => {
    const pixels = new Uint8Array(data.length / 4);
    for (let i = 0; i < pixels.length; i++) {
      const [r, g, b, a] = data.subarray(i * 4, i * 4 + 4);
      if (a) pixels[i] = colour.get((r << 16) | (g << 8) | b);
    }
    return { width, pixels };
  });
  const frame = (move, facing, number, size) => {
    const count = note.moves[move].ms.length;
    const at = (facing * count + (number % count)) * NUMBERS;
    const row = note.sizes[game.SIZE_STEPS[size]].frames[move].slice(at, at + NUMBERS);
    const [left, top, width, height, footX, footY] = row;
    const foot = { x: footX, y: footY };
    return game.cutFrame(numbered[size], left, top, { width, height }, foot);
  };
  const kit = game.makeKit(note.colours.home.map((rgb) => parseInt(rgb, 16)));
  return { name, note, frame, kit };
}

const names = [...new Set([...Object.values(us), ...Object.values(them)])];
const cast = new Map(await Promise.all(names.map(async (name) => [name, await character(name)])));
const props = game.cutProps(
  await readPixels('stage/props.png'),
  await readJson('stage/props.json'),
);
const zone = (team) => game.OLD_CAST[team === 'reapers' ? 'reapers' : 'deadskins'].zone;
const other = attack === 'reapers' ? 'stiffs' : 'reapers';
const arena = new game.Graveyard(props, zone(attack), zone(other));
arena.marks = { ...arena.marks, scrimmage: LINE, firstDown: LINE + 10 };
const stage = new game.Stage(arena, game.FOOTBALL_LENS);
const [width, height] = shape.split('x').map(Number);
const picture = new game.Picture(width, height);
stage.resize(picture);
stage.follow.jumpTo({ u: 0, w: LINE - 0.5, vu: 0, vw: 0 });

/** One body. `facing` counts eighths of a turn from up the screen. */
function man(name, move, number, facing, u, w, more = {}) {
  const { frame, kit } = cast.get(name);
  const drawing = (size) => ({ frame: frame(move, facing, number, size), flip: false });
  return { name, move, number, facing, u, w, kit, shadow: 'body', drawing, ...more };
}

/** Two bodies that push each other over the spot `u`, `w`: their files say where each one stands. */
function block(one, two, u, w, facing = 0) {
  const { view, camera } = stage;
  const middle = view.project(u, w, camera);
  const size = Math.min(1, middle.scale / stage.actionScale);
  return [
    [one, facing],
    [two, (facing + 4) % 8],
  ].map(([[name, move, number], way]) => {
    const [right, down] = cast.get(name).note.block.meet[way];
    const x = middle.x - Math.round(right * size);
    const y = middle.y - Math.round(down * size);
    const spot = view.unproject(x, y, camera);
    return man(name, move, number, way, spot.u, spot.w);
  });
}

/** A man with the ball in his right hand, if his picture does not have it: what the stage draws. */
function carrying(body) {
  const { name, move, number, facing, u, w } = body;
  const { scale } = stage.floor.stand(u, w, stage.camera);
  const borders = 'borders' in game.FOOTBALL_LENS ? game.FOOTBALL_LENS.borders : undefined;
  const size = Math.min(
    game.sizeStepAt(scale / stage.actionScale, undefined, borders),
    game.SIZE_STEPS.length - 1,
  );
  const sizeStep = game.SIZE_STEPS[size];
  const hand = ballInHand(cast.get(name).note, { move, facing, number, sizeStep });
  const ball = game.ballAt({ u, w, lift: 0, how: 'lying' }, 0);
  return withBall(body, hand, ball, game.gripOf('lying', size));
}

const passer = man(us.passer, 'stance', 0, 0, -0.6, LINE - 7.6, { ring: game.RINGS.you });
stage.draw([
  // Three different moments, so that the line does not look stamped out.
  ...block([us.line, 'push', 1], [them.line, 'engage', 5], -9.4, LINE),
  ...block([us.line, 'push', 0], [them.second, 'pushed', 4], 0, LINE, 7),
  ...block([us.line, 'push', 5], [them.line, 'push', 7], 9.4, LINE, 1),
  ...carrying(passer),
  man(us.runner, 'run', 1, 1, 13.4, LINE - 7),
  man(us.runner, 'run', 5, 0, -14.5, LINE + 9.5),
  man(them.runner, 'run', 1, 5, -11, LINE + 12),
  man(them.second, 'stance', 3, 4, 3.6, LINE + 9),
  man(them.second, 'run', 5, 3, 13, LINE + 10.5),
]);

const times = Number(enlarge);
await sharp(Buffer.from(picture.pixels.buffer), { raw: { width, height, channels: 4 } })
  .resize(width * times, height * times, { kernel: 'nearest' })
  .removeAlpha()
  .png()
  .toFile(out);
console.info(`${out}: ${width} x ${height}, ${stage.actionScale.toFixed(1)} pixels per yard`);
