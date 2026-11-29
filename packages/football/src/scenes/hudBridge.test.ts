import { describe, expect, it } from 'vitest';
import type { GameSession } from '../sim/index';
import { composeReadyLine, type HudState } from './hudBridge';
import { CONTROLLERS_2P } from './playerControl';

function hudState(yardsToGo: number): HudState {
  return {
    session: { down: 4, yardsToGo, clock: 96, possession: 'home' } as unknown as GameSession,
    mode: 'PICK',
    bannerText: '',
    isKickPlay: false,
    kickLocked: null,
    cpuPlayId: null,
    huddleFingerprint: '',
  };
}

describe('composeReadyLine', () => {
  it('formats fractional yards to go as a whole number, never a raw float', () => {
    const line = composeReadyLine(hudState(9.086010663204098)).readyText;
    expect(line).toContain('DOWN 4 · 9 TO GO');
    expect(line).not.toContain('9.086');
  });

  it('shows INCHES for less than a yard, matching the scorebug label', () => {
    expect(composeReadyLine(hudState(0.4)).readyText).toContain('DOWN 4 · INCHES TO GO');
  });

  it('names P2 and arrow/ZXC binds when the away team has the ball in 2P', () => {
    const s = hudState(10);
    s.session = { ...s.session, possession: 'away' } as unknown as GameSession;
    s.controllers = CONTROLLERS_2P;
    const line = composeReadyLine(s).promptLine;
    expect(line).toContain('P2 — arrows + Z/X/C');
    expect(line).toContain('[A=Z]');
    expect(line).not.toContain('WASD');
  });

  it('advertises P2 Enter/C restart keys on the 2P final card when away has the ball', () => {
    const s = hudState(10);
    s.session = { ...s.session, possession: 'away', phase: 'GAME_OVER' } as unknown as GameSession;
    s.controllers = CONTROLLERS_2P;
    s.mode = 'BANNER';
    const line = composeReadyLine(s).promptLine;
    expect(line).toContain('FINAL');
    expect(line).toContain('[START=Enter]');
    expect(line).toContain('[C=C]');
  });
});
