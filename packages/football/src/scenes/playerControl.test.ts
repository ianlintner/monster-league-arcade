import { describe, expect, it } from 'vitest';
import { emptySnapshot } from '@monster-league/shared-core';
import {
  CONTROLLERS_1P,
  CONTROLLERS_2P,
  activeTeamFor,
  controllersFor,
  cpuOnOffense,
  inputForTeam,
  inputSlot,
  isCpuOnOffense,
  opponentOf,
  playerHint,
} from './playerControl';

describe('per-match controller map (L4)', () => {
  it('keeps the 1P map identical to the old hardcoded teams', () => {
    expect(controllersFor(1)).toEqual({ home: 'P1', away: 'CPU' });
    expect(controllersFor(2)).toEqual({ home: 'P1', away: 'P2' });
    expect(isCpuOnOffense(CONTROLLERS_1P, 'away')).toBe(true);
    expect(isCpuOnOffense(CONTROLLERS_2P, 'away')).toBe(false);
  });

  it('defines CPU offense by the ball carrier’s controller', () => {
    expect(cpuOnOffense({ possession: 'home' }, CONTROLLERS_1P)).toBe(false);
    expect(cpuOnOffense({ possession: 'away' }, CONTROLLERS_1P)).toBe(true);
    expect(cpuOnOffense({ possession: 'home' }, CONTROLLERS_2P)).toBe(false);
    expect(cpuOnOffense({ possession: 'away' }, CONTROLLERS_2P)).toBe(false);
    expect(cpuOnOffense({ possession: 'away' })).toBe(true); // default 1P map
    expect(opponentOf('home')).toBe('away');
    expect(opponentOf('away')).toBe('home');
  });

  it('polls P2 from input slot 1 and P1/CPU from slot 0', () => {
    expect(inputSlot(CONTROLLERS_1P, 'home')).toBe(0);
    expect(inputSlot(CONTROLLERS_1P, 'away')).toBe(0);
    expect(inputSlot(CONTROLLERS_2P, 'home')).toBe(0);
    expect(inputSlot(CONTROLLERS_2P, 'away')).toBe(1);
  });

  it('selects the team whose player is choosing and resolves its snapshot', () => {
    expect(activeTeamFor(CONTROLLERS_1P, 'away')).toBe('home');
    expect(activeTeamFor(CONTROLLERS_1P, 'home')).toBe('home');
    expect(activeTeamFor(CONTROLLERS_2P, 'home')).toBe('home');
    expect(activeTeamFor(CONTROLLERS_2P, 'away')).toBe('away');
    const home = { ...emptySnapshot(), x: 1 };
    const away = { ...emptySnapshot(), x: -1 };
    expect(inputForTeam(CONTROLLERS_2P, 'away', { home, away }, emptySnapshot()).x).toBe(-1);
    expect(inputForTeam(CONTROLLERS_2P, 'home', { home, away }, emptySnapshot()).x).toBe(1);
    expect(inputForTeam(CONTROLLERS_2P, 'away', {}, emptySnapshot()).x).toBe(0);
  });

  it('names the active player and its keys', () => {
    expect(playerHint(CONTROLLERS_1P, 'home')).toBe('P1 — WASD + J/K/L');
    expect(playerHint(CONTROLLERS_2P, 'away')).toBe('P2 — arrows + Z/X/C');
    expect(playerHint(CONTROLLERS_1P, 'away')).toBe('CPU');
  });
});
