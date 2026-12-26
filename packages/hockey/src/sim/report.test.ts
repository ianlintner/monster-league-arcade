import { describe, expect, it } from 'vitest';
import { createMatch, step } from './sim';
import { formatReport, runMatch, summarize } from './runner';
import type { InputFrame } from './types';

describe('headless report', () => {
  it('a first-time human can score on Easy with simple inputs', () => {
    const state = createMatch({ seed: 42, humans: ['home'], awayCpu: 'easy' });
    while (state.phase !== 'MATCH_END' && state.ticks < 60 * 60 * 12) {
      const me = state.players.find((p) => p.id === state.puck.carrier && p.team === 'home');
      // A stranger's whole repertoire: chase the puck with everyone, and when the
      // carrier has it skate at the net and press shoot once inside the shooting range.
      let input: InputFrame;
      if (me) {
        input = {
          move: { [me.id]: { x: 1, y: 0 } },
          ...(me.x > 55 ? { shoot: [me.id] } : {}),
        };
      } else {
        const move: Record<string, { x: number; y: number }> = {};
        for (const p of state.players) {
          if (p.team !== 'home' || p.role === 3 || p.penaltyBox > 0) continue;
          const dx = state.puck.x - p.x;
          const dy = state.puck.y - p.y;
          const d = Math.hypot(dx, dy) || 1;
          move[p.id] = { x: dx / d, y: dy / d };
        }
        input = { move };
      }
      step(state, input);
    }
    expect(state.phase).toBe('MATCH_END');
    expect(state.stats.goals.home).toBeGreaterThan(0);
  });
  it('prints score, shots, saves, possession and period lengths', () => {
    const report = summarize(runMatch({ config: { seed: 7 } }));
    const text = formatReport(report);
    expect(text).toContain(
      `score        home ${String(report.score.home).padStart(4)}   away ${String(report.score.away).padStart(4)}`,
    );
    expect(text).toContain(
      `shots        home ${String(report.shots.home).padStart(4)}   away ${String(report.shots.away).padStart(4)}`,
    );
    expect(text).toContain(
      `saves        home ${String(report.saves.home).padStart(4)}   away ${String(report.saves.away).padStart(4)}`,
    );
    expect(text).toContain('possession   home');
    expect(text).toContain('periods     60s + 60s + 60s');
    expect(text).toMatch(/play ticks {2}3600 \+ 3600 \+ 3600/);
  });
});
