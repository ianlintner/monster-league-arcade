/** Before the snap both teams stand as the playbook draws them; soon after it, where the engine is. */
import { describe, expect, it } from 'vitest';
import { LivePlay } from '../field/LivePlay';
import { buildLivePlayInput } from '../field/fieldMapper';
import { GameSession, OFFENSE_PLAYS, DEFENSE_PLAYS } from '../sim/index';
import { Formation } from './formation';
import { quietMatch } from './testMatch';

function lined(offence: string, defence: string) {
  const session = new GameSession({ seed: 3, homeFaction: 'REAPERS', awayFaction: 'DEADSKINS' });
  session.coinToss('home');
  session.kickoff({ touchback: true });
  session.los = 40;
  const live = new LivePlay(buildLivePlayInput(session, offence, defence, 3));
  const { possession, los } = session;
  const formation = new Formation({
    live,
    session: {
      ...quietMatch({ possession, los }).session,
      selectedOffensePlayId: offence,
      selectedDefensePlayId: defence,
    },
  });
  const at = (seconds: number) =>
    live.actors.map(({ id, x, y }) => {
      const { du, dw } = formation.shift(id, seconds);
      return { id, u: y + du, w: x + dw, moved: Math.hypot(du, dw) };
    });
  return { live, formation, at };
}

const PAIRS = Object.keys(OFFENSE_PLAYS).flatMap((offence) =>
  Object.keys(DEFENSE_PLAYS).map((defence) => [offence, defence] as const),
);

describe('the formation before the snap', () => {
  it('has a place for all fourteen in every play of the book, all of them in the picture', () => {
    for (const [offence, defence] of PAIRS) {
      const { at } = lined(offence, defence);
      const players = at(0);
      expect(players).toHaveLength(14);
      for (const { id, u } of players) {
        expect(Math.abs(u), `${id} in ${offence} against ${defence}`).toBeLessThan(18.6);
      }
    }
  });

  it('leaves whoever starts with the ball exactly where the engine has him', () => {
    for (const [offence, defence] of PAIRS) {
      const { live, at } = lined(offence, defence);
      expect(at(0).find(({ id }) => id === live.carrier.id)!.moved).toBe(0);
    }
  });

  it('puts the ball before the middle of the line, and the man with the ball right behind it', () => {
    for (const [offence, defence] of PAIRS) {
      const { live, formation, at } = lined(offence, defence);
      const { team } = live.carrier;
      const center = at(0).find(({ id }) => id === `${team}-OL2`)!;
      expect(center.u).toBeCloseTo(formation.ball, 9);
      expect(Math.abs(live.carrier.y - formation.ball)).toBeLessThanOrEqual(4);
    }
  });

  it('hides nobody: whoever stands on the same line has room for his shoulders', () => {
    for (const [offence, defence] of PAIRS) {
      const players = lined(offence, defence).at(0);
      players.forEach((a, i) => {
        for (const b of players.slice(i + 1)) {
          if (Math.abs(a.w - b.w) > 1.2) continue;
          // for a sneak the quarterback has his hands under the center: that is how it is played
          if (/-QB$/.test(a.id) && /-OL2$/.test(b.id)) continue;
          const names = `${a.id} and ${b.id} in ${offence} against ${defence}`;
          expect(Math.abs(a.u - b.u), names).toBeGreaterThan(3.3);
        }
      });
    }
  });

  it('is gone two seconds after the snap, without a jump on the way', () => {
    for (const [offence, defence] of PAIRS) {
      const { at } = lined(offence, defence);
      let before = at(0);
      for (let t = 1 / 60; t < 2; t += 1 / 60) {
        const now = at(t);
        now.forEach(({ moved, id }, i) => {
          expect(before[i]!.moved - moved, id).toBeGreaterThanOrEqual(0);
          // never faster than somebody can run
          expect((before[i]!.moved - moved) * 60, id).toBeLessThan(9);
        });
        before = now;
      }
      for (const { moved, id } of at(2)) expect(moved, id).toBe(0);
    }
  });

  it('is gone at once for somebody who gets his hands on the man with the ball', () => {
    for (const [offence, defence] of PAIRS) {
      const { live, formation } = lined(offence, defence);
      for (const { id } of live.actors) {
        const { du, dw } = formation.shift(id, 0.6, 1.8);
        expect(Math.hypot(du, dw), `${id} in ${offence} against ${defence}`).toBeCloseTo(0, 9);
        // the lines that face each other at the snap do not twitch
        const [still, begun] = [formation.shift(id, 0, 2), formation.shift(id, 1 / 60, 2)];
        const step = Math.hypot(still.du - begun.du, still.dw - begun.dw);
        expect(step * 60, id).toBeLessThan(22);
      }
    }
  });
});
