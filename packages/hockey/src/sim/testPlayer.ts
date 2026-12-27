/**
 * Stand-in players for tests: what a person with one skater does, without a person. They see
 * only positions, so the same player works on the bare engine and on the running page.
 */
import type { InputFrame, MatchState, TeamId, Vec } from './types';

/** What a player can see. */
export interface RinkView {
  readonly puck: Vec & { readonly carrier: string | null };
  readonly players: ReadonlyArray<
    Vec & { readonly id: string; readonly team: TeamId; readonly role: number }
  >;
}

/** What a player does with the controls for one tick. */
export interface PlayerIntent {
  readonly move: Vec;
  readonly shoot: boolean;
  readonly check: boolean;
}

const distance = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
const unit = (x: number, y: number): Vec => {
  const length = Math.hypot(x, y);
  return length < 0.5 ? { x: 0, y: 0 } : { x: x / length, y: y / length };
};

/** The x of the net a team shoots at. */
const netX = (team: TeamId): number => (team === 'home' ? 95 : -95);
/** Inside this distance a player shoots. */
const SHOT_RANGE = 34;
/** A rival this close ahead has to be skated around. */
const SWERVE_RANGE = 14;
/** This far from the middle of the rink the way round is inwards: the corners are dead ends. */
const NEAR_BOARDS = 20;
const CHECK_RANGE = 4.5;

/**
 * Chase the puck; with it, skate at the net around whoever is in the way and shoot in range;
 * without it, hit the rival who has it.
 */
export function playSkater(view: RinkView, id: string): PlayerIntent {
  const me = view.players.find((p) => p.id === id)!;
  const rivals = view.players.filter((p) => p.team !== me.team && p.role < 3);
  if (view.puck.carrier === id) {
    const net = { x: netX(me.team), y: 0 };
    const ahead = unit(net.x - me.x, net.y - me.y);
    const blocker = rivals.find((r) => {
      const to = unit(r.x - me.x, r.y - me.y);
      return distance(r, me) < SWERVE_RANGE && to.x * ahead.x + to.y * ahead.y > 0.4;
    });
    // Go round on the side he is not on; near the boards, or when he is dead ahead, inwards.
    const inwards = -Math.sign(me.y) || 1;
    const open = Math.abs(me.y) > NEAR_BOARDS ? inwards : Math.sign(me.y - (blocker?.y ?? 0));
    const side = blocker ? open || inwards : 0;
    const move = unit(ahead.x, ahead.y + side * 1.6);
    return { move, shoot: distance(me, net) < SHOT_RANGE, check: false };
  }
  const carrier = rivals.find((r) => r.id === view.puck.carrier);
  const target = carrier ?? view.puck;
  return {
    move: unit(target.x - me.x, target.y - me.y),
    shoot: false,
    check: carrier !== undefined && distance(carrier, me) < CHECK_RANGE,
  };
}

/** Orders for every human team: each player drives the carrier, or whoever is nearest. */
export function humanOrders(match: MatchState): InputFrame {
  const frame: Required<InputFrame> = { move: {}, shoot: [], pass: [], check: [], turbo: [] };
  for (const team of match.cfg.humans) {
    const mates = match.players.filter((p) => p.team === team && p.role < 3 && p.penaltyBox <= 0);
    const nearest = [...mates].sort((a, b) => distance(a, match.puck) - distance(b, match.puck))[0];
    const me = mates.find((p) => p.id === match.puck.carrier) ?? nearest;
    if (!me) continue;
    const { move, shoot, check } = playSkater(match, me.id);
    frame.move[me.id] = move;
    frame.turbo.push(me.id);
    if (shoot) frame.shoot.push(me.id);
    if (check) frame.check.push(me.id);
  }
  return frame;
}
