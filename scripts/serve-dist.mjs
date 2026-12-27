import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { resolveInside } from './resolve-inside.mjs';
import { fileURLToPath } from 'node:url';

// The build with the workshop pages has a folder of its own (`dist-lab`).
const folder = process.env.E2E_DIST ?? 'dist';
const dist = resolve(fileURLToPath(new URL('..', import.meta.url)), folder);
const port = Number(process.env.E2E_PORT ?? 4173);
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.mp3': 'audio/mpeg',
};
// Optional mount prefix (e.g. /monster-league-arcade) so a build made with
// `--base=/monster-league-arcade/` is served exactly as the hub serves it. Anything outside
// the prefix is a 404, which makes root-absolute URLs fail loudly.
const prefix = (process.env.E2E_BASE_PATH ?? '').replace(/\/+$/, '');

// Sub-path smoke runs with a CSP that forbids third-party stylesheets and fonts,
// matching the hub restriction that caused the live smoke failure. Opt-in to
// keep root-path e2e unchanged. Same-origin blob/data assets remain allowed.
// `unsafe-inline` for script/style is required by the shipped pages themselves
// (inline style attributes and gallery inline script); it is test-only and
// never shipped as production configuration. Remote sources stay forbidden.
const csp =
  process.env.E2E_CSP === '1'
    ? "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob:; object-src 'none'; base-uri 'self'"
    : null;

createServer(async (req, res) => {
  try {
    let path = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname);
    if (prefix) {
      if (path !== prefix && !path.startsWith(`${prefix}/`)) throw new Error('outside base');
      path = path.slice(prefix.length) || '/';
    }
    let file = resolveInside(dist, path);
    if (!file) throw new Error('forbidden');
    const s = await stat(file).catch(() => null);
    if (s?.isDirectory()) file = join(file, 'index.html');
    const body = await readFile(file);
    const headers = { 'content-type': types[extname(file)] ?? 'application/octet-stream' };
    if (csp) headers['content-security-policy'] = csp;
    res.writeHead(200, headers);
    res.end(body);
  } catch {
    res.writeHead(404);
    res.end('not found');
  }
}).listen(port, '127.0.0.1', () => console.info(`serving ${dist} on ${port}`));
