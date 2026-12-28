/** The paint on the field, as the camera comes closer. */
import { describe, expect, it } from 'vitest';
import { paintField } from './fieldMarks';
import { FOOTBALL_LENS } from './graveyard';
import { TONE } from './turf';

const view = FOOTBALL_LENS.view(480, 270);
const zone = (name: string): { name: string; field: number; letters: number } => ({
  name,
  field: 0x922424,
  letters: 0xdbdbb6,
});

/** With which paint the name of the far team is written, seen from so far; undefined: not yet. */
function nameFrom(w: number): Uint32Array | undefined {
  let paint: Uint32Array | undefined;
  const painter = {
    tick: () => {},
    across: () => {},
    along: () => {},
    text: (text: string, _u: number, _w: number, _size: unknown, pot: Uint32Array) => {
      if (text === 'STIFFS') paint = pot;
    },
  };
  paintField(
    painter as unknown as Parameters<typeof paintField>[0],
    { view } as Parameters<typeof paintField>[1],
    { u: 0, w },
    { scrimmage: null, firstDown: null, near: zone('REAPERS'), far: zone('STIFFS') },
  );
  return paint;
}

/** How bright a paint makes the grass in ordinary light. */
const bright = (paint: Uint32Array): number => {
  const colour = paint[TONE.GRASS | (2 << 4)]!;
  return (colour & 255) + ((colour >> 8) & 255) + ((colour >> 16) & 255);
};

describe('a team name in the far end zone', () => {
  it('comes up in half its brightness before it comes up in full, so that it does not pop', () => {
    const steps: (Uint32Array | undefined)[] = [undefined];
    for (let w = 0; w < 110; w++) if (nameFrom(w) !== steps.at(-1)) steps.push(nameFrom(w));
    expect(steps.map((paint) => (paint ? 'paint' : 'none'))).toEqual(['none', 'paint', 'paint']);
    expect(bright(steps[1]!)).toBeLessThan(bright(steps[2]!));
  });
});
