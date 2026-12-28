/**
 * What the buttons do right now. Every prompt names a button that really does something at this
 * moment, in every state and mode of the match; the test presses each one of them.
 */
import type { Prompt } from '@monster-league/shared-core/stage';
import { catalogForDown, type MatchRuntime } from '../scenes/matchController';
import { CONTROLLERS_1P, PLAYER_HINTS, activeTeamFor } from '../scenes/playerControl';
import {
  NASTY_INFO,
  getDefensePlay,
  getOffensePlay,
  nastyMenu,
  type NastyKind,
  type TeamId,
} from '../sim/index';

const BUTTONS = ['A', 'B', 'C'] as const;
const KICK = 'HOLD, LET GO IN THE GREEN';
/** A button with what it does, or only words. */
type Line = readonly [button: 'A' | 'B' | 'C', does: string] | string;

/** `touch` names the on-screen buttons A, B and C instead of keyboard keys. */
export function prompts(match: MatchRuntime, touch: boolean): Prompt[] {
  const { possession } = match.session;
  const controllers = match.controllers ?? CONTROLLERS_1P;
  const team = activeTeamFor(controllers, possession);
  // Everybody may answer the result; before it only the player whose turn it is.
  const second = controllers[team] === 'P2' && !match.gameOver;
  const keys = (second ? PLAYER_HINTS.P2 : PLAYER_HINTS.P1).buttons.split('/');
  // The touch controls are the first player's.
  const pad = touch && !second;
  return linesFor(match, team, pad).map((line) => {
    if (typeof line === 'string') return { button: '', text: line };
    const [button, text] = line;
    return { button: pad ? button : keys[BUTTONS.indexOf(button)]!, text };
  });
}

function linesFor(match: MatchRuntime, team: TeamId, touch: boolean): readonly Line[] {
  if (match.patChoice) {
    const left = Math.max(1, Math.ceil(match.patChoice.remaining));
    return [['A', 'KICK'], ['B', 'GO FOR 2'], `KICK IN ${left}`];
  }
  if (match.gameOver) return afterTheMatch(match);
  const attacking = team === match.session.possession;
  switch (match.mode) {
    case 'PICK':
      if (!attacking) {
        return [match.cpuPlayId ? getOffensePlay(match.cpuPlayId).name : 'THEY CALL A PLAY'];
      }
      return catalogForDown(match.session.down).map((play, i) => [BUTTONS[i]!, play.label]);
    case 'PRE_SNAP':
      return beforeTheSnap(match, team, attacking);
    case 'LIVE':
      return duringThePlay(match, attacking, touch);
    default:
      return [];
  }
}

function afterTheMatch(match: MatchRuntime): Line[] {
  // For a moment no button counts, so a tap from the last play cannot skip the result.
  if (match.bannerTimer > 0) return [];
  if (match.bowl) return [['A', 'BACK TO THE BRACKET']];
  return [
    ['C', 'PLAY AGAIN'],
    ['B', 'CHANGE TEAMS'],
  ];
}

/** The line-up, or the menu of audibles, dirty tricks or the referee that a player has opened. */
function beforeTheSnap(match: MatchRuntime, team: TeamId, attacking: boolean): Line[] {
  const { session, audible } = match;
  const refs = (['BRIBE_REF', 'KILL_REF'] as const).filter((kind) => allowed(match, team, kind));
  const offence = session.selectedOffensePlayId;
  const kind = attacking && offence ? getOffensePlay(offence).kind : null;
  // Nothing helps a kick: the rules take the trick and let it fizzle out.
  const tricks = nastyMenu(attacking ? 'OFFENSE' : 'DEFENSE', kind).map((trick) =>
    !match.isKickPlay && allowed(match, team, trick) ? trick : null,
  );
  switch (audible?.state) {
    case 'AUDIBLE_MENU': {
      const plays = attacking
        ? getOffensePlay(offence!).audibles.map((id) => getOffensePlay(id).name)
        : getDefensePlay(session.selectedDefensePlayId!).audibles.map(
            (id) => getDefensePlay(id).name,
          );
      return [
        ['A', plays[0]!],
        ['B', plays[1]!],
        ...(tricks.some(Boolean) ? [['C', 'DIRTY TRICKS'] as const] : []),
      ];
    }
    case 'NASTY_MENU': {
      const left = tricks.flatMap((trick, i): Line[] =>
        trick ? [[BUTTONS[i]!, NASTY_INFO[trick].name]] : [],
      );
      return left.length > 0 ? left : ['NO TRICKS LEFT'];
    }
    case 'REF_MENU':
      return [
        ...refs.map((ref): Line => [ref === 'BRIBE_REF' ? 'A' : 'B', NASTY_INFO[ref].name]),
        ['C', 'BACK'],
      ];
    default:
      // On a kick the press that snaps the ball is already the one that swings the meter.
      return [
        ...(attacking ? [['C', match.isKickPlay ? KICK : 'HIKE'] as const] : []),
        ['A', 'AUDIBLE'],
        ...(refs.length > 0 ? [['B', 'REFEREE'] as const] : []),
      ];
  }
}

/** Whether the rules would accept this trick: each works once a half, and no demon takes money. */
function allowed({ session }: MatchRuntime, team: TeamId, kind: NastyKind): boolean {
  const demon = session.ref.kind === 'DEMON_REF' && kind.endsWith('_REF');
  return !demon && session.charges.available(team, kind, session.half);
}

function duringThePlay(match: MatchRuntime, attacking: boolean, touch: boolean): Line[] {
  const { live } = match;
  // While the ball is in the air everybody has to wait for it.
  if (!live || match.ballFlight) return [];
  if (match.isKickPlay) {
    return attacking && match.kickLocked === null ? [['C', KICK]] : [];
  }
  if (!attacking) {
    return [
      ['B', 'SWITCH'],
      ['A', 'DIVE'],
    ];
  }
  const weapon = match.nastyFields.weapon(match.session.effects, match.liveElapsed);
  const fire: Line[] = weapon ? [['B', weapon === 'GRENADE' ? 'GRENADE' : 'DROP THE GAS']] : [];
  if (!match.isPassPlay) return [['A', 'DIVE'], ['C', 'TURBO'], ...fire];
  // Once the passer has crossed the line he can only run.
  if (live.carrier.x > 0) return [['C', 'TURBO'], ...(match.windowsOpen ? [] : fire)];
  if (!match.windowsOpen) return [['C', 'FIND RECEIVERS'], ...fire];
  if (touch) {
    return [
      ['A', ''],
      ['B', ''],
      ['C', 'THROW'],
    ];
  }
  // The letters float over the receivers, so say which key goes with which.
  return ['THROW', ...BUTTONS.map((letter): Line => [letter, `TO ${letter}`])];
}
