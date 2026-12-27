import { describe, expect, it } from 'vitest';
import { FACTIONS } from '@monster-league/shared-core';
import {
  buildBroadcastBanner,
  buildResultCard,
  buildScorebug,
  factionName,
  type BannerKind,
  type HudState,
} from './hud';
import { buildControlsCard } from './onboarding';
import { mountSetupScreen } from './setupScreen';
import { mountBracketScreen } from './bracketScreen';
import { startBowlRun, serializeBowlRun, loadBowlRun } from '../modes/bowlRun';
import { displayTeamName } from '../scenes/matchOutcome';

/** The retired franchise name must never reach a player, in any letter case. */
const RETIRED = /deadskin/i;

/** Every visible string under `node`: text nodes plus the attributes that name things. */
function visibleStrings(node: Node): string[] {
  const strings: string[] = [];
  const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
  while (walker.nextNode()) strings.push(walker.currentNode.textContent ?? '');
  if (node instanceof Element) {
    for (const element of [node, ...node.querySelectorAll('*')]) {
      for (const attr of ['aria-label', 'title', 'alt', 'placeholder']) {
        const value = element.getAttribute(attr);
        if (value) strings.push(value);
      }
    }
  }
  return strings;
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
  it('uses Fester Valley Stiffs in the faction registry and the star names', () => {
    const registry = FACTIONS.map((f) => `${f.name} ${f.stars.map((s) => s.name).join(' ')}`).join(
      ' ',
    );
    expect(RETIRED.test(registry)).toBe(false);
    expect(FACTIONS.find((f) => f.id === 'deadskins')?.name).toBe('Fester Valley Stiffs');
    expect(FACTIONS.find((f) => f.id === 'deadskins')?.stars.map((s) => s.name)).toContain(
      'Lurch McSlab',
    );
    expect(FACTIONS.find((f) => f.id === 'reapers')?.stars.map((s) => s.name)).toContain(
      'Femur Fracturo',
    );
    expect(factionName('deadskins')).toBe('FESTER VALLEY STIFFS');
  });

  it('names every team Fester Valley Stiffs on the setup screen, scorebar, banners and bracket', () => {
    const host = document.createElement('div');
    document.body.append(host);
    // The setup screen owns `host` until the bracket replaces it, so check its
    // tiles first, then mount the bracket.
    const setup = mountSetupScreen({ host, onKickoff: () => {} });
    expect(
      host.querySelector('[data-testid="option-home-deadskins"] .gsn-setup__tile-name')
        ?.textContent,
    ).toBe('Fester Valley Stiffs');
    expect(RETIRED.test(visibleStrings(setup.element).join(' '))).toBe(false);
    const run = startBowlRun('deadskins', { seed: 1993 });
    const bracket = mountBracketScreen({
      host,
      run,
      onPrimary: () => {},
      onSecondary: () => {},
    });
    // The same production translation the match uses: sim enum -> registry name.
    const homeName = displayTeamName('REAPERS');
    const awayName = displayTeamName('DEADSKINS');
    const banners = (
      [
        'TOUCHDOWN',
        'TURNOVER',
        'FUMBLE',
        'NASTY',
        'PENALTY',
        'CASUALTY',
        'REF_LIQUIDATED',
        'FORFEIT',
        'HALFTIME',
        'QUARTER_END',
        'NEUTRAL',
      ] as const satisfies readonly BannerKind[]
    ).map((kind) => buildBroadcastBanner(kind, `${homeName} 21 — 14 ${awayName}`));
    const result = buildResultCard({
      winner: 'away',
      homeScore: 21,
      awayScore: 14,
      homeName,
      awayName,
      reason: 'SCORE',
      forfeitLoser: null,
    });
    const screens: Element[] = [
      buildScorebug(state),
      result,
      buildControlsCard(document, { opponent: 'deadskins' }),
      bracket.element,
      ...banners,
    ];
    for (const screen of screens) {
      expect(screen).not.toBeNull();
      expect(RETIRED.test(visibleStrings(screen).join(' '))).toBe(false);
    }

    // The renamed team is actually on screen in the scorebar, result and bracket.
    const scoreNames = [...buildScorebug(state).querySelectorAll('.gsn-scorebug__name')].map(
      (n) => n.textContent,
    );
    expect(scoreNames).toEqual(['BONEYARD REAPERS', 'FESTER VALLEY STIFFS']);
    expect(result.textContent).toContain('BONEYARD REAPERS 21 — 14 FESTER VALLEY STIFFS');
    expect(bracket.element.textContent).toContain('Fester Valley Stiffs');
    bracket.close();
    setup.close();
    host.remove();
  });

  it('builds the setup tiles with the full registry name for every team', () => {
    const host = document.createElement('div');
    document.body.append(host);
    const setup = mountSetupScreen({ host, onKickoff: () => {} });
    const shown = visibleStrings(setup.element).join(' ');
    for (const faction of FACTIONS) expect(shown).toContain(faction.name);
    expect(RETIRED.test(shown)).toBe(false);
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

  it('refuses a tally whose key disagrees with its entry or whose counters overflow', () => {
    const base = () =>
      JSON.parse(serializeBowlRun(startBowlRun('reapers', { seed: 1993 }))) as Record<
        string,
        unknown
      >;
    const mismatched = base();
    mismatched.mvpTally = {
      'deadskins:Lurch Lombardi': { name: 'Lurch McSlab', faction: 'deadskins', td: 1, cas: 0 },
    };
    expect(loadBowlRun(JSON.stringify(mismatched))).toBeNull();

    const overflow = base();
    overflow.mvpTally = {
      'reapers:Femur Fracturo': {
        name: 'Femur Fracturo',
        faction: 'reapers',
        td: Number.MAX_SAFE_INTEGER,
        cas: 0,
      },
      'reapers:Femur Fitzgerald': {
        name: 'Femur Fitzgerald',
        faction: 'reapers',
        td: 1,
        cas: 0,
      },
    };
    expect(loadBowlRun(JSON.stringify(overflow))).toBeNull();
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
