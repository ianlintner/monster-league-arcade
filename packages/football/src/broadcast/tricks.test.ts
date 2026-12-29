/** Dirty tricks are set between two plays, taken back, and spent on a play that they suit. */
import { beforeEach, describe, expect, it } from 'vitest';
import { GameSession } from '../sim/index';
import { TrickBox } from './tricks';

let session: GameSession;
let box: TrickBox;
beforeEach(() => {
  session = new GameSession({ seed: 7 });
  session.coinToss('home');
  session.kickoff({ touchback: true });
  session.possession = 'home';
  box = new TrickBox(session, 'home');
});
const state = (kind: string) => box.choices().find(({ id }) => id === kind)?.card.trick?.state;

describe('a dirty trick', () => {
  it('is only set at first, and the same press takes it back', () => {
    const left = box.left();
    expect(box.press('DYNAMITE_PITCH')).toBe(true);
    expect(state('DYNAMITE_PITCH')).toBe('set');
    expect(box.left(), 'nothing is spent yet').toBe(left);
    expect(box.press('DYNAMITE_PITCH')).toBe(true);
    expect(state('DYNAMITE_PITCH')).toBe('free');
  });

  it('waits for a play that it suits, and is gone for the half after that', () => {
    box.press('DYNAMITE_PITCH');
    expect(box.spend('PUNT')).toEqual([]);
    box.renew();
    expect(state('DYNAMITE_PITCH')).toBe('set');
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    expect(box.spend('RUN')).toEqual(['DYNAMITE_PITCH']);
    expect(state('DYNAMITE_PITCH')).toBe('used');
    expect(box.press('DYNAMITE_PITCH')).toBe('ALREADY USED THIS HALF');
  });

  it('says why the demon referee will not have it', () => {
    Object.assign(session.ref, { kind: 'DEMON_REF' });
    expect(box.press('BRIBE_REF')).toBe('THE DEMON REF CANNOT BE BOUGHT');
    expect(state('BRIBE_REF')).toBe('free');
  });

  it('is offered only on the side of the ball it is for', () => {
    expect(state('QB_CRYPT_BLITZ')).toBeUndefined();
    const defence = new TrickBox(session, 'away');
    expect(defence.choices().map(({ id }) => id)).toContain('QB_CRYPT_BLITZ');
    expect(defence.choices().map(({ id }) => id)).not.toContain('DYNAMITE_PITCH');
  });
});
