/** Every arena has a field of its own, in a shape for every window. */
import { describe, expect, it } from 'vitest';
import { ARENAS } from '@monster-league/shared-core';
import { pickGrid } from '@monster-league/shared-core/ui16';
import { fieldName } from './fieldPicture';

const FILES = Object.keys(import.meta.glob('../../lab/field-*.png'));
const WINDOWS = [
  [1366, 768, 1, 'near'],
  [1920, 1080, 1, 'near'],
  [390, 844, 3, 'tall'],
  [844, 390, 3, 'wide'],
  [1180, 820, 2, 'near'],
  [820, 1180, 2, 'tall'],
  [600, 600, 1, 'wide'],
] as const;

describe('the field under the interface', () => {
  it.each(ARENAS.map((a) => a.id))('shows %s in every window', (arena) => {
    for (const [w, h, dpr, shape] of WINDOWS) {
      const name = fieldName(arena, pickGrid(w, h, dpr));
      expect(name, `${w}x${h}`).toBe(`field-${arena}-${shape}`);
      expect(FILES).toContain(`../../lab/${name}.png`);
    }
  });
});
