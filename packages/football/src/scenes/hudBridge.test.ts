import { describe, expect, it } from 'vitest';
import type { GameSession } from '../sim/index';
import { composeReadyLine, isTouchMode, type HudState } from './hudBridge';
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

  it('keeps desktop keyboard prompts unchanged without touch mode', () => {
    document.body.classList.remove('gsn-touch-ready');
    expect(isTouchMode()).toBe(false);
    const s = hudState(10);
    s.mode = 'LIVE';
    const line = composeReadyLine(s).promptLine;
    expect(line).toContain('WASD run');
    expect(line).toContain('[A=J]');
  });

  it('advertises every result-card input to touch players', () => {
    document.body.classList.add('gsn-touch-ready');
    const s = hudState(10);
    s.session = { ...s.session, phase: 'GAME_OVER' } as unknown as GameSession;
    s.mode = 'BANNER';
    expect(composeReadyLine(s).promptLine).toBe('FINAL · [START/C] Play again · [B] Change Teams');
    s.isBowl = true;
    expect(composeReadyLine(s).promptLine).toBe('FINAL · [A/C/START] Return to bracket');
    document.body.classList.remove('gsn-touch-ready');
  });

  it('shows clean arcade labels and no WASD hint for touch players', () => {
    document.body.classList.add('gsn-touch-ready');
    expect(isTouchMode()).toBe(true);
    const s = hudState(10);
    s.mode = 'LIVE';
    const line = composeReadyLine(s).promptLine;
    expect(line).toContain('D-Pad run · [A] Dive · [C] Turbo');
    expect(line).not.toContain('WASD');
    expect(line).not.toContain('[A=J]');
    document.body.classList.remove('gsn-touch-ready');

    s.mode = 'PRE_SNAP';
    document.body.classList.add('gsn-touch-ready');
    const preSnap = composeReadyLine(s).promptLine;
    expect(preSnap).toContain('Pre-Snap: [C] Hike · [A] Audible · [B] Ref');
    expect(preSnap).not.toContain('[C=L]');
    document.body.classList.remove('gsn-touch-ready');

    // Even hot-seat 2P prompts must not leak the P1 WASD keyboard legend.
    const two = hudState(10);
    two.controllers = CONTROLLERS_2P;
    two.mode = 'LIVE';
    document.body.classList.add('gsn-touch-ready');
    const hotSeat = composeReadyLine(two).promptLine;
    expect(hotSeat).not.toContain('WASD');
    expect(hotSeat).not.toContain('arrows + Z/X/C');
    document.body.classList.remove('gsn-touch-ready');
  });
});
