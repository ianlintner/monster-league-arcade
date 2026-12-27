/** The real playbook on cards: every play, our own players in place, and room for every name. */
import { describe, expect, it } from 'vitest';
import {
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  NASTY_INFO,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
} from '@monster-league/football/sim';
import {
  Art,
  Surface,
  capHeight,
  defenseChoices,
  layoutPlayCall,
  offenseChoices,
  textWidth,
  trickChoices,
} from '@monster-league/shared-core/ui16';
import {
  TOUCH,
  everyWindow,
  sizeName,
  uiFor,
} from '../../../../packages/shared-core/src/ui16/testKit';

describe('cards from the real playbook', () => {
  const offense = offenseChoices(Object.values(OFFENSE_PLAYS), OFFENSE_FORMATIONS);
  const defense = defenseChoices(Object.values(DEFENSE_PLAYS), DEFENSE_FORMATIONS);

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

  it('draws our seven where they line up and the paths they run, and claims nothing about the others', () => {
    for (const { id, card } of offense) {
      const play = OFFENSE_PLAYS[id]!;
      expect(card.chalk!.ours, id).toEqual(
        Object.values(OFFENSE_FORMATIONS[play.formation]!.positions),
      );
      expect(card.chalk!.theirs, id).toBeNull();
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
    for (const { id, card } of defense) {
      const { formation } = DEFENSE_PLAYS[id]!;
      expect(card.chalk!.ours, id).toEqual(Object.values(DEFENSE_FORMATIONS[formation]!.positions));
      expect(card.chalk!.theirs, id).toBeNull();
    }
  });

  it('has a picture and the whole sentence for every dirty trick', () => {
    const tricks = trickChoices(Object.values(NASTY_INFO), (k) =>
      k === 'KILL_REF' ? 'used' : 'free',
    );
    expect(tricks.map((t) => t.card.trick!.icon).sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8]);
    expect(tricks.map((t) => t.card.trick!.blurb)).toEqual(
      Object.values(NASTY_INFO).map((n) => n.blurb),
    );
    expect(tricks.filter((t) => t.card.trick!.state === 'used').map((t) => t.id)).toEqual([
      'KILL_REF',
    ]);
  });

  it('fits every window: each name whole, beside its button and its tag', () => {
    const tricks = trickChoices(Object.values(NASTY_INFO), () => 'used');
    const pages = [offense, defense, tricks].flatMap((list) =>
      Array.from({ length: Math.ceil(list.length / 3) }, (_, i) =>
        list.slice(i * 3, i * 3 + 3).map(({ card }) => ({
          title: card.title,
          tag: card.tag || 'USED',
          blurb: card.trick?.blurb,
        })),
      ),
    );
    const surface = new Surface(8, 8);
    const bad: string[] = [];
    for (const size of everyWindow(20)) {
      const ui = uiFor(size, new Art(), TOUCH, { surface });
      for (const page of pages) {
        const at = layoutPlayCall(ui, page);
        at.titles.forEach(({ font, lines, width }, i) => {
          const tag = at.form === 'name' ? textWidth(ui.fine, page[i]!.tag) + 8 : 0;
          const rows = lines.length * (capHeight(font) + 2) - 2;
          if (width + tag > at.name.w || rows > at.name.h)
            bad.push(`${sizeName(size)} ${at.form}: ${lines.join(' / ')}`);
        });
      }
    }
    expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
  });
});
