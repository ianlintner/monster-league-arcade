import { describe, expect, it } from 'vitest';
import { GameSession } from '../sim/GameSession';
import { getOffensePlay } from '../sim/Playbook';
import {
  cpuCallOffense,
  cpuOnOffense,
  cpuSituation,
  cpuDrivePass,
  CPU_PASS_THROW_S,
  CPU_PASS_WINDOW_OPEN_S,
} from './cpuOpponent';
import type { LivePlay } from '../field/LivePlay';

/** A live session where the CPU (away) has the ball at a chosen field position. */
function awaySession(los: number, down = 1, yardsToGo = 10): GameSession {
  const g = new GameSession({ seed: 7 });
  g.possession = 'away';
  g.los = los;
  g.down = down;
  g.yardsToGo = yardsToGo;
  return g;
}

describe('CPU play-call adapter (cpuOpponent)', () => {
  it('reports CPU on offense only when away has possession', () => {
    const g = awaySession(30);
    expect(cpuOnOffense(g)).toBe(true);
    g.possession = 'home';
    expect(cpuOnOffense(g)).toBe(false);
  });

  it('builds a coach situation from the away team perspective', () => {
    const g = awaySession(30);
    const sit = cpuSituation(g);
    expect(sit.team).toBe('away');
    expect(sit.aiIsOffense).toBe(true);
    expect(sit.down).toBe(1);
    expect(sit.los).toBe(30);
  });

  it('passes on 1st & 10 in open field (long yardage)', () => {
    const g = awaySession(30, 1, 10);
    const d = cpuCallOffense(g);
    expect(d.offensePlayId).toBe('POST_CORNER');
    expect(getOffensePlay(d.offensePlayId).kind).toBe('PASS');
  });

  it('calls a run on mid yardage where the mix lands on the ground game', () => {
    const g = awaySession(30, 1, 6);
    const d = cpuCallOffense(g);
    expect(d.offensePlayId).toBe('DRAW_OF_DOOM');
    expect(getOffensePlay(d.offensePlayId).kind).toBe('RUN');
  });

  it('calls a pass on 3rd & long', () => {
    const g = awaySession(30, 3, 12);
    const d = cpuCallOffense(g);
    expect(getOffensePlay(d.offensePlayId).kind).toBe('PASS');
  });

  it('punts on 4th down outside field-goal range', () => {
    const g = awaySession(20, 4, 5);
    expect(cpuCallOffense(g).offensePlayId).toBe('PUNT');
  });

  it('kicks a field goal on 4th down in range', () => {
    const g = awaySession(85, 4, 5);
    expect(cpuCallOffense(g).offensePlayId).toBe('FIELD_GOAL');
  });

  it('forwards difficulty to coach aggression (easy suppresses nasties, nasty arms)', () => {
    const g = awaySession(45, 1, 10);
    expect(cpuCallOffense(g, 'easy').nasty).toBeNull();
    expect(cpuCallOffense(g, 'nasty').nasty).not.toBeNull();
  });
});

/** Minimal live-play slice for cpuDrivePass: a QB, three receivers, no rush. */
function driverLive(): LivePlay {
  return {
    carrier: { id: 'away-QB', x: -5, y: 0 },
    actors: [
      { id: 'away-QB', side: 'OFFENSE', x: -5, y: 0 },
      { id: 'away-WR/TE', side: 'OFFENSE', x: 14, y: 12 },
      { id: 'away-RB2/WR', side: 'OFFENSE', x: -10, y: 4 },
      { id: 'away-RB1', side: 'OFFENSE', x: 3, y: -3 },
    ],
  } as unknown as LivePlay;
}

describe('CPU pass driver beat', () => {
  it('opens windows then throws on the tuned beat', () => {
    const s = { windowsOpen: false, passHoldMs: 0, cpuPassClock: 0 };
    const live = driverLive();
    const target = (a: 'A' | 'B' | 'C') => {
      const id = { A: 'away-WR/TE', B: 'away-RB2/WR', C: 'away-RB1' }[a];
      const actor = live.actors.find((x) => x.id === id);
      return actor ? { id: actor.id, x: actor.x, y: actor.y } : undefined;
    };
    let throws = 0;
    const commit = () => {
      throws++;
      s.windowsOpen = false;
    };
    const step = (seconds: number, qbX = -5) => {
      for (let t = 0; t < seconds && throws === 0; t += 1 / 60) {
        cpuDrivePass(s, 1 / 60, qbX, target, commit, live, 'normal');
      }
    };
    step(CPU_PASS_WINDOW_OPEN_S - 0.05);
    expect(s.windowsOpen).toBe(false);
    step(0.1);
    expect(s.windowsOpen).toBe(true);
    step(CPU_PASS_THROW_S - CPU_PASS_WINDOW_OPEN_S + 0.05);
    expect(throws).toBe(1);
    // Hold time must accumulate while the windows are open, matching
    // humanPassInput, or commitPass would launch a zero-hold LOB every time.
    expect(s.passHoldMs).toBeGreaterThan(0);
  });

  it('latches off a scramble instead of reopening windows forever', () => {
    const s = { windowsOpen: false, passHoldMs: 0, cpuPassClock: 0, cpuPassAbandoned: false };
    const live = driverLive();
    const target = (a: 'A' | 'B' | 'C') => {
      const id = { A: 'away-WR/TE', B: 'away-RB2/WR', C: 'away-RB1' }[a];
      const actor = live.actors.find((x) => x.id === id);
      return actor ? { id: actor.id, x: actor.x, y: actor.y } : undefined;
    };
    let throws = 0;
    cpuDrivePass(s, 1 / 60, 2, target, () => throws++, live, 'normal');
    expect(s.windowsOpen).toBe(false);
    expect(s.cpuPassAbandoned).toBe(true);
    // Drifting back behind the LOS must not reopen the pass windows.
    for (let t = 0; t < 2; t += 1 / 60) {
      cpuDrivePass(s, 1 / 60, -5, target, () => throws++, live, 'normal');
    }
    expect(s.windowsOpen).toBe(false);
    expect(throws).toBe(0);
  });
});
