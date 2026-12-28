import { describe, expect, it } from 'vitest';
import served from '../../../../public/assets/stage/props.json';
import { toPicture } from './colour9';
import { PROP_NAMES, cutProps, type PropPlaces } from './props';
import { SIZE_STEPS } from './sprites';

/** A picture of 8 by 8 pixels, the upper half red, the lower half clear. */
const image = { width: 8, height: 8, data: new Uint8ClampedArray(8 * 8 * 4) };
for (let at = 0; at < 8 * 4; at++) image.data.set([219, 0, 0, 255], at * 4);
const everywhere: PropPlaces = Object.fromEntries(
  PROP_NAMES.map((name) => [name, SIZE_STEPS.map(() => [1, 2, 4, 3])]),
);

describe('the props', () => {
  it('are all in the picture list that the site serves, in every size', () => {
    const places: PropPlaces = served;
    expect(PROP_NAMES).toHaveLength(42);
    for (const name of PROP_NAMES) expect(places[name], name).toHaveLength(SIZE_STEPS.length);
  });

  it('are cut out with their own colours and stand on their lowest line', () => {
    const { kit, sizes } = cutProps(image, everywhere).get('torch');
    expect(sizes).toHaveLength(SIZE_STEPS.length);
    const { width, height, footX, footY, pixels } = sizes[0]!;
    expect({ width, height, footX, footY }).toEqual({ width: 4, height: 3, footX: 2, footY: 2 });
    // Two lines of the red half, and one of the clear half.
    expect([...pixels]).toEqual([1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0]);
    expect(kit.bands[2]![1]).toBe(toPicture(0xdb0000));
  });

  it('are refused as a whole when one is missing or does not fit into the picture', () => {
    const { torch, ...others } = everywhere;
    expect(() => cutProps(image, others)).toThrow(/torch/);
    expect(() => cutProps(image, { ...others, torch: torch!.slice(1) })).toThrow(/torch/);
    const beyond = SIZE_STEPS.map(() => [6, 2, 4, 3]);
    expect(() => cutProps(image, { ...others, torch: beyond })).toThrow(/torch/);
  });
});
