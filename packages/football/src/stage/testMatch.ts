/** Stand-ins for tests of the stage: plain blocks instead of pictures, and a match at rest. */
import {
  SIZE_STEPS,
  makeKit,
  type PropArt,
  type PropBox,
  type SpriteFrame,
} from '@monster-league/shared-core/stage';
import type { MatchView, StageTeam } from './footballStage';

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
  session: { possession, los },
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
