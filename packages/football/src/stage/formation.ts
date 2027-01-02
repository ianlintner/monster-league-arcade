/**
 * How both teams line up before the snap: the way the playbook and its cards draw it.
 *
 * The engine gives every player a lane of his own, three yards from the next one, because in the
 * side view it was made for nobody could be seen behind somebody else. From behind that leaves
 * holes in the line and puts the quarterback beside his center. So here they stand as they should,
 * and in the first moments of the play they slip into their lanes. Whoever starts with the ball is
 * where the engine has him, always: nothing pushes the player you steer.
 */
import {
  getDefensePlay,
  getOffensePlay,
  type DefenseFormationId,
  type DefenseSlot,
  type OffenseFormationId,
  type OffenseSlot,
} from '../sim/index';
import type { MatchView } from './matchView';

/** Yards to the right of the ball and beyond the line of scrimmage. */
type Place = readonly [across: number, ahead: number];

/** Room for a pair of shoulder pads. */
const PAD = 4.3;
/** The offence stands so far behind the line of scrimmage, and not on it. */
const UP = -0.7;
const LINE = { OL1: [-PAD, UP], OL2: [0, UP], OL3: [PAD, UP] } as const;

const OFFENSE: Readonly<Record<OffenseFormationId, Readonly<Record<OffenseSlot, Place>>>> = {
  GRAVEYARD_I_FORM: {
    ...LINE,
    QB: [0, -1.9],
    RB1: [0, -6],
    'RB2/WR': [-2.8, -4],
    'WR/TE': [14, UP],
  },
  CRYPT_SHOTGUN: {
    ...LINE,
    QB: [0, -5],
    RB1: [4, -5],
    'RB2/WR': [-15.5, UP],
    'WR/TE': [15.5, UP],
  },
  HAUNTED_SINGLEBACK: {
    ...LINE,
    QB: [0, -1.9],
    RB1: [0, -6],
    'RB2/WR': [-14.5, UP],
    'WR/TE': [PAD * 2, UP],
  },
  MONSTER_GOAL_LINE: {
    ...LINE,
    QB: [0, -1.6],
    RB1: [0, -4.6],
    'RB2/WR': [3.4, -3.2],
    'WR/TE': [PAD * 2, UP],
    OL3: [-PAD * 2, UP],
    OL1: [-PAD, UP],
    OL2: [0, UP],
  },
  SPECIAL_TEAMS: {
    ...LINE,
    QB: [0, -14],
    RB1: [-PAD * 2, UP],
    'RB2/WR': [PAD * 2, UP],
    'WR/TE': [15, UP],
  },
};

/** The defenders look through the gaps of the line, so that none is hidden behind a blocker. */
const RUSH = { DL1: [-6.4, 1.6], DL2: [-2.15, 1.9], DL3: [6.4, 1.6] } as const;

const DEFENSE: Readonly<Record<DefenseFormationId, Readonly<Record<DefenseSlot, Place>>>> = {
  BONE_CRUSH_4_3: {
    ...RUSH,
    LB1: [-5.2, 5.4],
    LB2: [3, 5.2],
    DB1: [-14, 8.5],
    DB2: [14, 8.5],
  },
  NICKEL_BANSHEE: {
    ...RUSH,
    LB1: [1.6, 5.4],
    LB2: [-15, 6],
    DB1: [-8.6, 9.5],
    DB2: [15, 9],
  },
  CRYPT_BLITZ: {
    ...RUSH,
    LB1: [-10.6, 2.4],
    LB2: [2.15, 2.4],
    DB1: [-14, 6.4],
    DB2: [14, 6.4],
  },
  GOAL_LINE_WALL: {
    ...RUSH,
    LB1: [-4.3, 4.6],
    LB2: [2.15, 2.4],
    DB1: [-10.6, 3],
    DB2: [10.6, 3],
  },
  PREVENT_HAUNT: {
    ...RUSH,
    LB1: [-8, 12],
    LB2: [8, 12],
    DB1: [-14, 22],
    DB2: [14, 22],
  },
};

/** Nobody lines up further from the middle of the field: he would be cut off by the picture. */
const WIDEST = 17.5;
/** Yards a second at which somebody slips into his lane, and the least time he takes for it. */
const SLIP = 4.6;
const SOONEST = 0.9;
/**
 * A tackle has to be seen where it happens: so close to the man with the ball, in yards, everybody
 * stands where the engine has him, and from so far away on he begins to get there. In the very
 * first moment, when both lines face each other, that does not count yet.
 */
const HAND_TO_HAND = 1.8;
const NEARING = 6.5;
const ENGAGED = 0.6;

export interface Shift {
  readonly du: number;
  readonly dw: number;
}
const NONE: Shift = { du: 0, dw: 0 };

const ease = (t: number): number => t * t * (3 - 2 * t);

/** For one play: how far everybody stands from where the engine has him. */
export class Formation {
  private readonly shifts = new Map<string, Shift>();
  /** Where the ball lies before the snap, in yards from the middle of the field. */
  readonly ball: number = 0;

  constructor({ live, session }: Pick<MatchView, 'live' | 'session'>) {
    const { selectedOffensePlayId: offence, selectedDefensePlayId: defence } = session;
    if (!live || !offence || !defence) return;
    const { formation } = getOffensePlay(offence);
    const attack = OFFENSE[formation];
    const defend = DEFENSE[getDefensePlay(defence).formation];
    const { carrier } = live;
    const [aside] = attack[slotOf(carrier.id) as OffenseSlot] ?? [0];
    this.ball = carrier.y - aside;
    for (const { id, side, x, y } of live.actors) {
      if (id === carrier.id) continue;
      const slot = slotOf(id);
      const place = side === 'OFFENSE' ? attack[slot as OffenseSlot] : defend[slot as DefenseSlot];
      if (!place) continue;
      const across = Math.max(-WIDEST, Math.min(WIDEST, this.ball + place[0]));
      this.shifts.set(id, { du: across - y, dw: place[1] - x });
    }
  }

  /**
   * How far somebody is from his place in the engine, so many seconds after the snap. `gap` is how
   * far the engine has him from the man with the ball.
   */
  shift(id: string, seconds: number, gap = Infinity): Shift {
    const all = this.shifts.get(id);
    if (!all) return NONE;
    const time = Math.max(SOONEST, Math.hypot(all.du, all.dw) / SLIP);
    if (seconds >= time) return NONE;
    const begun = Math.max(0, seconds);
    const far = Math.max(0, Math.min(1, (gap - HAND_TO_HAND) / (NEARING - HAND_TO_HAND)));
    const left = (1 - ease(begun / time)) * (1 - Math.min(1, begun / ENGAGED) * (1 - far));
    return { du: all.du * left, dw: all.dw * left };
  }
}

/** The name of the position in `home-QB`. */
const slotOf = (id: string): string => id.slice(id.indexOf('-') + 1);
