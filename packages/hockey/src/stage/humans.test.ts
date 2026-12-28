import { describe, expect, it } from 'vitest';
import { emptySnapshot, type ArcadeButton, type InputSnapshot } from '@monster-league/shared-core';
import { createMatch } from '../sim/sim';
import type { MatchState } from '../sim/types';
import { Human, humanFrame } from './humans';

const stick = (x: number, y: number, ...pressed: ArcadeButton[]): InputSnapshot => {
  const snapshot = { ...emptySnapshot(), x, y };
  for (const button of pressed) {
    snapshot.pressed[button] = true;
    snapshot.buttons[button] = true;
  }
  return snapshot;
};

function playing(carrier: string | null): MatchState {
  const match = createMatch({ seed: 1, humans: ['home'] });
  match.phase = 'PLAY';
  match.puck.carrier = carrier;
  match.puck.state = carrier ? 'CARRIED' : 'LOOSE';
  return match;
}

describe('humanFrame', () => {
  it('skates up the screen toward the net the team attacks, for both teams', () => {
    // A stick pushed up is y = -1.
    const home = humanFrame(playing('home-1'), [new Human('home', 0)], 'home', () => stick(0, -1));
    expect(home.move['home-1']).toEqual({ x: 1, y: 0 });
    const away = humanFrame(playing('away-1'), [new Human('away', 0)], 'away', () => stick(0, -1));
    expect(away.move['away-1']).toEqual({ x: -1, y: 0 });
  });

  it('skates right on the screen when the stick is pushed right', () => {
    const frame = humanFrame(playing('home-1'), [new Human('home', 0)], 'home', () => stick(1, 0));
    expect(frame.move['home-1']).toEqual({ x: 0, y: 1 });
  });

  it('turns the stick to the screen, not to the team, for a second player who attacks down', () => {
    const { move } = humanFrame(playing('away-1'), [new Human('away', 1)], 'home', () =>
      stick(0, -1),
    );
    expect(move['away-1']).toEqual({ x: 1, y: 0 });
  });

  it('steers the skater with the puck, and gives him the shot, the pass and the turbo', () => {
    const human = new Human('home', 0);
    const frame = humanFrame(playing('home-2'), [human], 'home', () => stick(0, 0, 'A', 'B', 'C'));
    expect(frame.shoot).toEqual(['home-2']);
    expect(frame.pass).toEqual(['home-2']);
    expect(frame.turbo).toEqual(['home-2']);
    expect(frame.check).toEqual([]);
  });

  it('without the puck B switches to the free skater nearest to it, and C checks', () => {
    const match = playing('away-0');
    const [first, second, third] = match.players.filter((p) => p.team === 'home');
    Object.assign(first!, { x: -60, y: 0 });
    Object.assign(second!, { x: 5, y: 10 });
    Object.assign(third!, { x: 30, y: -20 });
    Object.assign(match.puck, { x: 28, y: -18 });
    const human = new Human('home', 0);
    human.selected = 'home-0';
    const frame = humanFrame(match, [human], 'home', () => stick(0, 0, 'B', 'C'));
    expect(human.selected).toBe('home-2');
    expect(frame.check).toEqual(['home-2']);
    expect(frame.pass).toEqual([]);
    expect(frame.shoot).toEqual([]);
  });

  it('never steers a goalie or a skater in the penalty box', () => {
    const match = playing(null);
    match.players.find((p) => p.id === 'home-0')!.penaltyBox = 5;
    const human = new Human('home', 0);
    human.selected = 'home-0';
    const { move } = humanFrame(match, [human], 'home', () => stick(1, 0));
    expect(Object.keys(move)).toHaveLength(1);
    expect(move['home-0']).toBeUndefined();
    expect(move['home-3']).toBeUndefined();
  });
});
