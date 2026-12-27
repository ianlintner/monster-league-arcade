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
  mapBoard,
  placeMarks,
  trace,
  type Chalk,
} from '../../../../packages/shared-core/src/ui16/chalk';
import { boardOf } from '../../../../packages/shared-core/src/ui16/playcallLayout';
import type { Rect } from '../../../../packages/shared-core/src/ui16/surface';
import {
  TOUCH,
  WINDOWS,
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

  describe('on the board of every window', () => {
    const plays = [...new Map([...offense, ...defense].map((c) => [c.id, c.card.chalk!]))];
    const boards = new Map<string, Rect>();
    const surface = new Surface(8, 8);
    for (const size of [...WINDOWS, ...everyWindow(20)]) {
      const ui = uiFor(size, new Art(), TOUCH, { surface });
      for (const list of [offense, defense])
        for (let i = 0; i < list.length; i += 3) {
          const at = layoutPlayCall(
            ui,
            list.slice(i, i + 3).map((c) => c.card),
          );
          const board = boardOf(ui, at);
          if (board) boards.set(`${board.w}x${board.h}`, { ...board, x: 0, y: 0 });
        }
    }
    /** Every play on every board; `fault` tells what is wrong with one. */
    const check = (fault: (chalk: Chalk, box: Rect, id: string) => boolean): void => {
      expect(boards.size).toBeGreaterThan(200);
      const bad = [...boards].flatMap(([name, box]) =>
        plays.filter(([id, chalk]) => fault(chalk, box, id)).map(([id]) => `${name} ${id}`),
      );
      expect(bad.slice(0, 5), `${bad.length} faults`).toEqual([]);
    };

    it('further out is further out, and deeper is higher', () => {
      const rising = (list: number[]): boolean => list.every((v, i) => !i || v >= list[i - 1]!);
      check((chalk, box) => {
        const { at } = mapBoard(chalk, box);
        const across = Array.from({ length: 55 }, (_, i) => at({ x: i - 27, y: 0 }).x);
        const down = Array.from({ length: 41 }, (_, i) => at({ x: 0, y: 26 - i }).y);
        const inside = across[0]! >= 0 && across[54]! < box.w && down[0]! >= 0 && down[40]! < box.h;
        const deepest = Math.max(
          ...chalk.routes.filter((r) => r.head).map((r) => r.points.at(-1)!.y),
        );
        const flat = deepest > 9 && at({ x: 0, y: deepest }).y >= at({ x: 0, y: 5 }).y;
        return !rising(across) || !rising(down) || !inside || flat;
      });
    });

    it('no two players stand on each other', () => {
      check((chalk, box) => {
        const { ours, small } = placeMarks(chalk, box);
        // a circle or a cross; on the smallest boards two may touch by a pixel
        const size = (chalk.attack ? (small ? 6 : 9) : small ? 5 : 6) - 1;
        return ours.some((a, i) =>
          ours.slice(i + 1).some((b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y)) < size),
        );
      });
    });

    it('a runner goes around his own men where there is room for it', () => {
      check((chalk, box, id) => {
        const { ours, paths } = placeMarks(chalk, box);
        const { narrow } = mapBoard(chalk, box);
        if (OFFENSE_PLAYS[id]?.kind !== 'RUN' || narrow || box.h < 56) return false;
        const way = trace(paths[chalk.routes.findIndex((r) => r.head)]!);
        const others = ours.filter((o) => o.x !== way[0]!.x || o.y !== way[0]!.y);
        expect(others, 'he starts at his own place').toHaveLength(ours.length - 1);
        return way.some((q) => others.some((o) => Math.hypot(o.x - q.x, o.y - q.y) < 5));
      });
    });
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
