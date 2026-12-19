#!/usr/bin/env node
/**
 * Verify a deployed build over HTTP: status, security headers, and asset
 * sha256 equality against the local dist/ artifact.
 *
 *   node scripts/verify-deployment.mjs https://<host>/<base-path>
 */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

/**
 * Header contract for hub-hosted cabinet framing. The hub intentionally
 * serves SAMEORIGIN (not DENY) and CSP frame-ancestors 'self' so a same-origin
 * arcade cabinet can frame the game, without allowing cross-origin framing.
 * Checks are case-insensitive per RFC 7230 (field values here are ASCII tokens).
 *
 * @param {Headers | Record<string, string>} headers
 * @returns {string[]} human-readable problems; empty means the contract holds
 */
export function headerProblems(headers) {
  const problems = [];
  const get = (name) => {
    const value =
      typeof headers.get === 'function'
        ? headers.get(name)
        : (headers[name] ?? headers[name.toLowerCase()]);
    return typeof value === 'string' ? value.toLowerCase() : '';
  };

  const xfo = get('x-frame-options').trim();
  if (xfo !== 'sameorigin')
    problems.push(`x-frame-options must be SAMEORIGIN (got ${xfo || 'missing'})`);

  const csp = get('content-security-policy');
  // CSP frame-ancestors takes a whitespace-separated source list. Require
  // exactly one directive whose only source is 'self': `'self' *` and
  // `'self' https://evil.example` still permit cross-origin framing. Repeated
  // directives are rejected too rather than leaving their interpretation to
  // the user agent.
  const ancestors = [...csp.matchAll(/(?:^|;)\s*frame-ancestors\s+([^;]*)/gi)].map((m) =>
    m[1].trim().replace(/^['"]|['"]$/g, ''),
  );
  if (ancestors.length !== 1 || ancestors[0].toLowerCase() !== 'self')
    problems.push("content-security-policy must contain only frame-ancestors 'self'");

  const contentType = get('x-content-type-options').trim();
  if (contentType !== 'nosniff')
    problems.push(`x-content-type-options must be nosniff (got ${contentType || 'missing'})`);

  const referrer = get('referrer-policy').trim();
  if (referrer !== 'strict-origin-when-cross-origin')
    problems.push(
      `referrer-policy must be strict-origin-when-cross-origin (got ${referrer || 'missing'})`,
    );

  return problems;
}

const isMain = !!process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;

if (isMain) {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
  const DIST = join(ROOT, 'dist');
  const base = (process.argv[2] ?? '').replace(/\/$/, '');
  if (!/^https?:\/\//.test(base)) {
    console.error('usage: node scripts/verify-deployment.mjs <https://host/base-path>');
    process.exit(2);
  }

  const ROUTES = ['/', '/football/', '/hockey/'];
  const sha256 = (buf) => createHash('sha256').update(buf).digest('hex');

  let failures = 0;
  const fail = (m) => {
    failures++;
    console.error('FAIL: ' + m);
  };

  // Collect all hashed asset URLs from built HTML plus the generated art/audio
  // files, and compare remote sha256 with the local artifact.
  const htmlFiles = ['index.html', 'football/index.html', 'hockey/index.html'];
  const assetPaths = new Set();
  for (const f of htmlFiles) {
    const html = readFileSync(join(DIST, f), 'utf8');
    // Built HTML references assets under the build base (e.g. /monster-league-arcade/assets/x.js);
    // normalise to the dist-relative `/assets/...` path so it maps to both dist/ and <base>/assets/.
    for (const m of html.matchAll(/(?:src|href)="[^"]*?(\/assets\/[^"?#]+\.(?:js|css))"/g))
      assetPaths.add(m[1]);
  }
  const walk = (dir, prefix = '') => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const rel = `${prefix}/${e.name}`;
      if (e.isDirectory()) walk(join(dir, e.name), rel);
      else if (/\.(png|mp3|json)$/.test(e.name)) assetPaths.add(`/assets${rel}`);
    }
  };

  walk(join(DIST, 'assets'));

  console.log(`verify-deployment: ${ROUTES.length} routes, ${assetPaths.size} assets`);

  for (const route of ROUTES) {
    let res;
    try {
      res = await fetch(base + route);
    } catch (e) {
      fail(`${route} request failed: ${e.message}`);
      continue;
    }
    if (res.status !== 200) fail(`${route} returned HTTP ${res.status}`);
    for (const problem of headerProblems(res.headers)) fail(`${route} ${problem}`);
    const body = await res.text();
    if (!body.includes('GSN 66.6')) fail(`${route} body lacks GSN 66.6 chrome`);
  }

  for (const path of assetPaths) {
    const local = join(DIST, path.replace(/^\//, ''));
    if (!existsSync(local)) {
      fail(`local asset missing: ${path}`);
      continue;
    }
    const expected = sha256(readFileSync(local));
    let res;
    try {
      res = await fetch(base + path);
    } catch (e) {
      fail(`${path} request failed: ${e.message}`);
      continue;
    }
    if (res.status !== 200) {
      fail(`${path} returned HTTP ${res.status}`);
      continue;
    }
    const actual = sha256(Buffer.from(await res.arrayBuffer()));
    if (actual !== expected) fail(`${path} sha256 mismatch: want ${expected}, got ${actual}`);
  }

  if (failures) {
    console.error(`verify-deployment: ${failures} failure(s)`);
    process.exit(1);
  }
  console.log('verify-deployment: all routes, headers and asset hashes verified');
}
