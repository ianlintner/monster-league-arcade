import { beforeEach, describe, expect, it } from 'vitest';
import { GameSession } from '../sim/GameSession';
import type { MatchRuntime } from './matchController';
import { resolvePatChoice, showBanner } from './matchOutcome';
import type { BannerKind } from '../ui/hud';

/**
 * Exercise the real render path, not `detailForKind` in isolation:
 *
 *   committed GameSession banner -> bannerKindForText -> buildBroadcastBanner
 *
 * This catches a detail that repeats its headline, drops the play event, or
 * misclassifies a prefixed headline (ref kill / flags).
 */
function runtime(session: GameSession): MatchRuntime {
  return {
    session,
    bannerText: '',
    bannerKind: 'NEUTRAL',
    bannerTimer: 0,
    mode: 'PICK',
  } as unknown as MatchRuntime;
}

function snap(
  opts: {
    offense?: 'home' | 'away';
    play?: 'QUICK_SLANTS' | 'FIELD_GOAL' | 'PUNT' | 'INSIDE_GORE_RUN';
    force?: NonNullable<Parameters<GameSession['snap']>[0]>['force'];
    hazards?: NonNullable<Parameters<GameSession['snap']>[0]>['hazards'];
    refKilled?: boolean;
  } = {},
): {
  session: GameSession;
  banner: string;
  rendered: { kind: BannerKind; head: string; body: string };
} {
  const session = new GameSession({ seed: 7 });
  session.coinToss(opts.offense ?? 'home');
  session.kickoff({ touchback: true });
  session.selectPlays(opts.play ?? 'INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
  if (opts.refKilled) session.ref.huntedBy = opts.offense ?? 'home';
  const result = session.snap({
    force: opts.force ?? { yards: 4, fumble: false, tackleDamage: 1 },
    hazards: opts.hazards,
  });
  const s = runtime(session);
  showBanner(s, result.banner);
  const banner = document.querySelector('[data-testid="banner"]')!;
  return {
    session,
    banner: result.banner,
    rendered: {
      kind: banner.getAttribute('data-kind') as BannerKind,
      head: banner.querySelector('.gsn-banner__head')?.textContent ?? '',
      body: banner.querySelector('.gsn-banner__body')?.textContent ?? '',
    },
  };
}

describe('showBanner renders an informative broadcast banner', () => {
  beforeEach(() => {
    document.body.replaceChildren();
    const host = document.createElement('div');
    host.id = 'banner';
    document.body.append(host);
  });

  it('adds scorer and score to a touchdown instead of repeating it', () => {
    const { banner, rendered } = snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(banner).toBe('TOUCHDOWN!');
    expect(rendered.kind).toBe('TOUCHDOWN');
    expect(rendered.head).toBe('TOUCHDOWN!');
    expect(rendered.body).toContain('BONEYARD REAPERS SCORES');
    expect(rendered.body).toMatch(/\d+-\d+/);
    expect(rendered.body).not.toMatch(/^TOUCHDOWN/i);
  });

  it('keeps the pick and the assessor on a ref-killed interception', () => {
    const { banner, rendered } = snap({
      offense: 'away',
      play: 'QUICK_SLANTS',
      refKilled: true,
      force: { complete: false, sacked: false, intercepted: true, yards: 6, refKilled: true },
    });
    expect(banner).toMatch(/^REF LIQUIDATED! INTERCEPTED!/);
    expect(rendered.kind).toBe('REF_LIQUIDATED');
    expect(rendered.head).toBe('REF LIQUIDATED!');
    expect(rendered.body).toContain('REF DOWN');
    expect(rendered.body).toContain('PICK BY');
    expect(rendered.body).toContain('BONEYARD REAPERS');
    expect(rendered.body).not.toContain('REF LIQUIDATED!');
  });

  it('keeps the downs stop on a ref-killed turnover on downs', () => {
    const session = new GameSession({ seed: 7 });
    session.coinToss('away');
    session.kickoff({ touchback: true });
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    session.down = 4;
    session.yardsToGo = 30;
    session.ref.huntedBy = 'away';
    const result = session.snap({
      force: { yards: 1, fumble: false, tackleDamage: 1, refKilled: true },
    });
    expect(result.turnoverOnDowns).toBe(true);
    const s = runtime(session);
    showBanner(s, result.banner);
    const banner = document.querySelector('[data-testid="banner"]')!;
    const body = banner.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(result.banner).toMatch(/^REF LIQUIDATED! TURNOVER ON DOWNS/);
    expect(body).toContain('REF DOWN');
    expect(body).toContain('DOWNS');
    expect(body).toContain('BONEYARD REAPERS');
    expect(body).not.toContain('REF LIQUIDATED!');
  });

  it('does not echo the headline when a ref kill has only flags', () => {
    const { rendered } = snap({
      refKilled: true,
      force: { yards: -1, fumble: false, tackleDamage: 1, refKilled: true },
    });
    expect(rendered.kind).toBe('REF_LIQUIDATED');
    expect(rendered.body).not.toContain('REF LIQUIDATED!');
    expect(rendered.body).toContain('REF DOWN');
  });

  it.each([
    ['FIELD_GOAL', 'FIELD GOAL ABORTED!', 'NO KICK'],
    ['PUNT', 'PUNT ABORTED!', 'PUNT ABORTED'],
  ] as const)(
    'renders an aborted %s without calling it a kick result',
    (play, headline, phrase) => {
      const { banner, rendered } = snap({
        play,
        hazards: [{ team: 'home', side: 'OFFENSE', slot: 'QB', amount: 999, source: 'HAZARD' }],
      });
      expect(banner).toBe(headline);
      expect(rendered.kind).toBe('NEUTRAL');
      expect(rendered.head).toBe('PLAY RESULT');
      expect(rendered.body).toContain(phrase);
      expect(rendered.body).not.toContain('NO GOOD');
    },
  );

  it('keeps FIELD GOAL and the kicker in a made field goal', () => {
    const { rendered } = snap({ play: 'FIELD_GOAL', force: { fieldGoalGood: true } });
    expect(rendered.body).toContain('FIELD GOAL BY');
    expect(rendered.body).toContain('BONEYARD REAPERS');
  });

  it('prints the ref-kill flag once on a ref-killed pick (end-to-end)', () => {
    const { banner, rendered } = snap({
      offense: 'away',
      play: 'QUICK_SLANTS',
      refKilled: true,
      force: { complete: false, sacked: false, intercepted: true, yards: 6, refKilled: true },
    });
    expect(banner).toMatch(/^REF LIQUIDATED! INTERCEPTED!/);
    const flag = '5 Yards — Ref Bashing';
    expect(banner).toContain(flag);
    expect(rendered.body.split(flag).length - 1, rendered.body).toBe(1);
    expect(rendered.body).toMatch(/^REF DOWN · PICK BY BONEYARD REAPERS · 5 Yards — Ref Bashing$/);
  });

  it('marks a flag on a scored touchdown as declined, not assessed', () => {
    // Bribe the ref from home, then score: the flag is declined on the score.
    const session = new GameSession({ seed: 7 });
    session.coinToss('home');
    session.kickoff({ touchback: true });
    session.ref.bribe('home');
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    const result = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(result.touchdown).toBe(true);
    expect(result.banner).toBe('TOUCHDOWN!');
    const s = runtime(session);
    showBanner(s, result.banner);
    const body = document.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(body).toBe(`BONEYARD REAPERS SCORES · 6-0 · ${result.penalties[0]!.text} (DECLINED)`);
    expect(body.split(result.penalties[0]!.text).length - 1).toBe(1);
  });

  it('renders a ref-killed routine run with the side and one flag', () => {
    const session = new GameSession({ seed: 7 });
    session.coinToss('home');
    session.kickoff({ touchback: true });
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    session.ref.startHunt('home');
    const result = session.snap({
      force: { yards: 4, fumble: false, tackleDamage: 1, refKilled: true },
    });
    const s = runtime(session);
    showBanner(s, result.banner);
    const banner = document.querySelector('[data-testid="banner"]')!;
    const body = banner.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(result.banner).toMatch(/^REF LIQUIDATED! \+4 YARDS/);
    expect(body).toBe(`REF DOWN · BONEYARD REAPERS · +4 YARDS · 5 Yards — Ref Bashing`);
  });

  it('does not print the last play on the period-break banner', () => {
    // A touchdown leaves lastResult set through the wind-down; the HALF TIME
    // line must show the score line, not "BONEYARD REAPERS SCORES · 6-0".
    const session = new GameSession({ seed: 7 });
    session.coinToss('home');
    session.kickoff({ touchback: true });
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    const td = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(td.touchdown).toBe(true);
    expect(session.lastResult).toBe(td);
    const s = runtime(session);
    const text =
      'HALF TIME · BONEYARD REAPERS 6 — 0 FESTER VALLEY STIFFS · FESTER VALLEY STIFFS get the ball';
    showBanner(s, text);
    const banner = document.querySelector('[data-testid="banner"]')!;
    expect(banner.getAttribute('data-kind')).toBe('HALFTIME');
    const body = banner.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(body).toBe(
      'BONEYARD REAPERS 6 — 0 FESTER VALLEY STIFFS · FESTER VALLEY STIFFS get the ball',
    );
    expect(body).not.toContain('SCORES');
  });

  it('renders the PAT result banner as its own words after a touchdown', () => {
    const session = new GameSession({ seed: 7 });
    session.coinToss('home');
    session.kickoff({ touchback: true });
    session.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    const td = session.snap({ force: { yards: 80, fumble: false, tackleDamage: 1 } });
    expect(td.touchdown).toBe(true);
    session.dismissBanner(); // the TD banner is dismissed before the PAT choice
    expect(session.phase).toBe('EXTRA_POINT');
    const s = runtime(session);
    s.patChoice = { team: 'home', remaining: 5 };
    resolvePatChoice(s, 'KICK');
    expect(s.bannerText).toMatch(/^EXTRA POINT GOOD! \+1|^PAT FAILED!$/);
    const banner = document.querySelector('[data-testid="banner"]')!;
    expect(banner.getAttribute('data-kind')).toBe('NEUTRAL');
    const body = banner.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(body).toBe(s.bannerText);
    expect(body).not.toContain('SCORES');
  });

  it('renders the literal INCOMPLETE banner verbatim after a ref-killed down', () => {
    const session = new GameSession({ seed: 7 });
    session.coinToss('away');
    session.kickoff({ touchback: true });
    session.selectPlays('QUICK_SLANTS', 'BONE_CRUSH_BASE');
    session.ref.huntedBy = 'away';
    const res = session.snap({
      force: { complete: false, sacked: false, intercepted: false, refKilled: true },
    });
    expect(res.refKilled).toBe(true);
    const s = runtime(session);
    showBanner(s, 'INCOMPLETE');
    const body = document.querySelector('.gsn-banner__body')?.textContent ?? '';
    expect(body).toBe('INCOMPLETE');
  });
});
