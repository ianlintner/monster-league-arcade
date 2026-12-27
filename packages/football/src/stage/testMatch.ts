/** Stand-ins for tests of the stage: plain blocks instead of pictures, and a match at rest. */
import {
  SIZE_STEPS,
  makeKit,
  type PropArt,
  type PropBox,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';
import { LivePlay } from '../field/LivePlay';
import { buildLivePlayInput } from '../field/fieldMapper';
import { GameSession } from '../sim/index';
import type { MatchView, StageTeam } from './matchView';

function block(width: number, height: number): SpriteFrame {
  const pixels = new Uint8Array(width * height).fill(1);
  return { width, height, footX: width >> 1, footY: height - 1, pixels };
}

/** A prop box that has every prop anybody asks for: a small block. */
export function anyProp(): PropBox {
  const art: PropArt = { kit: makeKit([0xdb6db6]), sizes: SIZE_STEPS.map(() => block(20, 16)) };
  return new Proxy(new Map<string, PropArt>(), {
    get: (map, key) => (key === 'get' ? () => art : Reflect.get(map, key, map)),
  });
}

export function blockTeam(): StageTeam {
  const frame = block(24, 48);
  return {
    book: { drawing: () => ({ frame, flip: false }) },
    kit: makeKit([0x4992ff]),
    zone: { name: 'TEST', field: 0x492492, letters: 0xffffff },
  };
}

/** A match between two plays, with the ball at `los`. */
export const quietMatch = ({
  los = 30,
  possession = 'home',
}: { los?: number; possession?: 'home' | 'away' } = {}): MatchView => ({
  mode: 'PICK',
  session: { possession, los, winner: null },
  gameOver: false,
  live: null,
  liveLos: los,
  liveElapsed: 0,
  firstDownFieldX: 0,
  isPassPlay: false,
  isKickPlay: false,
  windowsOpen: false,
  passingUntil: -1,
  ballHolderId: null,
  highlightDefender: -1,
  bannerKind: 'NEUTRAL',
  presentation: new Map(),
  ballFlight: null,
  looseBall: null,
  hazardManager: null,
  gasCloud: null,
  nastySnap: null,
});

/** A pass play at the snap: the quarterback of the home team has the ball at `los`. */
export function runningMatch(los = 40): MatchView {
  const session = new GameSession({ seed: 5, homeFaction: 'REAPERS', awayFaction: 'DEADSKINS' });
  session.coinToss('home');
  session.kickoff({ touchback: true });
  session.los = los;
  const live = new LivePlay(buildLivePlayInput(session, 'QUICK_SLANTS', 'BONE_CRUSH_BASE', 7));
  const { possession } = session;
  return {
    ...quietMatch({ los, possession }),
    mode: 'LIVE',
    live,
    isPassPlay: true,
    ballHolderId: live.carrier.id,
  };
}
