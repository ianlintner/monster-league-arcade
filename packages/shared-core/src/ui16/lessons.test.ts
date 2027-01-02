import { describe, expect, it } from 'vitest';
import { Lessons } from './lessons';

const FRAME = 1 / 60;

describe('prompts for those who need them', () => {
  it('are there on the first plays of a kind, then the field stays free', () => {
    const lessons = new Lessons();
    for (let play = 0; play < 3; play++) {
      expect(lessons.shows('run', FRAME, true)).toBe(true);
      lessons.passed('run');
    }
    expect(lessons.shows('run', FRAME, true)).toBe(false);
    expect(lessons.shows('pass', FRAME, true), 'another kind is new').toBe(true);
  });

  it('come back for somebody who stands still for three seconds', () => {
    const lessons = new Lessons();
    for (let play = 0; play < 3; play++) lessons.passed('run');
    let seconds = 0;
    while (!lessons.shows('run', FRAME, false)) seconds += FRAME;
    expect(seconds).toBeGreaterThan(2.8);
    expect(seconds).toBeLessThan(3.2);
    expect(lessons.shows('run', FRAME, true)).toBe(false);
  });
});
