import { describe, expect, it } from 'vitest';
import { FACTIONS } from '@monster-league/shared-core';
import { buildScorebug, buildResultCard, factionName, type HudState } from './hud';
import { buildControlsCard } from './onboarding';
import { mountSetupScreen } from './setupScreen';
import { mountBracketScreen } from './bracketScreen';
import { startBowlRun, serializeBowlRun, loadBowlRun } from '../modes/bowlRun';
import { displayTeamName } from '../scenes/matchOutcome';
import { resultCard } from '../../../hockey/src/ui/hockeyPanels';

/** The retired franchise name must never reach a player, in any letter case. */
const RETIRED = /deadskin/i;

function visibleText(node: Node): string {
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  const parts: string[] = [];
  while (walker.nextNode()) parts.push(walker.currentNode.textContent ?? '');
  return parts.join(' ');
}

const state: HudState = {
  home: { faction: 'reapers', score: 21, casualties: 0 },
  away: { faction: 'deadskins', score: 14, casualties: 0 },
  quarter: 4,
  clockSeconds: 12,
  playClockSeconds: 20,
  possession: 'home',
  down: 1,
  yardsToGo: 10,
  los: 25,
  bribedRefTeam: null,
  demonRefActive: false,
  availableNasties: [],
  banner: '',
};

describe('retired team names never appear in player-facing text', () => {
  it('uses Fester Valley Stiffs in the faction registry and everywhere it is shown', () => {
    expect(
      RETIRED.test(
        FACTIONS.map((f) => `${f.name} ${f.stars.map((s) => s.name).join(' ')}`).join(' '),
      ),
    ).toBe(false);
    expect(factionName('deadskins')).toBe('FESTER VALLEY STIFFS');

    const host = document.createElement('div');
    document.body.append(host);
    const setup = mountSetupScreen({ host, onKickoff: () => {} });
    const run = startBowlRun('deadskins', { seed: 1993 });
    const bracket = mountBracketScreen({
      host,
      run,
      onPrimary: () => {},
      onSecondary: () => {},
    });
    const screens = [
      buildScorebug(state),
      buildResultCard({
        winner: 'away',
        homeScore: 21,
        awayScore: 14,
        homeName: factionName('reapers'),
        awayName: factionName('deadskins'),
        reason: 'SCORE',
        forfeitLoser: null,
      }),
      buildControlsCard(document, { opponent: 'deadskins' }),
      resultCard({
        home: 2,
        away: 1,
        winner: 'away' as const,
        reason: 'SCORE',
        shootout: null,
        homeName: factionName('reapers'),
        awayName: factionName('deadskins'),
        players: 1 as const,
      }),
      setup.element,
      host.querySelector('[data-testid="bracket-screen"]') as HTMLElement,
    ];
    for (const screen of screens) {
      expect(screen).not.toBeNull();
      expect(RETIRED.test(visibleText(screen))).toBe(false);
    }
    bracket.close();
    setup.close();
    host.remove();
  });

  it('loads a saved run from before the rename without showing the old name', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    const legacy = JSON.parse(serializeBowlRun(run)) as Record<string, unknown>;
    const bowl = legacy.bowl as {
      teams: { name: string }[];
      semifinals: { name: string }[][];
    };
    for (const team of [...bowl.teams, ...bowl.semifinals.flat()]) {
      if (team.name === 'Fester Valley Stiffs') team.name = 'Rotting Deadskins';
    }
    const loaded = loadBowlRun(JSON.stringify(legacy));
    expect(loaded).not.toBeNull();
    expect(loaded!.seed).toBe(1993);
    expect(loaded!.bowl.teams.map((t) => t.name)).toEqual(run.bowl.teams.map((t) => t.name));
    expect(
      RETIRED.test(
        JSON.stringify([
          ...loaded!.bowl.teams.map((t) => t.name),
          ...Object.values(loaded!.mvpTally).map((e) => e.name),
        ]),
      ),
    ).toBe(false);
  });

  it('merges legacy MVP tally keys into the renamed star entries', () => {
    const run = startBowlRun('reapers', { seed: 1993 });
    const legacy = JSON.parse(serializeBowlRun(run)) as Record<string, unknown>;
    legacy.mvpTally = {
      'reapers:Femur Fitzgerald': {
        name: 'Femur Fitzgerald',
        faction: 'reapers',
        td: 2,
        cas: 1,
      },
      'reapers:Femur Fracturo': {
        name: 'Femur Fracturo',
        faction: 'reapers',
        td: 1,
        cas: 3,
      },
      'deadskins:Lurch Lombardi': {
        name: 'Lurch Lombardi',
        faction: 'deadskins',
        td: 4,
        cas: 0,
      },
    };
    const loaded = loadBowlRun(JSON.stringify(legacy));
    expect(loaded).not.toBeNull();
    expect(loaded!.mvpTally).toEqual({
      'reapers:Femur Fracturo': {
        name: 'Femur Fracturo',
        faction: 'reapers',
        td: 3,
        cas: 4,
      },
      'deadskins:Lurch McSlab': {
        name: 'Lurch McSlab',
        faction: 'deadskins',
        td: 4,
        cas: 0,
      },
    });
    expect(
      RETIRED.test(
        Object.values(loaded!.mvpTally)
          .map((e) => e.name)
          .join(' '),
      ),
    ).toBe(false);
  });

  it('uses the full franchise name for sim labels and the short form for the goal line', () => {
    expect(displayTeamName('DEADSKINS')).toBe('FESTER VALLEY STIFFS');
    for (const faction of ['REAPERS', 'DEADSKINS', 'NIGHTSTALKERS', 'GHOULS'] as const) {
      expect(RETIRED.test(displayTeamName(faction))).toBe(false);
    }
    const card = buildControlsCard(document, { opponent: 'deadskins' });
    expect(card.textContent).toContain('score more than the Stiffs');
  });
});
