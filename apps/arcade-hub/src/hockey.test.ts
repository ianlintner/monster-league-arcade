import { describe, expect, it } from 'vitest';
import { asCpu, asFaction, parseClockText, parseSeed } from './hockeyUrl';
import { ASPECT, fitCanvasBox, LOGICAL } from './hockeyLayout';

describe('hockey URL parsing', () => {
  it('keeps a valid seed of 0 and rejects non-finite / garbage seeds', () => {
    expect(parseSeed('0')).toBe(0);
    expect(parseSeed('42')).toBe(42);
    expect(parseSeed('-7')).toBe(-7);
    expect(parseSeed(null)).toBe(666);
    expect(parseSeed('')).toBe(666);
    expect(parseSeed('   ')).toBe(666);
    expect(parseSeed('Infinity')).toBe(666);
    expect(parseSeed('-Infinity')).toBe(666);
    expect(parseSeed('NaN')).toBe(666);
    expect(parseSeed('1e999')).toBe(666);
    expect(parseSeed('abc')).toBe(666);
  });

  it('falls back on unknown factions and cpu levels', () => {
    expect(asFaction('ghouls', 'reapers')).toBe('ghouls');
    expect(asFaction('nope', 'reapers')).toBe('reapers');
    expect(asCpu('nasty', 'easy')).toBe('nasty');
    expect(asCpu('uber', 'easy')).toBe('easy');
  });

  it('converts the shared clock text back to seconds', () => {
    expect(parseClockText('1:00')).toBe(60);
    expect(parseClockText('0:07')).toBe(7);
  });
});

describe('hockey canvas sizing', () => {
  it('preserves the 16:9 logical aspect for every viewport it is given', () => {
    const cases = [
      { availableWidth: 1340, availableHeight: 500 }, // 1366x768 desktop
      { availableWidth: 390, availableHeight: 700 }, // phone portrait
      { availableWidth: 844, availableHeight: 120 }, // phone landscape, short
      { availableWidth: 520, availableHeight: 60 }, // 520x300
    ];
    for (const c of cases) {
      const box = fitCanvasBox(c);
      expect(Math.abs(box.width / box.height - ASPECT)).toBeLessThan(0.03);
      expect(box.width).toBeLessThanOrEqual(Math.max(160, c.availableWidth));
      expect(box.height).toBeLessThanOrEqual(Math.max(90, c.availableHeight));
      expect(box.width).toBeLessThanOrEqual(LOGICAL.width);
    }
  });
});
