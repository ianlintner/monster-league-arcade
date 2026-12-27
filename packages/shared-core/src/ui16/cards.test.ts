/** Cards made from lists of plays, short ones and empty ones included. */
import { describe, expect, it } from 'vitest';
import {
  defenseChoices,
  offenseChoices,
  playTag,
  trickChoices,
  trickIcon,
  type DefenseShape,
  type OffenseShape,
} from './cards';
import { layoutPlayCall } from './playcall';
import { SWEEP, WINDOWS, sizeName, testArt, uiFor } from './testKit';

const BLOCK = { role: 'BLOCK', route: [] };
const FRONT = { positions: { QB: { x: 0, y: -1 }, RB: { x: 0, y: -4 }, WR: { x: 9, y: 0 } } };
const play = (id: string, kind: string, avgYards = 4): OffenseShape => ({
  id,
  kind,
  avgYards,
  name: `${id} (remark)`,
  formation: 'F',
  carrier: 'RB',
  receivers: kind === 'PASS' ? { A: 'WR' } : {},
  assignments: {
    QB: BLOCK,
    RB: { role: 'CARRY', route: [{ x: 0, y: 5 }] },
    WR: { role: 'ROUTE', route: [{ x: 9, y: 12 }] },
  },
});
const [run1, run2, short1, deep1, punt, goal] = [
  play('run1', 'RUN'),
  play('run2', 'RUN'),
  play('short1', 'PASS', 6),
  play('deep1', 'PASS', 18),
  play('punt', 'PUNT'),
  play('goal', 'FIELD_GOAL'),
];
const guard = (id: string): DefenseShape => ({
  id,
  name: id,
  formation: 'F',
  runStop: 5,
  passCover: 3,
  pressure: 4,
  assignments: { QB: { role: 'RUSH', route: [] }, RB: BLOCK, WR: { role: 'MAN', route: [] } },
});
const ids = (list: OffenseShape[]): string[] =>
  offenseChoices(list, { F: FRONT }, FRONT).map((c) => c.id);

describe('offence', () => {
  it('keeps run, short and deep under the same thumb while there are all three', () => {
    expect(ids([punt, deep1, run1, goal, short1, run2])).toEqual([
      ...['run1', 'short1', 'deep1'],
      ...['run2', 'short1', 'deep1'],
      ...['punt', 'goal'],
    ]);
  });

  it.each([
    ['nothing', []],
    ['kicks only', [punt, goal]],
    ['one kick', [punt]],
    ['a run and a kick', [run1, punt]],
    ['no deep pass', [short1, run1, run2, goal]],
    ['passes only', [deep1, short1]],
  ])('shows %s as it comes, each play once', (_, list) => {
    expect(ids(list)).toEqual(list.map((p) => p.id));
    for (const c of offenseChoices(list, { F: FRONT }, FRONT)) {
      expect(c.card.title).toBe(c.id.toUpperCase());
      expect(c.card.chalk!.ours).toHaveLength(3);
    }
  });
});

it.each([0, 1, 2, 3, 4])('defence shows %i plays, each once', (n) => {
  const list = Array.from({ length: n }, (_, i) => guard(`d${i}`));
  expect(defenseChoices(list, { F: FRONT }, FRONT).map((c) => c.id)).toEqual(list.map((p) => p.id));
});

it.each([
  ['a rush', { runStop: 3, passCover: 2, pressure: 6 }, 'BLITZ'],
  ['stopping a run', { runStop: 6, passCover: 2, pressure: 3 }, 'STOP RUN'],
  ['covering a pass', { runStop: 2, passCover: 6, pressure: 3 }, 'COVER'],
] as const)('a defence that is best at %s says so', (_, values, tag) => {
  const [choice] = defenseChoices([{ ...guard('d'), ...values }], { F: FRONT });
  expect(choice!.card.tag).toBe(tag);
});

it('the tag tells how far a pass goes and what kind of kick it is', () => {
  const passes = [6, 11.9, 12, 18].map((avgYards) => playTag({ kind: 'PASS', avgYards }));
  expect(passes).toEqual(['SHORT', 'SHORT', 'DEEP', 'DEEP']);
  const rest = ['RUN', 'PUNT', 'FIELD_GOAL'].map((kind) => playTag({ kind, avgYards: 20 }));
  expect(rest).toEqual(['RUN', 'PUNT', 'FIELD GOAL']);
});

it('there may be no dirty tricks at all, and a new one still has a picture', () => {
  expect(trickChoices([], () => 'free')).toEqual([]);
  expect(['PUMPKIN_BOMB_PASS', 'KILL_REF', 'NOBODY_KNOWS_IT'].map(trickIcon)).toEqual([0, 8, 0]);
});

it.each([0, 1, 2])('stands %i cards in the middle of the window', (n) => {
  for (const size of [...WINDOWS, ...SWEEP]) {
    const ui = uiFor(size, testArt());
    const { cards } = layoutPlayCall(
      ui,
      [{ title: 'TOMBSTONE PLUNGE' }, { title: 'PUNT' }].slice(0, n),
    );
    expect(cards).toHaveLength(n);
    const left = Math.min(ui.w, ...cards.map((c) => c.x));
    const right = Math.max(0, ...cards.map((c) => c.x + c.w));
    if (n) expect(Math.abs(left + right - ui.w), sizeName(size)).toBeLessThanOrEqual(2);
  }
});
