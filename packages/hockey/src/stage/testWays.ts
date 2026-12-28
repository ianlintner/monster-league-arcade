/** Ways to the moments of a hockey match that tests look at. */
import type { Skater, TeamId } from '../sim/types';
import type { PlayedGame } from './testGame';

/** Let play begin, with everybody spread out on the ice and the puck where it is wanted. */
export function playing(puck: { carrier: string | null; x?: number; y?: number }) {
  return ({ game, until, frame }: PlayedGame): void => {
    until(() => game.match.phase === 'PLAY');
    const { players } = game.match;
    players.forEach((skater, i) => {
      if (skater.role < 3) Object.assign(skater, { x: -40 + i * 11, y: i % 2 ? 24 : -24 });
    });
    const carrier = players.find(({ id }) => id === puck.carrier);
    const { x, y } = carrier ?? { x: 0, y: 0, ...puck };
    Object.assign(game.match.puck, { x, y, vx: 0, vy: 0, carrier: puck.carrier });
    game.match.puck.state = carrier ? 'CARRIED' : 'LOOSE';
    frame();
  };
}

export const skater = ({ game }: PlayedGame, id: string): Skater =>
  game.match.players.find((one) => one.id === id)!;

export function endOfPeriod(period: number, goals: Partial<Record<TeamId, number>> = {}) {
  return ({ game, until }: PlayedGame): void => {
    const { match: state } = game;
    until(() => state.phase === 'PLAY');
    state.period = period;
    state.playTicks = 60 * 60 - 1;
    Object.assign(state.stats.goals, { home: 0, away: 0, ...goals });
    until(() => state.phase === 'PERIOD_END');
  };
}

export const wait = (seconds: number) => (match: PlayedGame) => {
  for (let i = 0; i < seconds * 60; i++) match.frame();
};

export const result = (match: PlayedGame): void => {
  endOfPeriod(3, { home: 2, away: 1 })(match);
  match.until(() => match.game.match.phase === 'MATCH_END');
};
/** The final numbers, after the banner with the winner. */
export const numbers = (match: PlayedGame): void => {
  result(match);
  match.until(() => match.game.ui.covers);
  wait(0.8)(match);
};

export type Way = (match: PlayedGame) => void;
/** One way after the other. (An export called `then` would make a promise of this file.) */
export const inTurn =
  (...ways: Way[]): Way =>
  (match) =>
    ways.forEach((way) => way(match));

/** Open the pause menu. */
export function start(match: PlayedGame): void {
  match.tap('START');
  match.until(() => match.game.ui.paused, 1);
}
