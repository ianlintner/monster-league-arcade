/** Stand-ins for tests of the stage: plain blocks instead of pictures, and a match at rest. */
import { vi } from 'vitest';
import {
  Stage,
  makeKit,
  type Picture,
  type PropBox,
  type SpriteFrame,
  type Upright,
} from '@monster-league/shared-core/stage';
import served from '../../../../public/assets/stage/props.json';
import { LivePlay } from '../field/LivePlay';
import { buildLivePlayInput } from '../field/fieldMapper';
import { GameSession } from '../sim/index';
import type { MatchView, StageTeam } from './matchView';

function block(width: number, height: number): SpriteFrame {
  const pixels = new Uint8Array(width * height).fill(1);
  return { width, height, footX: width >> 1, footY: height - 1, pixels };
}

/** Every prop as a solid block of its real size, so it covers at least what the real one does. */
export function anyProp(): PropBox {
  return {
    get: (name) => ({
      kit: makeKit([0xdb6db6]),
      sizes: served[name as keyof typeof served].map(([, , wide, tall]) => block(wide!, tall!)),
    }),
  };
}

/**
 * Paint one body in a colour that nothing else has. Returns how much of it a finished picture
 * shows: 1 is all of it.
 */
export function tagged(id: string): (picture: Picture) => number {
  const TAG = 0xff123456;
  const kit = { bands: Array.from({ length: 4 }, () => new Uint32Array(64).fill(TAG)) };
  let whole = 0;
  const tag = (body: Upright): Upright => ({
    ...body,
    kit,
    drawing: (size) => {
      const drawing = body.drawing(size);
      whole = drawing.frame.pixels.filter(Boolean).length;
      return drawing;
    },
  });
  const { draw } = Stage.prototype;
  vi.spyOn(Stage.prototype, 'draw').mockImplementation(function (this: Stage, bodies, ...layers) {
    draw.call(
      this,
      bodies.map((body) => (body.id === id ? tag(body) : body)),
      ...layers,
    );
  });
  return ({ pixels }) => pixels.filter((colour) => colour === TAG).length / whole;
}

export function blockTeam(): StageTeam {
  const frame = block(24, 48);
  const player = { book: { drawing: () => ({ frame, flip: false }) }, kit: makeKit([0x4992ff]) };
  return { zone: { name: 'TEST', field: 0x492492, letters: 0xffffff }, dressed: () => player };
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

/** A pass play at the snap: the quarterback has the ball at `los`. */
export function runningMatch(los = 40, offence: 'home' | 'away' = 'home'): MatchView {
  const session = new GameSession({ seed: 5, homeFaction: 'REAPERS', awayFaction: 'DEADSKINS' });
  session.coinToss('home');
  session.kickoff({ touchback: true });
  Object.assign(session, { los, possession: offence });
  const [attack, defence] = ['QUICK_SLANTS', 'BONE_CRUSH_BASE'];
  const live = new LivePlay(buildLivePlayInput(session, attack, defence, 7));
  const quiet = quietMatch({ los, possession: offence });
  return {
    ...quiet,
    session: { ...quiet.session, selectedOffensePlayId: attack, selectedDefensePlayId: defence },
    mode: 'LIVE',
    live,
    isPassPlay: true,
    ballHolderId: live.carrier.id,
  };
}
