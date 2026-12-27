/** The words of the stand-in score line and prompts, from the running match. */
import { OLD_CAST, type HudLines, type Prompt } from '@monster-league/shared-core/stage';
import { KICK_METER, meterValue } from '../field/KickMeter';
import { catalogForDown, type MatchRuntime } from '../scenes/matchController';
import type { MatchSetup } from '../scenes/matchSetup';
import { CONTROLLERS_1P, PLAYER_HINTS, activeTeamFor } from '../scenes/playerControl';
import { getOffensePlay } from '../sim/index';

const ORDINALS = ['', '1ST', '2ND', '3RD', '4TH'];

const clock = (seconds: number): string =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** `touch` shows the on-screen buttons A, B and C instead of keyboard keys. */
export function hudLines(match: MatchRuntime, setup: MatchSetup, touch: boolean): HudLines {
  const { session } = match;
  const quarter = session.quarter > 4 ? 'OT' : `${ORDINALS[session.quarter]} QTR`;
  const goal = session.los + session.yardsToGo >= 100;
  const distance = goal ? 'GOAL' : String(Math.max(1, Math.round(session.yardsToGo)));
  return {
    score: [
      `${OLD_CAST[setup.home].zone.name} ${session.score.home}`,
      `${OLD_CAST[setup.away].zone.name} ${session.score.away}`,
      `${quarter} ${clock(session.clock)}`,
      `${ORDINALS[session.down]} & ${distance}`,
    ].join('   '),
    headline: match.mode === 'BANNER' ? headline(match) : match.nastyNotice,
    prompts: prompts(match, touch),
    meter:
      match.isKickPlay && match.mode === 'LIVE'
        ? {
            at: match.kickLocked ?? meterValue(match.kickHoldMs / 1000),
            from: KICK_METER.sweetBandMin,
            to: KICK_METER.sweetBandMax,
          }
        : null,
  };
}

/** The result of the play without the long tail some results have. */
function headline(match: MatchRuntime): string {
  if (match.gameOver) return `FINAL  ${match.session.score.home} - ${match.session.score.away}`;
  return match.bannerText.split(/[.!]\s/)[0]!.slice(0, 44);
}

function prompts(match: MatchRuntime, touch: boolean): Prompt[] {
  const { session } = match;
  const controllers = match.controllers ?? CONTROLLERS_1P;
  const team = activeTeamFor(controllers, session.possession);
  const player = controllers[team] === 'P2' ? PLAYER_HINTS.P2 : PLAYER_HINTS.P1;
  const keys = player.buttons.split('/');
  const on = (button: 'A' | 'B' | 'C', text: string): Prompt => ({
    button: touch ? button : keys['ABC'.indexOf(button)]!,
    text,
  });
  const attacking = team === session.possession;
  if (match.patChoice) return [on('A', 'KICK'), on('B', 'GO FOR 2')];
  if (match.gameOver) return [on('C', 'PLAY AGAIN'), on('B', 'CHANGE TEAMS')];
  switch (match.mode) {
    case 'PICK':
      if (!attacking) {
        const play = match.cpuPlayId ? getOffensePlay(match.cpuPlayId).name : 'THEY CALL A PLAY';
        return [{ button: '', text: play }];
      }
      return catalogForDown(session.down).map((play, i) => on('ABC'[i] as 'A', play.label));
    case 'PRE_SNAP':
      return attacking ? [on('C', 'HIKE'), on('A', 'AUDIBLE')] : [on('A', 'AUDIBLE')];
    case 'LIVE':
      if (match.isKickPlay) return attacking ? [on('C', 'HOLD, LET GO IN THE GREEN')] : [];
      if (!attacking) return [on('B', 'SWITCH'), on('A', 'DIVE')];
      if (!match.isPassPlay) return [on('A', 'DIVE'), on('C', 'TURBO')];
      if (!match.windowsOpen) return [on('C', 'FIND RECEIVERS')];
      if (touch) return [on('A', ''), on('B', ''), on('C', 'THROW')];
      // The letters float over the receivers, so say which key goes with which.
      return [{ button: '', text: 'THROW' }, on('A', 'TO A'), on('B', 'TO B'), on('C', 'TO C')];
    default:
      return [];
  }
}
