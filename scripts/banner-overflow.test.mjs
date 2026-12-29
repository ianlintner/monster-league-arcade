import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = readFileSync(join(ROOT, 'packages/shared-core/src/theme/styles.css'), 'utf8');
const CSS = RAW.replace(/\/\*[\s\S]*?\*\//g, '');

/** Extract the brace-balanced body following `header`, or undefined. */
function balancedBody(css, header) {
  const start = css.indexOf(header);
  if (start < 0) return undefined;
  const open = css.indexOf('{', start + header.length);
  if (open < 0) return undefined;
  let depth = 0;
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++;
    else if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i);
  }
  return undefined;
}

/** Evaluate cubic-bezier(x1,y1,x2,y2) at x by solving for the curve parameter. */
function cubicBezierY(x, [x1, y1, x2, y2]) {
  const sample = (p, a, b) => 3 * (1 - p) ** 2 * p * a + 3 * (1 - p) * p * p * b + p ** 3;
  const derive = (p, a, b) =>
    3 * (1 - p) ** 2 * a + 6 * (1 - p) * p * (b - a) + 3 * p * p * (1 - b);
  let p = x;
  for (let i = 0; i < 8; i++) {
    const err = sample(p, x1, x2) - x;
    if (Math.abs(err) < 1e-6) break;
    const d = derive(p, x1, x2);
    if (Math.abs(d) < 1e-6) break;
    p -= err / d;
  }
  return sample(p, y1, y2);
}

/**
 * A play-result banner scaled to 1.6 from centre grew the scrollable
 * overflow area past the viewport: the phone zoomed out (layout viewport
 * 463x789 in a 390x664 window) and a desktop horizontal scrollbar flashed
 * (document 1492px in a 1366 window). The slam must never render scale
 * above 1 — including via easing overshoot — and the root must clip
 * horizontal overflow as a backstop. Rendered scrollWidth is asserted by
 * e2e/banner-no-overflow.spec.ts; this unit test guards the CSS inputs.
 */
describe('play-result banner must not widen the document', () => {
  it('never scales above 1 in the banner-slam keyframes', () => {
    const block = balancedBody(CSS, '@keyframes gsn-banner-slam');
    expect(block, 'gsn-banner-slam keyframes missing').toBeTruthy();
    const scales = [...block.matchAll(/scale\(\s*([0-9.]+)\s*\)/g)].map((m) => Number(m[1]));
    expect(scales.length).toBeGreaterThan(0);
    for (const scale of scales) expect(scale).toBeLessThanOrEqual(1);
  });

  it('renders scale <= 1 for every frame of its easing', () => {
    const enter = balancedBody(CSS, '.gsn-banner--enter');
    expect(enter, '.gsn-banner--enter missing').toBeTruthy();
    const bezier = enter.match(
      /cubic-bezier\(\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*,\s*([0-9.]+)\s*\)/,
    );
    expect(bezier, 'banner entrance must use an explicit cubic-bezier').not.toBeNull();
    const points = bezier.slice(1).map(Number);
    for (const y of [points[1], points[3]]) expect(y).toBeLessThanOrEqual(1);

    const block = balancedBody(CSS, '@keyframes gsn-banner-slam');
    const scales = [...block.matchAll(/scale\(\s*([0-9.]+)\s*\)/g)].map((m) => Number(m[1]));
    const [from, to] = [Math.min(...scales), Math.max(...scales)];
    for (let i = 0; i <= 200; i++) {
      const progress = cubicBezierY(i / 200, points);
      expect(from + (to - from) * progress).toBeLessThanOrEqual(1 + 1e-9);
    }
  });

  it('clips horizontal overflow at the document root', () => {
    const root = balancedBody(CSS, 'html,');
    expect(root).toMatch(/overflow-x:\s*clip/);
  });

  it('disables the banner entrance under prefers-reduced-motion', () => {
    let at = 0;
    let body;
    while ((at = CSS.indexOf('@media (prefers-reduced-motion: reduce)', at)) >= 0) {
      body = balancedBody(CSS.slice(at), '@media (prefers-reduced-motion: reduce)');
      if (body?.includes('.gsn-banner--enter')) break;
      at++;
    }
    expect(body).toMatch(/\.gsn-banner--enter\s*\{[^}]*animation:\s*none/);
  });
});
