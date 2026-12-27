import { describe, expect, it } from 'vitest';
import { controlledSkater, humanSlots } from '../scene/humanPlayers';
import { DEFAULT_HOCKEY_SETUP, hockeyConfigFor } from '../ui/hockeySetup';
import { formatReport, runMatch, summarize } from './runner';
import { RINK, type InputFrame, type MatchState } from './types';

describe('headless report', () => {
  it('a first-time player scores in the periods, not only in a shootout', () => {
    // The match a newcomer gets from the setup screen, the skater the page gives them, and all
    // they know to do: go at the puck, then at the net, and press SHOOT when it is near. No
    // SWITCH, no turbo, no passes, no dodging.
    const [slot] = humanSlots(['home']);
    const beginner = (state: MatchState): InputFrame => {
      const me = controlledSkater(state, slot!);
      const mine = me.id === state.puck.carrier;
      const to = mine ? { x: RINK.length / 2, y: 0 } : state.puck;
      const far = Math.hypot(to.x - me.x, to.y - me.y) || 1;
      return {
        move: { [me.id]: { x: (to.x - me.x) / far, y: (to.y - me.y) / far } },
        shoot: mine && me.x > 60 ? [me.id] : [],
      };
    };
    const scored = Array.from({ length: 20 }, (_, i) => {
      const state = runMatch({
        config: hockeyConfigFor(DEFAULT_HOCKEY_SETUP, i + 1),
        inputs: beginner,
      });
      const horn = state.events.filter((e) => e.kind === 'period_end').at(-1)!.at;
      return state.events.filter((e) => e.kind === 'goal' && e.team === 'home' && e.at < horn)
        .length;
    });
    expect(scored.filter((goals) => goals > 0).length, scored.join(' ')).toBeGreaterThan(17);
  }, 30_000);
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
