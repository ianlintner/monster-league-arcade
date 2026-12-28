/** What the three cards offer: plays by down, defences, and the kick after a touchdown. */
import { decideCoachPlay } from '../ai/AICoach';
import {
  DEFENSE_FORMATIONS,
  DEFENSE_PLAYS,
  OFFENSE_FORMATIONS,
  OFFENSE_PLAYS,
  type GameSession,
  type TeamId,
} from '../sim/index';
import { defenseChoices, offenseChoices, type Choice } from '@monster-league/shared-core/ui16';

/** The other side is chosen when a play has been called, so no card can show how it lines up. */
const OFFENSE = offenseChoices(Object.values(OFFENSE_PLAYS), OFFENSE_FORMATIONS);
const DEFENSE = defenseChoices(Object.values(DEFENSE_PLAYS), DEFENSE_FORMATIONS);
const KICKS: readonly string[] = ['PUNT', 'FIELD_GOAL'];
/** The run for a last yard when the coach would rather kick. */
const LAST_YARD = 'INSIDE_GORE_RUN';

const play = (id: string): Choice => OFFENSE.find((choice) => choice.id === id)!;
const retitled = (id: string, card: { title?: string; tag: string }, name = id): Choice => ({
  id: name,
  card: { ...play(id).card, ...card },
});

type Situation = Pick<GameSession, 'down' | 'yardsToGo' | 'los' | 'quarter' | 'clock' | 'score'> &
  Pick<GameSession, 'possession' | 'roster' | 'ref'>;

/** The play our own coach would call. */
export function coachTip(s: Situation, team: TeamId): string {
  const attack = team === s.possession;
  const call = decideCoachPlay({
    down: s.down,
    yardsToGo: s.yardsToGo,
    los: s.los,
    quarter: s.quarter,
    clockSeconds: s.clock,
    score: s.score,
    team,
    aiIsOffense: attack,
    ownCasualties: s.roster[team].casualties,
    refBribedAgainst: s.ref.isBribed && s.ref.bribedBy !== team,
    demonRefActive: s.ref.kind === 'DEMON_REF',
    availableNasties: [],
  });
  return attack ? call.offensePlayId : call.defensePlayId;
}

/**
 * Cards for the team with the ball. On fourth down both kicks and going for it come first, side by
 * side, whatever the coach thinks; all other plays are on the pages behind them.
 */
export function offenseCards(down: number, tip: string): readonly Choice[] {
  if (down < 4) return OFFENSE;
  const daring = KICKS.includes(tip) ? LAST_YARD : tip;
  const first = [...KICKS.map(play), retitled(daring, { tag: 'GO FOR IT' })];
  return [...first, ...OFFENSE.filter(({ id }) => !first.some((choice) => choice.id === id))];
}

export const defenseCards = (): readonly Choice[] => DEFENSE;

/** After a touchdown: the ids are those of `GameSession.extraPoint`. */
export const extraPointCards = (): readonly Choice[] => [
  retitled('FIELD_GOAL', { title: 'KICK IT', tag: '1 POINT' }, 'KICK'),
  retitled('TOMBSTONE_PLUNGE', { title: 'GO FOR TWO', tag: '2 POINTS' }, 'CONVERSION'),
];
