/** The words of the stand-in score line, headline and prompts, from the running match. */
import { OLD_CAST, type HudLines } from '@monster-league/shared-core/stage';
import { KICK_METER, meterValue } from '../field/KickMeter';
import type { MatchRuntime } from '../scenes/matchController';
import type { MatchSetup } from '../scenes/matchSetup';
import { opponentOf } from '../scenes/playerControl';
import type { TeamId } from '../sim/index';
import { prompts } from './prompts';

const ORDINALS = ['', '1ST', '2ND', '3RD', '4TH'];

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** `touch` shows the on-screen buttons A, B and C instead of keyboard keys. */
export function hudLines(match: MatchRuntime, setup: MatchSetup, touch: boolean): HudLines {
  const { session } = match;
  const name = (team: TeamId): string => OLD_CAST[setup[team]].zone.name;
  const goal = session.los + session.yardsToGo >= 100;
  const distance = goal ? 'GOAL' : String(Math.max(1, Math.round(session.yardsToGo)));
  const kicking = match.isKickPlay && (match.mode === 'PRE_SNAP' || match.mode === 'LIVE');
  return {
    score: [
      `${name('home')} ${session.score.home}`,
      `${name('away')} ${session.score.away}`,
      `Q${session.quarter} ${clock(session.clock)}`,
      ...(match.gameOver ? [] : [`${ORDINALS[session.down]} & ${distance}`]),
    ],
    ...headline(match, name),
    prompts: prompts(match, touch),
    meter: kicking
      ? {
          at: match.mode === 'LIVE' ? (match.kickLocked ?? meterValue(match.kickHoldMs / 1000)) : 0,
          from: KICK_METER.sweetBandMin,
          to: KICK_METER.sweetBandMax,
        }
      : null,
  };
}

/** What just happened, in a few big words, and a line below them that says more. */
function headline(
  match: MatchRuntime,
  name: (team: TeamId) => string,
): Pick<HudLines, 'headline' | 'detail'> {
  const { session, bannerKind } = match;
  if (match.gameOver) return { headline: 'FINAL', detail: verdict(match, name) };
  if (match.mode !== 'BANNER') return { headline: match.nastyNotice };
  if (bannerKind === 'HALFTIME') {
    return { headline: 'HALF TIME', detail: `${name(session.secondHalfReceiver)} GET THE BALL` };
  }
  if (bannerKind === 'QUARTER_END') return { headline: `END OF Q${session.quarter}` };
  // What a play adds to its result, like a penalty, goes to the line below.
  const [big, ...more] = match.bannerText.replace(/([.!])(?: ·)? /, '$1 · ').split(' · ');
  return { headline: big!, ...(more.length > 0 ? { detail: more.join(' · ') } : {}) };
}

function verdict({ session }: MatchRuntime, name: (team: TeamId) => string): string {
  const { winner, score, endReason } = session;
  if (!winner) return `A TIE  ${score.home} - ${score.away}`;
  const loser = opponentOf(winner);
  if (endReason === 'FORFEIT_BY_CARNAGE') {
    return `${name(winner)} WIN - ${name(loser)} LOST TOO MANY MONSTERS`;
  }
  return `${name(winner)} WIN  ${score[winner]} - ${score[loser]}`;
}
