/**
 * Dirty tricks between two plays. A trick is only set while the cards are up, and can be taken back;
 * it is spent when a play is called that it works with. The rules have the last word.
 */
import { trickChoices, type Choice } from '@monster-league/shared-core/ui16';
import { REFUSALS } from './news';
import {
  NASTY_INFO,
  type GameSession,
  type NastyKind,
  type NastyRejection,
  type OffensePlayKind,
  type TeamId,
} from '../sim/index';

const isKick = (play: OffensePlayKind): boolean => play === 'PUNT' || play === 'FIELD_GOAL';

/** Whether a trick does anything on such a play. The rules would take it anyway and let it fizzle. */
export function suits(kind: NastyKind, play: OffensePlayKind): boolean {
  switch (kind) {
    case 'PUMPKIN_BOMB_PASS':
      return play === 'PASS';
    case 'DYNAMITE_PITCH':
      return play === 'RUN';
    case 'BAT_WING_JET_BOOST':
    case 'GHOUL_GAS':
    case 'QB_CRYPT_BLITZ':
      return !isKick(play);
    default:
      return true;
  }
}

export class TrickBox {
  private readonly session: GameSession;
  private readonly team: TeamId;
  private set: NastyKind[] = [];

  constructor(session: GameSession, team: TeamId) {
    this.session = session;
    this.team = team;
  }

  /** What was set for a play that did not suit it is still set, as long as it is on offer. */
  renew(): void {
    const offer = this.offer.map(({ kind }) => kind);
    this.set = this.set.filter((kind) => offer.includes(kind) && this.barred(kind) === null);
  }

  choices(): Choice[] {
    return trickChoices(this.offer, (kind) => this.stateOf(kind as NastyKind));
  }

  /** How many can still be called this half. */
  left(): number {
    return this.offer.filter(({ kind }) => this.barred(kind) === null).length;
  }

  /** Set a trick or take it back; a trick the rules will not have comes with the reason. */
  press(kind: NastyKind): true | string {
    const why = this.barred(kind);
    if (why) return REFUSALS[why];
    const others = this.set.filter((other) => other !== kind);
    this.set = others.length < this.set.length ? others : [...this.set, kind];
    return true;
  }

  /** A play is called: spend what suits it. Returns the tricks that are on. */
  spend(play: OffensePlayKind): NastyKind[] {
    const now = this.set.filter((kind) => suits(kind, play));
    this.set = this.set.filter((kind) => !now.includes(kind));
    return now.filter((kind) => this.session.callNasty(this.team, kind).ok);
  }

  private get offer() {
    const side = this.team === this.session.possession ? 'OFFENSE' : 'DEFENSE';
    return Object.values(NASTY_INFO).filter((info) => info.side === side || info.side === 'ANY');
  }

  private stateOf(kind: NastyKind): 'free' | 'set' | 'used' {
    if (this.barred(kind) === 'ALREADY_USED_THIS_HALF') return 'used';
    return this.set.includes(kind) ? 'set' : 'free';
  }

  /** What the rules let us know before a play is called. */
  private barred(kind: NastyKind): NastyRejection | null {
    const { charges, half, ref } = this.session;
    if (!charges.available(this.team, kind, half)) return 'ALREADY_USED_THIS_HALF';
    const onRef = kind === 'BRIBE_REF' || kind === 'KILL_REF';
    return onRef && ref.kind === 'DEMON_REF' ? 'DEMON_REF_PRESENT' : null;
  }
}
