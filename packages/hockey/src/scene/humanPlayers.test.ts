import { describe, expect, it } from 'vitest';
import { createMatch, step } from '../sim/sim';
import type { MatchState } from '../sim/types';
import { controlledSkater, cycleSkater, humanFrame, humanSlots } from './humanPlayers';
import { createHockeyInput } from './inputModel';

function live(humans: MatchState['cfg']['humans']): MatchState {
  const match = createMatch({ seed: 666, humans });
  while (match.phase !== 'PLAY') step(match);
  return match;
}

/** A match with its players' shared controls, polled once per tick like the scene does. */
function seated(humans: MatchState['cfg']['humans']) {
  const match = live(humans);
  const slots = humanSlots(match.cfg.humans);
  const input = createHockeyInput(slots.length);
  const orders = () =>
    humanFrame(
      match,
      slots,
      slots.map(({ player }) => input.poll(player)),
    );
  return { match, slots, input, orders };
}

describe('hockey human players', () => {
  it('gives a solo player the home team and two players one team each', () => {
    expect(humanSlots(['home']).map((s) => s.team)).toEqual(['home']);
    expect(humanSlots(['away', 'home']).map((s) => [s.team, s.player])).toEqual([
      ['home', 0],
      ['away', 1],
    ]);
    expect(humanSlots(['away']).map((s) => [s.team, s.player])).toEqual([['away', 0]]);
  });

  it('sends each player only to their own skater, on the same tick', () => {
    const { match, slots, input, orders } = seated(['home', 'away']);
    input.setKey('KeyW', true);
    input.setKey('ArrowDown', true);
    input.setKey('KeyC', true);
    const [a, b] = slots.map((slot) => controlledSkater(match, slot));
    const frame = orders();
    expect([a!.team, b!.team]).toEqual(['home', 'away']);
    expect(frame.move).toEqual({ [a!.id]: { x: 0, y: -1 }, [b!.id]: { x: 0, y: 1 } });
    expect(frame.check).toEqual([b!.id]);
    expect(frame.turbo).toEqual([b!.id]);
    // A press is spent; what is held stays.
    expect(orders()).toMatchObject({ check: [], turbo: [b!.id] });
    const y = { a: a!.y, b: b!.y };
    for (let i = 0; i < 20; i++) step(match, orders());
    expect(a!.y).toBeLessThan(y.a);
    expect(b!.y).toBeGreaterThan(y.b);
  });

  it('turbo lasts while anything holds it: a key, a finger on CHECK or one on TURBO', () => {
    const { input, orders } = seated(['home']);
    const turbo = (): boolean => orders().turbo!.length > 0;
    for (const pad of ['TURBO', 'C']) {
      input.setKey('ShiftLeft', true);
      input.setTouch(0, pad, true);
      expect(turbo()).toBe(true);
      input.setTouch(0, pad, false);
      expect(turbo(), `Shift is still down after ${pad}`).toBe(true);
      input.setTouch(0, pad, true);
      input.setKey('ShiftLeft', false);
      expect(turbo(), `${pad} is still down after Shift`).toBe(true);
      input.setTouch(0, pad, false);
      expect(turbo()).toBe(false);
    }
  });

  it('shoots, passes, checks and switches once per press', () => {
    const { match, slots, input, orders } = seated(['home']);
    const [slot] = slots;
    match.puck.carrier = null;
    for (const button of ['A', 'B', 'C', 'SWITCH']) input.setTouch(0, button, true);
    const before = controlledSkater(match, slot!).id;
    const frame = orders();
    const id = controlledSkater(match, slot!).id;
    expect(id).not.toBe(before);
    expect(frame).toMatchObject({ shoot: [id], pass: [id], check: [id] });
    expect(orders()).toMatchObject({ shoot: [], pass: [], check: [] });
    expect(controlledSkater(match, slot!).id).toBe(id);
  });

  it('follows the puck carrier and otherwise goes through the skaters on the ice', () => {
    const match = live(['home']);
    const [slot] = humanSlots(match.cfg.humans);
    match.puck.carrier = 'home-2';
    expect(controlledSkater(match, slot!).id).toBe('home-2');
    match.puck.carrier = null;
    const seen = [0, 1, 2, 3].map(() => {
      const { id } = controlledSkater(match, slot!);
      cycleSkater(match, slot!);
      return id;
    });
    expect(seen).toEqual(['home-0', 'home-1', 'home-2', 'home-0']);
    match.players.find((p) => p.id === 'home-1')!.penaltyBox = 5;
    for (let i = 0; i < 4; i++) {
      cycleSkater(match, slot!);
      expect(controlledSkater(match, slot!).penaltyBox).toBe(0);
    }
  });
});
