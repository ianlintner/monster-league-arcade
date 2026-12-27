import { describe, expect, it } from 'vitest';
import { createMatch, step } from '../sim/sim';
import type { MatchState } from '../sim/types';
import { controlledSkater, cycleSkater, humanFrame, humanSlots } from './humanPlayers';
import { applyHumanKey } from './inputModel';

const onScreen = (s: { x: number; y: number }) => ({ x: s.x, y: s.y });

function live(humans: MatchState['cfg']['humans']): MatchState {
  const match = createMatch({ seed: 666, humans });
  for (let i = 0; i < 700 && match.phase !== 'PLAY'; i++) step(match);
  return match;
}

describe('hockey human players', () => {
  it('gives a solo player the home team and two players one team each', () => {
    expect(humanSlots(['home']).map((s) => s.team)).toEqual(['home']);
    expect(humanSlots(['home', 'away']).map((s) => s.team)).toEqual(['home', 'away']);
    expect(humanSlots(['away', 'home']).map((s) => s.team)).toEqual(['home', 'away']);
    expect(humanSlots(['away']).map((s) => s.team)).toEqual(['away']);
  });

  it('sends each player only to their own skater, on the same tick', () => {
    const match = live(['home', 'away']);
    const slots = humanSlots(match.cfg.humans);
    const [one, two] = slots;
    applyHumanKey(one!.input, 'KeyW', true, one!.layout);
    applyHumanKey(two!.input, 'ArrowDown', true, two!.layout);
    applyHumanKey(two!.input, 'KeyC', true, two!.layout);
    const a = controlledSkater(match, one!);
    const b = controlledSkater(match, two!);
    const frame = humanFrame(match, slots, onScreen);
    expect(a.team).toBe('home');
    expect(b.team).toBe('away');
    expect(frame.move).toEqual({ [a.id]: { x: 0, y: -1 }, [b.id]: { x: 0, y: 1 } });
    expect(frame.check).toEqual([b.id]);
    expect(frame.turbo).toEqual([b.id]);
    // One-shot orders are spent; held ones stay.
    const next = humanFrame(match, slots, onScreen);
    expect(next.check).toEqual([]);
    expect(next.turbo).toEqual([b.id]);
    const y = { a: a.y, b: b.y };
    for (let i = 0; i < 20; i++) step(match, humanFrame(match, slots, onScreen));
    expect(a.y).toBeLessThan(y.a);
    expect(b.y).toBeGreaterThan(y.b);
  });

  it('follows the puck carrier and otherwise cycles through skaters on the ice', () => {
    const match = live(['home']);
    const [slot] = humanSlots(match.cfg.humans);
    match.puck.carrier = 'home-2';
    expect(controlledSkater(match, slot!).id).toBe('home-2');
    match.puck.carrier = null;
    expect(controlledSkater(match, slot!).id).toBe('home-0');
    cycleSkater(match, slot!, -1);
    expect(controlledSkater(match, slot!).id).toBe('home-2');
    match.players.find((p) => p.id === 'home-0')!.penaltyBox = 5;
    cycleSkater(match, slot!);
    expect(controlledSkater(match, slot!).penaltyBox).toBe(0);
  });
});
