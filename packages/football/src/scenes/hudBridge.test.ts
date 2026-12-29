import { describe, expect, it } from 'vitest';
import type { GameSession } from '../sim/index';
import { composeReadyLine, isTouchMode, syncHud, type HudState } from './hudBridge';
import { buildScorebug } from '../ui/hud';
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

describe('syncHud', () => {
  it('moves the possession pip and flags the terminal screen for prompt suppression', () => {
    const host = document.createElement('div');
    document.body.append(host);
    host.replaceChildren(
      buildScorebug({
        home: { faction: 'reapers', score: 0, casualties: 0 },
        away: { faction: 'deadskins', score: 0, casualties: 0 },
        quarter: 1,
        clockSeconds: 60,
        playClockSeconds: 20,
        possession: 'home',
        down: 1,
        yardsToGo: 10,
        los: 25,
        bribedRefTeam: null,
        demonRefActive: false,
        availableNasties: [],
        banner: '',
      }),
    );
    const base = {
      possession: 'away',
      phase: 'GAME_OVER',
      score: { home: 0, away: 0 },
      quarter: 4,
      clock: 0,
      playClock: 0,
      down: 1,
      yardsToGo: 10,
      los: 50,
      roster: {
        home: { casualties: 0, faction: 'reapers' },
        away: { casualties: 0, faction: 'deadskins' },
      },
      ref: { isBribed: false, bribedBy: null, huntedBy: null },
    } as unknown as GameSession;
    syncHud(document, base);
    expect(
      host.querySelector('[data-testid="possession-home"]')?.getAttribute('data-possession'),
    ).toBe('false');
    expect(
      host.querySelector('[data-testid="possession-away"]')?.getAttribute('data-possession'),
    ).toBe('true');
    expect(document.body.classList.contains('gsn-game-over')).toBe(true);
    syncHud(document, { ...base, phase: 'LIVE', possession: 'home' } as unknown as GameSession);
    expect(document.body.classList.contains('gsn-game-over')).toBe(false);
    // The match has ended but the extra-point result is still up: do not dim it yet.
    syncHud(document, base, false);
    expect(document.body.classList.contains('gsn-game-over')).toBe(false);
    host.remove();
  });
});

describe('composeReadyLine', () => {
  it('formats fractional yards to go as a whole number, never a raw float', () => {
    const line = composeReadyLine(hudState(9.086010663204098)).readyText;
    expect(line).toContain('DOWN 4 · 9 TO GO');
    expect(line).not.toContain('9.086');
  });

  it('shows INCHES for less than a yard, matching the scorebug label', () => {
    expect(composeReadyLine(hudState(0.4)).readyText).toContain('DOWN 4 · INCHES TO GO');
  });

  it('states the down-and-distance once, in the header line only', () => {
    const s = hudState(10);
    s.mode = 'PRE_SNAP';
    const line = composeReadyLine(s);
    expect(line.controlLine.split('DOWN 4 · 10 TO GO')).toHaveLength(2);
    expect(line.promptLine).toContain('[C=L] Hike');
    expect(line.promptLine).not.toContain('DOWN');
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

  it('suppresses the duplicate restart prompt when the result card owns the screen', () => {
    const s = hudState(10);
    s.session = { ...s.session, possession: 'away', phase: 'GAME_OVER' } as unknown as GameSession;
    s.controllers = CONTROLLERS_2P;
    s.mode = 'BANNER';
    const line = composeReadyLine(s);
    expect(line.promptLine).toBe('');
    expect(line.controlLine).not.toContain('play again');
  });

  it('keeps showing the last result until the final card is up', () => {
    const s = hudState(10);
    s.session = { ...s.session, phase: 'GAME_OVER' } as unknown as GameSession;
    s.mode = 'BANNER';
    s.bannerText = 'EXTRA POINT GOOD! +1';
    s.gameOver = false;
    expect(composeReadyLine(s).promptLine).toBe('EXTRA POINT GOOD! +1');
    s.gameOver = true;
    expect(composeReadyLine(s).promptLine).toBe('');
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

  it('drops the duplicate bottom prompt on the final card for touch players', () => {
    document.body.classList.add('gsn-touch-ready');
    const s = hudState(10);
    s.session = { ...s.session, phase: 'GAME_OVER' } as unknown as GameSession;
    s.mode = 'BANNER';
    expect(composeReadyLine(s).promptLine).toBe('');
    s.isBowl = true;
    expect(composeReadyLine(s).promptLine).toBe('');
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

  it('names the special-teams calls on 4th down for touch players', () => {
    document.body.classList.add('gsn-touch-ready');
    const s = hudState(7); // down 4: A punts, B kicks, C goes for it
    const fourth = composeReadyLine(s).promptLine;
    expect(fourth).toContain('[A] Punt');
    expect(fourth).toContain('[B] Field goal');
    expect(fourth).toContain('[C] Go for it');
    s.session = { ...s.session, down: 1 } as unknown as GameSession;
    expect(composeReadyLine(s).promptLine).toContain('[A] Run · [B] Run · [C] Pass');
    document.body.classList.remove('gsn-touch-ready');
  });

  it('never asks the defending player to work the meter on a CPU kick', () => {
    for (const touch of [true, false]) {
      document.body.classList.toggle('gsn-touch-ready', touch);
      const s = hudState(7);
      s.session = { ...s.session, possession: 'away' } as unknown as GameSession;
      s.mode = 'LIVE';
      s.isKickPlay = true;
      s.cpuPlayId = 'PUNT';
      const line = composeReadyLine(s).promptLine;
      expect(line).toContain('CPU is kicking');
      expect(line).not.toContain('Hold');
      s.session = { ...s.session, possession: 'home' } as unknown as GameSession;
      s.cpuPlayId = null;
      expect(composeReadyLine(s).promptLine).toContain('Hold [C');
    }
    document.body.classList.remove('gsn-touch-ready');
  });

  it('gives 2P touch players the real fourth-down calls and the kick meter', () => {
    document.body.classList.add('gsn-touch-ready');
    const two = hudState(7); // down 4: A punts, B kicks, C goes for it
    two.controllers = CONTROLLERS_2P;
    expect(composeReadyLine(two).promptLine).toContain('[A] Punt');
    expect(composeReadyLine(two).promptLine).toContain('[B] Field goal');
    expect(composeReadyLine(two).promptLine).toContain('[C] Go for it');

    // A human kick (either side) is worked on the pad's C button, not "run/turbo".
    for (const possession of ['home', 'away'] as const) {
      two.session = { ...two.session, possession } as unknown as GameSession;
      two.mode = 'LIVE';
      two.isKickPlay = true;
      two.kickLocked = null;
      const live = composeReadyLine(two).promptLine;
      expect(live, `${possession} kick`).toContain('Hold [C] to sweep the kick meter');
      expect(live).not.toContain('CPU is kicking');
      expect(live).not.toContain('D-Pad run');
    }
    document.body.classList.remove('gsn-touch-ready');
  });
});
