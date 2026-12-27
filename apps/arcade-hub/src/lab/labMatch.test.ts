import { describe, expect, it, vi } from 'vitest';
import {
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  NASTY_INFO,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
} from '@monster-league/football/sim';
import {
  defenseChoices,
  offenseChoices,
  trickChoices,
  type ResultState,
} from '@monster-league/shared-core/ui16';
import { LabMatch } from './labMatch';

describe('cards from the real playbook', () => {
  const offense = offenseChoices(
    Object.values(OFFENSE_PLAYS),
    OFFENSE_FORMATIONS,
    DEFENSE_FORMATIONS.BONE_CRUSH_4_3,
  );
  const defense = defenseChoices(
    Object.values(DEFENSE_PLAYS),
    DEFENSE_FORMATIONS,
    OFFENSE_FORMATIONS.HAUNTED_SINGLEBACK,
  );

  it('offers every play, three to a page, with run, short and deep under the same thumb', () => {
    expect(offense.slice(18).map((c) => c.card.tag)).toEqual(['PUNT', 'FIELD GOAL']);
    expect(defense).toHaveLength(Object.keys(DEFENSE_PLAYS).length);
    expect(new Set(offense.map((c) => c.id))).toEqual(new Set(Object.keys(OFFENSE_PLAYS)));
    expect(new Set(defense.map((c) => c.id))).toEqual(new Set(Object.keys(DEFENSE_PLAYS)));
    offense
      .slice(0, 18)
      .forEach((c, i) => expect(c.card.tag, c.id).toBe(['RUN', 'SHORT', 'DEEP'][i % 3]));
    expect(offense.slice(0, 3).map((c) => c.card.title)).toEqual([
      'INSIDE GORE RUN',
      'QUICK SLANTS',
      'POST CORNER',
    ]);
  });

  it('draws the paths the players really run: all seven players, an arrow for each receiver', () => {
    for (const { id, card } of offense) {
      const play = OFFENSE_PLAYS[id]!;
      expect(card.chalk!.ours, id).toHaveLength(7);
      expect(card.chalk!.theirs, id).toHaveLength(7);
      const arrows = card.chalk!.routes.filter((r) => r.head);
      if (play.kind === 'PASS')
        expect(
          arrows
            .map((r) => r.button)
            .filter(Boolean)
            .sort(),
          id,
        ).toEqual(Object.keys(play.receivers).sort());
      else expect(arrows, id).toHaveLength(1);
      for (const r of arrows) {
        const last = r.points[r.points.length - 1]!;
        const slot = r.button ? play.receivers[r.button]! : play.carrier;
        if (play.kind === 'RUN' || play.kind === 'PASS')
          expect(last, id).toEqual(play.assignments[slot].route.at(-1));
      }
    }
  });

  it('has a picture and the whole sentence for every dirty trick', () => {
    const tricks = trickChoices(Object.values(NASTY_INFO), (k) => k === 'KILL_REF');
    expect(tricks.map((t) => t.card.trick!.icon).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(tricks.filter((t) => t.card.trick!.used).map((t) => t.id)).toEqual(['KILL_REF']);
  });
});

describe('LabMatch', () => {
  it('plays to the final whistle and adds up', () => {
    let final: ResultState | null = null;
    const onHalfTime = vi.fn((_: ResultState, go: () => void) => go());
    const m = new LabMatch({
      home: 'reapers',
      away: 'deadskins',
      seed: 7,
      pauseItems: [],
      onHalfTime,
      onFinal: (s) => (final = s),
    });
    m.start();
    m.simulate(() => final !== null);
    expect(onHalfTime).toHaveBeenCalledTimes(1);
    const end = final as ResultState | null;
    expect(end).not.toBeNull();
    expect(end!.home.score).toBe(m.session.score.home);
    const [total, rush, pass] = end!.rows;
    expect(total!.home).toBe(rush!.home + pass!.home);
    expect(end!.winner).toBe(m.session.winner);
  });
});
