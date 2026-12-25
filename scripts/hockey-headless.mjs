#!/usr/bin/env node
/** Headless hockey match runner: prints score, shots, saves, possession and periods. */
import { build } from 'esbuild';
import { mkdtemp, rm, rmdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const seed = Number(process.argv[2] ?? 666);
const cpu = process.argv[3] ?? 'normal';
if (!Number.isFinite(seed)) throw new Error('seed must be a number');
if (!['easy', 'normal', 'nasty'].includes(cpu)) throw new Error('level must be easy|normal|nasty');

const dir = await mkdtemp(join(tmpdir(), 'hockey-headless-'));
const outfile = join(dir, 'runner.mjs');
try {
  await build({
    entryPoints: [join(root, 'packages/hockey/src/sim/headless.ts')],
    bundle: true,
    platform: 'node',
    format: 'esm',
    outfile,
    define: { 'import.meta.env.BASE_URL': '"/"' },
    logLevel: 'error',
  });
  const { printMatch } = await import(pathToFileURL(outfile).href);
  printMatch({ seed, homeCpu: cpu, awayCpu: cpu });
} finally {
  await rm(outfile, { force: true });
  await rmdir(dir).catch(() => {});
}
