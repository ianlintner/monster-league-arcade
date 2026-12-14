import { readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * The games hub serves this game under a CSP that blocks third-party CSS and
 * fonts. A single remote @import in the shared stylesheet used to load all four
 * arcade faces from fonts.googleapis.com, which broke live smoke on the hub.
 * This regression covers every browser-bound source; the built CSS and a live
 * CSP-enforced subpath boot are covered by e2e/subpath-smoke.spec.ts, which
 * rebuilds dist before the run.
 */
const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const REMOTE_RESOURCE =
  /(?:@import\s+(?:url\()?\s*['"]?https?:\/\/|url\(\s*['"]?https?:\/\/)|fonts\.(?:googleapis|gstatic)\.com/;

const FILES = [
  'packages/shared-core/src/theme/styles.css',
  'apps/arcade-hub/index.html',
  'apps/arcade-hub/football/index.html',
  'apps/arcade-hub/hockey/index.html',
  'apps/arcade-hub/src/hub.ts',
  'apps/arcade-hub/src/football.ts',
  'apps/arcade-hub/src/hockey.ts',
  'apps/arcade-hub/src/chrome.ts',
];

describe('offline typography under the hub CSP', () => {
  it('has no remote font import or URL in shipped sources', () => {
    const offenders = [];
    for (const file of FILES) {
      const text = readFileSync(join(ROOT, file), 'utf8');
      for (const [i, line] of text.split('\n').entries()) {
        if (REMOTE_RESOURCE.test(line)) offenders.push(`${file}:${i + 1}: ${line.trim()}`);
      }
    }
    expect(offenders).toEqual([]);
  });

  it('declares offline generic fallbacks for every font stack', () => {
    const css = readFileSync(join(ROOT, 'packages/shared-core/src/theme/styles.css'), 'utf8');
    for (const variable of ['--gsn-font-display', '--gsn-font-pixel', '--gsn-font-terminal']) {
      const match = css.match(new RegExp(`${variable}:\\s*([^;]+);`));
      expect(match, `${variable} is missing`).not.toBeNull();
      expect(match?.[1]).toMatch(/monospace\s*$/);
    }
    const ui = css.match(/--gsn-font-ui:\s*([^;]+);/);
    expect(ui?.[1]).toMatch(/sans-serif\s*$/);
  });
});
