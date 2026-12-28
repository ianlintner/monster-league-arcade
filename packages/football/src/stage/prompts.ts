/**
 * What the buttons do from the line-up to the whistle. Every prompt names a button that really does
 * something at this moment; the test presses each one of them. At all other times the cards, the
 * banners and the menus of the interface name their own buttons.
 */
import type { Prompt } from '@monster-league/shared-core/ui16';
import type { MatchRuntime } from '../scenes/matchController';
import { CONTROLLERS_1P, activeTeamFor } from '../scenes/playerControl';
import {
  NASTY_INFO,
  getDefensePlay,
  getOffensePlay,
  nastyMenu,
  type NastyKind,
  type TeamId,
} from '../sim/index';

const BUTTONS = ['A', 'B', 'C'] as const;
type Slot = (typeof BUTTONS)[number];
const KICK = 'HOLD, LET GO IN THE GREEN';

const line = (button: Slot, label: string): Prompt => ({
  button,
  label: label.replace(/\s*\(.*\)$/, '').toUpperCase(),
});

export function prompts(match: MatchRuntime): readonly Prompt[] {
  if (match.gameOver || match.patChoice) return [];
  const { possession } = match.session;
  const team = activeTeamFor(match.controllers ?? CONTROLLERS_1P, possession);
  const attacking = team === possession;
  if (match.mode === 'PRE_SNAP') return beforeTheSnap(match, team, attacking);
  return match.mode === 'LIVE' ? duringThePlay(match, attacking) : [];
}

/** The line-up, or the menu of audibles, dirty tricks or the referee that a player has opened. */
function beforeTheSnap(match: MatchRuntime, team: TeamId, attacking: boolean): Prompt[] {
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
        line('A', plays[0]!),
        line('B', plays[1]!),
        ...(tricks.some(Boolean) ? [line('C', 'DIRTY TRICKS')] : []),
      ];
    }
    case 'NASTY_MENU':
      return tricks.flatMap((trick, i) =>
        trick ? [line(BUTTONS[i]!, NASTY_INFO[trick].name)] : [],
      );
    case 'REF_MENU':
      return [
        ...refs.map((ref) => line(ref === 'BRIBE_REF' ? 'A' : 'B', NASTY_INFO[ref].name)),
        line('C', 'BACK'),
      ];
    default:
      // On a kick the press that snaps the ball is already the one that swings the meter.
      return [
        ...(attacking ? [line('C', match.isKickPlay ? KICK : 'HIKE')] : []),
        line('A', 'CHANGE PLAY'),
      ];
  }
}

/** Whether the rules would accept this trick: each works once a half, and no demon takes money. */
function allowed({ session }: MatchRuntime, team: TeamId, kind: NastyKind): boolean {
  const demon = session.ref.kind === 'DEMON_REF' && kind.endsWith('_REF');
  return !demon && session.charges.available(team, kind, session.half);
}

function duringThePlay(match: MatchRuntime, attacking: boolean): Prompt[] {
  const { live } = match;
  // While the ball is in the air everybody has to wait for it.
  if (!live || match.ballFlight) return [];
  if (match.isKickPlay) return attacking && match.kickLocked === null ? [line('C', KICK)] : [];
  if (!attacking) return [line('B', 'SWITCH'), line('A', 'DIVE')];
  const weapon = match.nastyFields.weapon(match.session.effects, match.liveElapsed);
  const fire = weapon ? [line('B', weapon === 'GRENADE' ? 'GRENADE' : 'DROP THE GAS')] : [];
  if (!match.isPassPlay) return [line('A', 'DIVE'), line('C', 'TURBO'), ...fire];
  // Once the passer has crossed the line he can only run.
  if (live.carrier.x > 0) return [line('C', 'TURBO'), ...(match.windowsOpen ? [] : fire)];
  if (!match.windowsOpen) return [line('C', 'FIND RECEIVERS'), ...fire];
  // one word for three buttons; the letters over the receivers say who gets it
  return BUTTONS.map((letter) => line(letter, letter === 'C' ? 'THROW' : ''));
}
