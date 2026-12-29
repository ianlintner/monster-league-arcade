import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CSS = readFileSync(join(ROOT, 'packages/shared-core/src/theme/styles.css'), 'utf8');

/**
 * A play-result banner scaled to 1.6 from centre grew the scrollable
 * overflow area past the viewport: the phone zoomed out (layout viewport
 * 463x789 in a 390x664 window) and a desktop horizontal scrollbar flashed
 * (document 1492px in a 1366 window). The slam must never scale above 1,
 * and the root must clip horizontal overflow as a backstop.
 */
describe('play-result banner must not widen the document', () => {
  it('never scales above 1 in the banner-slam keyframes', () => {
    const block = CSS.replace(/\/\*[\s\S]*?\*\//g, '').match(
      /@keyframes gsn-banner-slam\s*\{([\s\S]*?)\n\}/,
    )?.[1];
    expect(block, 'gsn-banner-slam keyframes missing').toBeTruthy();
    const scales = [...(block ?? '').matchAll(/scale\(\s*([0-9.]+)\s*\)/g)].map((m) =>
      Number(m[1]),
    );
    expect(scales.length).toBeGreaterThan(0);
    for (const scale of scales) expect(scale).toBeLessThanOrEqual(1);
  });

  it('clips horizontal overflow at the document root', () => {
    const root = CSS.match(/html,\s*body\s*\{([^}]*)\}/)?.[1] ?? '';
    expect(root).toMatch(/overflow-x:\s*clip/);
  });

  it('disables the banner entrance under prefers-reduced-motion', () => {
    expect(CSS).toMatch(
      /@media \(prefers-reduced-motion: reduce\)\s*\{[^}]*\.gsn-banner--enter\s*\{[^}]*animation:\s*none/,
    );
  });
});
