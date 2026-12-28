import { describe, expect, it } from 'vitest';
import { DYNAMITE_GRENADES, NastyCharges } from './DirtyTricks';
import { GameSession } from './GameSession';
import {
  AudibleController,
  DEFENSE_PLAYS,
  getDefensePlay,
  getOffensePlay,
  NASTY_SIDE,
  OFFENSE_PLAYS,
} from './Playbook';
import { Referee } from './Referee';
import { Rng } from './Rng';
import { ROSTER_SIZE } from './Roster';
import type { TeamId } from './Roster';

function start(seed = 7, extra: Record<string, unknown> = {}): GameSession {
  const g = new GameSession({ seed, ...extra });
  g.coinToss('home');
  g.kickoff({ touchback: true });
  return g;
}
function setup(g: GameSession, off = 'INSIDE_GORE_RUN', def = 'BONE_CRUSH_BASE'): void {
  if (g.phase === 'PLAY_OVER_BANNER') g.dismissBanner();
  g.selectPlays(off, def);
}
function run(g: GameSession, yards: number, off = 'INSIDE_GORE_RUN') {
  setup(g, off);
  return g.snap({ force: { yards, fumble: false, tackleDamage: 1 } });
}

describe('sack damage accounting', () => {
  it('charges the QB once for a live sack (no extra rush hit)', () => {
    const g = start(11);
    // Home has the ball and calls a pass; simulate a live sack with a measured hit.
    setup(g, 'POST_CORNER');
    const qb = g.roster.home.players[0];
    const hpBefore = qb?.currentHp ?? 0;
    const r = g.snap({ force: { yards: -5, sacked: true, tackleDamage: 10 } });
    expect(r.kind).toBe('SACK');
    const dealt = hpBefore - (g.roster.home.players[0]?.currentHp ?? 0);
    // One measured hit (armor may shave 1 HP), not the old 10 + (6..12)*1.5 double charge.
    expect(dealt).toBeGreaterThan(0);
    expect(dealt).toBeLessThanOrEqual(10);
  });
});

describe('determinism & roster', () => {
  it('same seed gives same rosters and results', () => {
    const a = start(42);
    const b = start(42);
    setup(a);
    setup(b);
    expect(a.snap()).toEqual(b.snap());
    expect(a.roster.home.players.map((p) => p.maxHp)).toEqual(
      b.roster.home.players.map((p) => p.maxHp),
    );
  });
  it('11-man rosters: 7 active + 4 bench', () => {
    const g = start();
    expect(g.roster.home.players).toHaveLength(ROSTER_SIZE);
    expect(g.roster.home.active).toHaveLength(7);
    expect(g.roster.home.bench).toHaveLength(4);
  });
  it('Rng ranges', () => {
    const r = new Rng(1);
    for (let i = 0; i < 200; i++) expect(r.int(3, 5)).toBeGreaterThanOrEqual(3);
  });
});

describe('playbook', () => {
  it('has required breadth', () => {
    const o = Object.values(OFFENSE_PLAYS);
    const d = Object.values(DEFENSE_PLAYS);
    expect(o.length).toBeGreaterThanOrEqual(15);
    expect(d.length).toBeGreaterThanOrEqual(12);
    expect(new Set(o.map((p) => p.formation)).size).toBe(5);
    expect(new Set(d.map((p) => p.formation)).size).toBe(5);
    for (const p of o) for (const a of p.audibles) expect(OFFENSE_PLAYS[a]).toBeDefined();
    for (const p of d) for (const a of p.audibles) expect(DEFENSE_PLAYS[a]).toBeDefined();
    for (const id of [
      'INSIDE_GORE_RUN',
      'COFFIN_SWEEP',
      'OPTION_PITCH',
      'QUICK_SLANTS',
      'POST_CORNER',
      'HAIL_MARY_HOWL',
      'SCREEN_TRAP',
      'PUNT',
      'FIELD_GOAL',
    ]) {
      expect(OFFENSE_PLAYS[id]).toBeDefined();
    }
    expect(OFFENSE_PLAYS.POST_CORNER?.assignments['WR/TE'].route.length).toBeGreaterThan(1);
  });
  it('standard audible A->A/B', () => {
    const c = new AudibleController('OFFENSE', 'INSIDE_GORE_RUN', 'RUN');
    expect(c.press('A')).toBeNull();
    expect(c.press('B')).toEqual({
      kind: 'STANDARD',
      playId: OFFENSE_PLAYS.INSIDE_GORE_RUN?.audibles[1],
    });
    const d = new AudibleController('OFFENSE', 'INSIDE_GORE_RUN', 'RUN');
    d.press('A');
    expect(d.press('A')).toEqual({
      kind: 'STANDARD',
      playId: OFFENSE_PLAYS.INSIDE_GORE_RUN?.audibles[0],
    });
  });
  it('nasty audible A->C->A/B/C', () => {
    const picks = (['A', 'B', 'C'] as const).map((b) => {
      const c = new AudibleController('OFFENSE', 'QUICK_SLANTS', 'PASS');
      c.press('A');
      c.press('C');
      return c.press(b);
    });
    expect(picks).toEqual([
      { kind: 'NASTY', nasty: 'PUMPKIN_BOMB_PASS' },
      { kind: 'NASTY', nasty: 'BAT_WING_JET_BOOST' },
      { kind: 'NASTY', nasty: 'GHOUL_GAS' },
    ]);
    const c = new AudibleController('DEFENSE', 'BONE_CRUSH_BASE', null);
    c.press('A');
    c.press('C');
    expect(c.press('C')).toEqual({ kind: 'NASTY', nasty: 'HEX_OF_CONFUSION' });
  });
  it('ref menu B->A/B/C: bribe, kill, cancel (both sides of the ball)', () => {
    for (const [side, id, kind] of [
      ['OFFENSE', 'INSIDE_GORE_RUN', 'RUN'],
      ['DEFENSE', 'BONE_CRUSH_BASE', null],
    ] as const) {
      const mk = () => new AudibleController(side, id, kind);
      const bribe = mk();
      expect(bribe.press('B')).toBeNull();
      expect(bribe.state).toBe('REF_MENU');
      expect(bribe.press('A')).toEqual({ kind: 'NASTY', nasty: 'BRIBE_REF' });
      expect(bribe.state).toBe('DONE');
      const kill = mk();
      kill.press('B');
      expect(kill.press('B')).toEqual({ kind: 'NASTY', nasty: 'KILL_REF' });
      const cancel = mk();
      cancel.press('B');
      expect(cancel.press('C')).toEqual({ kind: 'CANCEL' });
      expect(cancel.state).toBe('DONE');
    }
    // Existing combos are unchanged and a bare C from IDLE is inert.
    const idle = new AudibleController('OFFENSE', 'INSIDE_GORE_RUN', 'RUN');
    expect(idle.press('C')).toBeNull();
    expect(idle.state).toBe('IDLE');
  });
  it('session B->A bribes the ref once per half; flags render as a bogus-penalty banner', () => {
    const g = start();
    setup(g, 'INSIDE_GORE_RUN');
    g.audible('home', ['B', 'A']);
    expect(g.ref.isBribed).toBe(true);
    expect(g.ref.bribedBy).toBe('home');
    expect(g.callNasty('home', 'BRIBE_REF')).toEqual({
      ok: false,
      reason: 'ALREADY_USED_THIS_HALF',
    });
    expect(g.nastyLog).toEqual([{ team: 'home', kind: 'BRIBE_REF', half: g.half }]);
    const r = g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
    expect(r.penalties.some((p) => p.kind === 'BRIBE')).toBe(true);
    expect(r.banner.toUpperCase()).toContain('YARDS —');
  });
  it('session audible swaps play and fires nasty', () => {
    const g = start();
    setup(g, 'QUICK_SLANTS');
    g.audible('home', ['A', 'A']);
    expect(
      g.snap({ force: { yards: 3, complete: true, sacked: false, fumble: false, tackleDamage: 1 } })
        .offensePlayId,
    ).toBe(OFFENSE_PLAYS.QUICK_SLANTS?.audibles[0]);
    const h = start();
    setup(h, 'INSIDE_GORE_RUN');
    h.audible('home', ['A', 'C', 'B']);
    expect(h.effects.knockdownResistant).toBe(true);
  });
});

describe('play-result banner formatting', () => {
  it('rounds a fractional live-play gain for display but keeps the raw sim value', () => {
    const g = start();
    const r = run(g, 4.3172);
    // The exact fraction stays on the result for TD / safety / first-down logic.
    expect(r.yards).toBe(4.3172);
    expect(r.firstDown).toBe(false);
    // The banner is display-only: whole yards, never a raw float.
    expect(r.banner).toBe('+4 YARDS');
    expect(r.banner).not.toMatch(/\d+\.\d/);
  });
  it('keeps the loss sign on a fractional negative gain', () => {
    const g = start();
    const r = run(g, -3.7);
    expect(r.yards).toBe(-3.7);
    expect(r.banner).toBe('-4 YARDS');
    expect(r.banner).not.toMatch(/\d+\.\d/);
  });
});

describe('downs, clock & scoring', () => {
  it('kickoff touchback to the 25', () => {
    const g = start();
    expect([g.possession, g.los, g.down, g.yardsToGo]).toEqual(['home', 25, 1, 10]);
    expect(g.phase).toBe('HUDDLE_PLAYCALL');
  });
  it('first down chain and down counting', () => {
    const g = start();
    run(g, 4);
    expect([g.down, g.yardsToGo, g.los]).toEqual([2, 6, 29]);
    const r = run(g, 7);
    expect(r.firstDown).toBe(true);
    expect([g.down, g.yardsToGo, g.los]).toEqual([1, 10, 36]);
  });
  it('turnover on downs', () => {
    const g = start();
    run(g, 1);
    run(g, 1);
    run(g, 1);
    const r = run(g, 1);
    expect(r.turnoverOnDowns).toBe(true);
    expect(g.possession).toBe('away');
    expect([g.down, g.los]).toEqual([1, 71]);
  });
  it('out-of-bounds run stops the clock and never fumbles', () => {
    const g = start();
    setup(g, 'INSIDE_GORE_RUN');
    // Force a fumble: without the out-of-bounds guard this would resolve a
    // FUMBLE LOST and flip possession. The guard must suppress it.
    const r = g.snap({ force: { yards: 5, fumble: true, tackleDamage: 1, outOfBounds: true } });
    expect(r.outOfBounds).toBe(true);
    expect(g.clockRunning).toBe(false);
    expect(r.fumble).toBe(false);
    expect(r.turnover).toBe(false);
    expect(r.damage).toHaveLength(0);
    expect(g.possession).toBe('home');
  });
  it('touchdown, extra point kick and 2-pt conversion', () => {
    const g = start();
    g.los = 95;
    const r = run(g, 9);
    expect(r.touchdown).toBe(true);
    expect(g.score.home).toBe(6);
    g.dismissBanner();
    expect(g.phase).toBe('EXTRA_POINT');
    expect(g.extraPoint('KICK', true)).toEqual({ good: true, points: 1 });
    expect(g.score.home).toBe(7);
    expect(g.phase).toBe('KICKOFF');
    const h = start();
    h.los = 95;
    run(h, 9);
    h.dismissBanner();
    h.extraPoint('CONVERSION', true);
    expect(h.score.home).toBe(8);
    h.kickoff({ touchback: true });
    expect(h.possession).toBe('away');
  });
  it('field goal good = 3, miss turns ball over', () => {
    const g = start();
    g.los = 80;
    setup(g, 'FIELD_GOAL');
    const r = g.snap({ force: { fieldGoalGood: true } });
    expect(r.fieldGoalGood).toBe(true);
    expect(g.score.home).toBe(3);
    g.dismissBanner();
    expect(g.phase).toBe('KICKOFF');
    const m = start();
    m.los = 60;
    setup(m, 'FIELD_GOAL');
    m.snap({ force: { fieldGoalGood: false } });
    expect(m.possession).toBe('away');
  });
  it('punt flips field; touchback to 20', () => {
    const g = start();
    setup(g, 'PUNT');
    const r = g.snap({ force: { puntYards: 40 } });
    expect(r.turnover).toBe(true);
    expect(g.possession).toBe('away');
    expect(g.los).toBeGreaterThanOrEqual(35);
    const h = start();
    h.los = 70;
    setup(h, 'PUNT');
    expect(h.snap({ force: { puntYards: 45 } }).touchback).toBe(true);
    expect(h.los).toBe(20);
  });
  it('safety awards 2 to defense and kicks', () => {
    const g = start();
    g.los = 3;
    const r = run(g, -6);
    expect(r.safety).toBe(true);
    expect(g.score.away).toBe(2);
    g.dismissBanner();
    expect(g.phase).toBe('KICKOFF');
  });
  it('interception flips possession', () => {
    const g = start();
    setup(g, 'POST_CORNER');
    const r = g.snap({ force: { sacked: false, complete: false, intercepted: true, yards: 15 } });
    expect(r.kind).toBe('INTERCEPTION');
    expect(g.possession).toBe('away');
  });
  it('QB scramble past the LOS commits as a run, preserving gain and possession', () => {
    // A QB who scrambles past the line of scrimmage and is tackled / steps out of
    // bounds never threw the ball, so the down must be recorded as a run with the
    // QB as carrier — not re-rolled into a pass outcome that would erase the gain
    // (incompletion) or flip possession (interception).
    const g = start();
    setup(g, 'QUICK_SLANTS');
    const before = g.los;
    const r = g.snap({ force: { yards: 6, qbRun: true, tackleDamage: 1 } });
    expect(r.kind).toBe('RUN');
    expect(r.yards).toBe(6);
    expect(g.los).toBe(before + 6);
    expect(g.possession).toBe('home');
    expect(g.down).toBe(2);
    // The tackle applies to the QB as the ball carrier.
    expect(r.damage.some((d) => d.slot === 'QB' && d.source === 'TACKLE')).toBe(true);
  });
  it('a positive-yard QB scramble out of bounds keeps the gain (no turnover)', () => {
    const g = start();
    setup(g, 'QUICK_SLANTS');
    const r = g.snap({ force: { yards: 4, qbRun: true, outOfBounds: true } });
    expect(r.kind).toBe('RUN');
    expect(r.outOfBounds).toBe(true);
    expect(r.yards).toBe(4);
    expect(r.turnover).toBe(false);
    expect(g.possession).toBe('home');
  });
  it('a QB out of bounds behind the LOS preserves the measured loss (scene→session)', () => {
    // The scene maps a behind-LOS out-of-bounds scramble to `sacked: true` with the
    // measured (negative) yardage. Exiting three yards behind the line must back the
    // next snap up three yards — not zero — and must not flip possession.
    const g = start();
    setup(g, 'QUICK_SLANTS');
    const before = g.los;
    const r = g.snap({ force: { yards: -3, sacked: true, outOfBounds: true } });
    expect(r.kind).toBe('SACK');
    expect(r.yards).toBe(-3);
    expect(g.los).toBe(before - 3);
    expect(g.possession).toBe('home');
    expect(r.turnover).toBe(false);
  });
  it('clock: quarters, halftime, timeouts reset, game end', () => {
    const g = start(3, { quarterSeconds: 10 });
    expect(g.callTimeout('home')).toBe(true);
    expect(g.timeouts.home).toBe(2);
    setup(g);
    g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
    expect(g.clock).toBe(4);
    g.dismissBanner();
    run(g, 2);
    expect(g.clock).toBe(0);
    g.dismissBanner();
    expect(g.phase).toBe('QUARTER_END');
    g.advancePeriod();
    expect(g.quarter).toBe(2);
    run(g, 2);
    run(g, 2);
    g.dismissBanner();
    expect(g.phase).toBe('HALFTIME');
    g.advancePeriod();
    expect(g.phase).toBe('KICKOFF');
    expect(g.timeouts.home).toBe(3);
    g.kickoff({ touchback: true });
    // Opening receiver was home; the second half kicks to the other team.
    expect(g.possession).toBe('away');
  });
  it('25s play clock delay of game', () => {
    const g = start();
    expect(g.tickPlayClock(24)).toBeNull();
    const p = g.tickPlayClock(1);
    expect(p?.yards).toBe(5);
    expect(g.los).toBe(20);
  });
  it('full game ends with winner after Q4', () => {
    const g = start(5, { quarterSeconds: 3 });
    let guard = 0;
    while (g.phase !== 'GAME_OVER' && guard++ < 50) {
      if (g.phase === 'KICKOFF') g.kickoff({ touchback: true });
      else if (g.phase === 'QUARTER_END' || g.phase === 'HALFTIME') g.advancePeriod();
      else if (g.phase === 'PLAY_OVER_BANNER') g.dismissBanner();
      else if (g.phase === 'EXTRA_POINT') g.extraPoint('KICK', true);
      else {
        g.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
        g.snap({ force: { yards: 2, fumble: false, tackleDamage: 1 } });
      }
    }
    expect(g.phase).toBe('GAME_OVER');
    expect(g.endReason).toBe('TIE');
  });
});

describe('nasty audibles', () => {
  const pre = (off: string, def = 'BONE_CRUSH_BASE') => {
    const g = start();
    setup(g, off, def);
    return g;
  };
  it('once-per-half charges, reset at half', () => {
    const c = new NastyCharges();
    expect(c.consume('home', 'GHOUL_GAS', 1)).toBe(true);
    expect(c.consume('home', 'GHOUL_GAS', 1)).toBe(false);
    expect(c.consume('away', 'GHOUL_GAS', 1)).toBe(true);
    expect(c.consume('home', 'GHOUL_GAS', 2)).toBe(true);
    const g = pre('INSIDE_GORE_RUN');
    expect(g.callNasty('home', 'BAT_WING_JET_BOOST').ok).toBe(true);
    expect(g.callNasty('home', 'BAT_WING_JET_BOOST')).toEqual({
      ok: false,
      reason: 'ALREADY_USED_THIS_HALF',
    });
    expect(g.callNasty('home', 'QB_CRYPT_BLITZ')).toEqual({ ok: false, reason: 'WRONG_SIDE' });
    expect(NASTY_SIDE.HEX_OF_CONFUSION).toBe('DEFENSE');
  });
  it('Bat-Wing Jet Boost: +65% speed, knockdown resistance, damage cut', () => {
    const g = pre('INSIDE_GORE_RUN');
    g.callNasty('home', 'BAT_WING_JET_BOOST');
    expect(g.effects.carrierSpeedMult).toBe(1.65);
    expect(g.effects.knockdownResistant).toBe(true);
    const base = pre('INSIDE_GORE_RUN');
    const a = g.snap({ force: { yards: 4, tackleDamage: 20 } });
    const b = base.snap({ force: { yards: 4, tackleDamage: 20 } });
    expect(a.damage[0]!.dealt).toBeLessThan(b.damage[0]!.dealt);
    expect(a.fumble).toBe(false);
  });
  it('Dynamite Pitch: 3 grenades damage defenders', () => {
    const g = pre('INSIDE_GORE_RUN');
    g.callNasty('home', 'DYNAMITE_PITCH');
    expect(g.effects.grenades).toBe(DYNAMITE_GRENADES);
    const r = g.snap({ force: { yards: 4, fumble: false, tackleDamage: 1 } });
    expect(r.damage.filter((d) => d.source === 'WEAPON' && d.team === 'away')).toHaveLength(3);
  });
  it('Ghoul Gas poisons tacklers', () => {
    const g = pre('INSIDE_GORE_RUN');
    g.callNasty('home', 'GHOUL_GAS');
    expect(g.effects.gasCloud).toBe(true);
    const r = g.snap({ force: { yards: 4, fumble: false, tackleDamage: 1 } });
    expect(r.damage.some((d) => d.source === 'POISON' && d.team === 'away')).toBe(true);
  });
  it('Pumpkin Bomb explodes on catch and on interception', () => {
    const g = pre('QUICK_SLANTS');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    const r = g.snap({
      force: { sacked: false, complete: true, yards: 6, fumble: false, tackleDamage: 1 },
    });
    expect(r.damage.filter((d) => d.source === 'EXPLOSION').length).toBeGreaterThanOrEqual(3);
    const h = pre('QUICK_SLANTS');
    h.callNasty('home', 'PUMPKIN_BOMB_PASS');
    const i = h.snap({ force: { sacked: false, complete: false, intercepted: true, yards: 6 } });
    expect(i.kind).toBe('INTERCEPTION');
    expect(i.damage.filter((d) => d.source === 'EXPLOSION').length).toBe(3);
  });
  it('Pumpkin Bomb fizzles on a run', () => {
    const g = pre('INSIDE_GORE_RUN');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    const r = g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
    expect(r.fizzled).toEqual(['PUMPKIN_BOMB_PASS']);
    expect(r.damage.some((d) => d.source === 'EXPLOSION')).toBe(false);
  });
  it('QB Crypt Blitz: +50% DL speed, QB takes hits', () => {
    const g = pre('QUICK_SLANTS');
    g.callNasty('away', 'QB_CRYPT_BLITZ');
    expect(g.effects.dlSpeedMult).toBe(1.5);
    expect(g.effects.qbHitDamageMult).toBe(1.5);
    const r = g.snap({ force: { sacked: false, complete: false, intercepted: false } });
    expect(r.damage.some((d) => d.team === 'home' && d.slot === 'QB')).toBe(true);
  });
  it('QB Crypt Blitz multiplies sack tackle damage instead of dropping it', () => {
    const g = pre('QUICK_SLANTS');
    g.callNasty('away', 'QB_CRYPT_BLITZ');
    const hpBefore = g.roster.home.players[0]?.currentHp ?? 0;
    const r = g.snap({ force: { yards: -5, sacked: true, tackleDamage: 6 } });
    expect(r.kind).toBe('SACK');
    const qbHits = r.damage.filter((d) => d.team === 'home' && d.slot === 'QB');
    // One amplified hit (6 * 1.5 = 9, armor may shave 1), not a dropped blitz
    // and not a second flat 6-12 rush hit stacked on the tackle.
    expect(qbHits).toHaveLength(1);
    expect(qbHits[0]!.dealt).toBeGreaterThanOrEqual(8);
    expect(qbHits[0]!.dealt).toBeLessThanOrEqual(9);
    expect(hpBefore - (g.roster.home.players[0]?.currentHp ?? 0)).toBe(qbHits[0]!.dealt);
  });
  it('Phantom Shroud 4s and Hex 3s', () => {
    const g = pre('INSIDE_GORE_RUN');
    g.callNasty('away', 'PHANTOM_SHROUD');
    g.callNasty('away', 'HEX_OF_CONFUSION');
    expect(g.effects.shroudSeconds).toBe(4);
    expect(g.effects.invertControlsSeconds).toBe(3);
    const r = g.snap({ force: { fumble: false, tackleDamage: 1 } });
    expect(r.effects.shroudSeconds).toBe(4);
    expect(g.effects.shroudSeconds).toBe(0);
  });
});

describe('referee', () => {
  it('Bribe: 3 plays of bogus penalties on opponent', () => {
    const g = start();
    setup(g);
    expect(g.callNasty('away', 'BRIBE_REF').ok).toBe(true);
    expect(g.ref.bribedBy).toBe('away');
    expect(g.callNasty('away', 'BRIBE_REF')).toEqual({
      ok: false,
      reason: 'ALREADY_USED_THIS_HALF',
    });
    const texts = new Set<string>();
    for (let i = 0; i < 3; i++) {
      if (i > 0) setup(g);
      const r = g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
      expect(r.penalties).toHaveLength(1);
      const p = r.penalties[0]!;
      expect(p.against).toBe('home');
      expect(p.text).toMatch(
        /^(5 Yards — (Excessive Whining!|Breathing on the Zombie!)|10 Yards — Unsportsmanlike Pulse!)$/,
      );
      texts.add(p.text);
    }
    expect(g.ref.isBribed).toBe(false);
    setup(g);
    expect(g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } }).penalties).toHaveLength(
      0,
    );
  });
  it('Referee bribe generates all three satire lines', () => {
    const rng = new Rng(11);
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      const r = new Referee();
      r.bribe('home');
      seen.add(r.endPlay(rng, false)[0]!.text);
    }
    expect(seen).toEqual(
      new Set([
        '5 Yards — Excessive Whining!',
        '5 Yards — Breathing on the Zombie!',
        '10 Yards — Unsportsmanlike Pulse!',
      ]),
    );
  });
  it('Kill Ref full flow', () => {
    const g = start();
    g.los = 40;
    setup(g);
    g.callNasty('away', 'BRIBE_REF');
    // Bribe is active; offense (home) now hunts the ref.
    g.callNasty('home', 'KILL_REF');
    g.setRefKilledOverride(true);
    const r = g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
    expect(r.refKilled).toBe(true);
    expect(g.ref.kind).toBe('DEMON_REF');
    expect(g.ref.isBribed).toBe(false);
    expect(r.penalties).toHaveLength(1);
    expect(r.penalties[0]).toMatchObject({
      kind: 'REF_BASHING',
      against: 'home',
      yards: 5,
      text: '5 Yards — Ref Bashing',
    });
    expect(r.penalties[0]!.appliedYards).toBe(5);
    expect(g.los).toBe(38);
    // Demon ref cannot be bribed again.
    g.dismissBanner();
    g.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    expect(g.callNasty('away', 'KILL_REF')).toEqual({ ok: false, reason: 'DEMON_REF_PRESENT' });
  });
  it('Kill Ref survives -> no penalty', () => {
    const g = start();
    setup(g);
    g.callNasty('home', 'KILL_REF');
    g.setRefKilledOverride(false);
    const r = g.snap({ force: { yards: 3, fumble: false, tackleDamage: 1 } });
    expect(r.penalties).toHaveLength(0);
    expect(g.ref.kind).toBe('NECRO_REF');
  });
});

describe('casualties & carnage', () => {
  it('HP reduction mitigated by armor, persists', () => {
    const g = start();
    const qb = g.roster.home.player('OFFENSE', 'QB');
    const before = qb.currentHp;
    g.inflictDamage('home', 'OFFENSE', 'QB', 10, 'HAZARD');
    expect(qb.currentHp).toBeLessThan(before);
    expect(qb.currentHp).toBeGreaterThan(0);
  });
  it('lethal hit on carrier = fumble, removal, bench sub, skull', () => {
    const g = start();
    setup(g);
    const rb = g.roster.home.player('OFFENSE', 'RB1');
    const r = g.snap({ force: { yards: 4, tackleDamage: 9999, fumble: false } });
    expect(r.casualties).toHaveLength(1);
    expect(r.casualties[0]).toMatchObject({ team: 'home', slot: 'RB1', fumbled: true });
    expect(r.fumble).toBe(true);
    expect(r.turnover).toBe(true);
    expect(g.possession).toBe('away');
    expect(rb.status).toBe('DEAD');
    expect(g.roster.home.casualties).toBe(1);
    const sub = g.roster.home.player('OFFENSE', 'RB1');
    expect(sub.id).not.toBe(rb.id);
    expect(sub.status).toBe('ACTIVE');
    expect(g.roster.home.bench).toHaveLength(3);
  });
  it('4 casualties = Forfeit by Carnage', () => {
    const g = start();
    const slots = ['RB1', 'RB2/WR', 'WR/TE', 'OL1'] as const;
    for (const [i, s] of slots.entries()) {
      g.inflictDamage('home', 'OFFENSE', s, 9999, 'HAZARD');
      if (i < 3) expect(g.phase).not.toBe('GAME_OVER');
    }
    expect(g.roster.home.casualties).toBe(4);
    expect(g.phase).toBe('GAME_OVER');
    expect(g.winner).toBe('away');
    expect(g.forfeitLoser).toBe('home');
    expect(g.endReason).toBe('FORFEIT_BY_CARNAGE');
  });
  it('forfeit mid-play via hazards ends game immediately', () => {
    const g = start();
    setup(g);
    const hazards = (['QB', 'RB2/WR', 'WR/TE', 'OL1'] as const).map((slot) => ({
      team: 'away' as TeamId,
      side: 'DEFENSE' as const,
      slot: ({ QB: 'DL1', 'RB2/WR': 'DL2', 'WR/TE': 'DL3', OL1: 'LB1' } as const)[slot],
      amount: 9999,
    }));
    const r = g.snap({ hazards });
    expect(r.kind).toBe('FORFEIT');
    expect(g.phase).toBe('GAME_OVER');
    expect(g.winner).toBe('home');
    expect(g.forfeitLoser).toBe('away');
  });
});

describe('PR #4 Copilot findings', () => {
  it('force.refKilled override works on snap', () => {
    const g = start();
    setup(g);
    g.callNasty('home', 'KILL_REF');
    const r = g.snap({
      force: { yards: 3, fumble: false, tackleDamage: 1, refKilled: false },
    });
    expect(r.refKilled).toBe(false);
    expect(g.ref.kind).toBe('NECRO_REF');
    expect(r.penalties).toHaveLength(0);

    const h = start();
    setup(h);
    h.callNasty('home', 'KILL_REF');
    const r2 = h.snap({ force: { yards: 3, fumble: false, tackleDamage: 1, refKilled: true } });
    expect(r2.refKilled).toBe(true);
    expect(h.ref.kind).toBe('DEMON_REF');
    expect(r2.penalties.some((p) => p.kind === 'REF_BASHING')).toBe(true);
  });

  it('hazards resolve a carnage forfeit on punt and field goal', () => {
    for (const off of ['PUNT', 'FIELD_GOAL'] as const) {
      const g = start();
      g.inflictDamage('away', 'DEFENSE', 'DL1', 9999, 'HAZARD');
      g.inflictDamage('away', 'DEFENSE', 'DL2', 9999, 'HAZARD');
      g.inflictDamage('away', 'DEFENSE', 'DL3', 9999, 'HAZARD');
      setup(g, off);
      const r = g.snap({
        hazards: [{ team: 'away', side: 'DEFENSE', slot: 'LB1', amount: 9999 }],
      });
      expect(r.kind).toBe('FORFEIT');
      expect(g.phase).toBe('GAME_OVER');
      expect(g.winner).toBe('home');
      expect(g.forfeitLoser).toBe('away');
    }
  });

  it('lethal hazard on carrier resolves fumble before touchdown/tackle', () => {
    const g = start();
    setup(g);
    const rb = g.roster.home.player('OFFENSE', 'RB1');
    const r = g.snap({
      force: { yards: 90, fumble: false, tackleDamage: 9999 },
      hazards: [{ team: 'home', side: 'OFFENSE', slot: 'RB1', amount: 9999 }],
    });
    expect(r.casualties).toHaveLength(1);
    expect(r.casualties[0]).toMatchObject({ team: 'home', slot: 'RB1', fumbled: true });
    expect(r.fumble).toBe(true);
    expect(r.turnover).toBe(true);
    expect(r.touchdown).toBe(false);
    expect(g.score.home).toBe(0);
    expect(g.possession).toBe('away');
    // The bench substitute must not take a tackle hit in the dead carrier's slot.
    const sub = g.roster.home.player('OFFENSE', 'RB1');
    expect(sub.id).not.toBe(rb.id);
    expect(r.damage.some((d) => d.source === 'TACKLE' && d.slot === 'RB1')).toBe(false);
  });

  it('Pumpkin Bomb killing the interceptor fumbles instead of a clean interception', () => {
    const g = start();
    setup(g, 'QUICK_SLANTS');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    // Whichever DB grabs the bomb is one hit from death.
    g.roster.away.player('DEFENSE', 'DB1').currentHp = 1;
    g.roster.away.player('DEFENSE', 'DB2').currentHp = 1;
    const r = g.snap({
      force: { sacked: false, complete: false, intercepted: true, yards: 10 },
    });
    expect(r.kind).toBe('INTERCEPTION');
    const dead = r.casualties.find(
      (c) => c.team === 'away' && (c.slot === 'DB1' || c.slot === 'DB2'),
    );
    expect(dead).toBeDefined();
    expect(dead!.fumbled).toBe(true);
    expect(r.fumble).toBe(true);
    expect(r.turnover).toBe(false);
    expect(g.possession).toBe('home');
  });

  it('missed FG from own 95 spots the receiving team at its 20', () => {
    const g = start();
    g.los = 95;
    setup(g, 'FIELD_GOAL');
    const r = g.snap({ force: { fieldGoalGood: false } });
    expect(r.turnover).toBe(true);
    expect(g.possession).toBe('away');
    expect(g.los).toBe(20);
  });

  it('clock stops after interception, fumble, downs, and safety', () => {
    const a = start();
    setup(a, 'POST_CORNER');
    a.snap({ force: { sacked: false, complete: false, intercepted: true, yards: 15 } });
    expect(a.clockRunning).toBe(false);

    const b = start();
    setup(b);
    b.snap({ force: { yards: 4, fumble: true, tackleDamage: 1 } });
    expect(b.clockRunning).toBe(false);

    const c = start();
    run(c, 1);
    run(c, 1);
    run(c, 1);
    const r4 = run(c, 1);
    expect(r4.turnoverOnDowns).toBe(true);
    expect(c.clockRunning).toBe(false);

    const d = start();
    d.los = 3;
    const rs = run(d, -6);
    expect(rs.safety).toBe(true);
    expect(d.clockRunning).toBe(false);
  });

  it('damage is a no-op once the game has ended in a tie', () => {
    const g = start();
    g.phase = 'GAME_OVER';
    g.winner = null;
    g.endReason = 'TIE';
    const before = g.roster.home.casualties;
    const r = g.inflictDamage('home', 'OFFENSE', 'QB', 9999, 'HAZARD');
    expect(r).toBeNull();
    expect(g.roster.home.casualties).toBe(before);
    expect(g.winner).toBeNull();
    expect(g.endReason).toBe('TIE');
  });

  it('running game clock advances with elapsed time and expires the quarter', () => {
    // The game clock must tick down between plays (no snap required) and end the
    // period before another snap or timeout is allowed.
    const g = start(9, { quarterSeconds: 150 });
    run(g, 3);
    g.dismissBanner();
    // After a running play the clock is still running during the next huddle.
    expect(g.clockRunning).toBe(true);
    expect(g.phase).toBe('HUDDLE_PLAYCALL');
    const before = g.clock;
    expect(g.tickPlayClock(6)).toBeNull();
    expect(g.clock).toBe(Math.max(0, before - 6));

    // Drive the clock to zero: the quarter expires with no further snap.
    const h = start(9, { quarterSeconds: 150 });
    run(h, 3);
    h.dismissBanner();
    expect(h.clockRunning).toBe(true);
    h.clock = 5;
    h.tickPlayClock(6);
    expect(h.clock).toBe(0);
    expect(h.phase).toBe('QUARTER_END');
    // No snap or timeout may occur after the period expired.
    expect(() => h.snap()).toThrow();
    expect(h.callTimeout('home')).toBe(false);
  });

  it('end-zone interception recovery awards the offense a touchdown', () => {
    const g = start();
    g.los = 95;
    setup(g, 'QUICK_SLANTS');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    // Whichever DB grabs the bomb is one hit from death.
    g.roster.away.player('DEFENSE', 'DB1').currentHp = 1;
    g.roster.away.player('DEFENSE', 'DB2').currentHp = 1;
    const r = g.snap({
      force: { sacked: false, complete: false, intercepted: true, yards: 10 },
    });
    // The intercepting DB dies in the attacking end zone, the offense recovers: TD.
    expect(r.fumble).toBe(true);
    expect(r.turnover).toBe(false);
    expect(r.touchdown).toBe(true);
    expect(g.score.home).toBe(6);
    expect(g.possession).toBe('home');
  });

  it('offense/defense play lookups reject inherited Object properties', () => {
    expect(() => getOffensePlay('constructor')).toThrow();
    expect(() => getOffensePlay('toString')).toThrow();
    expect(() => getDefensePlay('constructor')).toThrow();
    expect(() => getDefensePlay('toString')).toThrow();
    expect(() => getOffensePlay('NO_SUCH_PLAY')).toThrow();
    // selectPlays delegates to the lookups and must reject them too.
    const g = start();
    expect(() => g.selectPlays('constructor', 'BONE_CRUSH_BASE')).toThrow();
    expect(() => g.selectPlays('INSIDE_GORE_RUN', 'toString')).toThrow();
  });

  it('lethal kick-carrier hit records a fumble before the kick commits', () => {
    for (const off of ['PUNT', 'FIELD_GOAL'] as const) {
      const g = start();
      setup(g, off);
      // The QB/kicker is the carrier during a kick; a single lethal hit (below the
      // carnage limit) must fumble and abort the kick, not kick through the hit.
      const r = g.snap({
        hazards: [{ team: 'home', side: 'OFFENSE', slot: 'QB', amount: 9999 }],
      });
      expect(r.fumble).toBe(true);
      expect(r.turnover).toBe(true);
      expect(r.kind).toBe(off);
      expect(r.fieldGoalGood).toBe(false);
      expect(g.possession).toBe('away');
      expect(g.score.home).toBe(0);
    }
  });

  it('halftime abandons a pending pre-snap nasty', () => {
    const g = start(9);
    // Move into Q2 and arm a single-play nasty without snapping.
    g.quarter = 2;
    g.phase = 'HUDDLE_PLAYCALL';
    g.selectPlays('INSIDE_GORE_RUN', 'BONE_CRUSH_BASE');
    g.callNasty('home', 'BAT_WING_JET_BOOST');
    expect(g.effects.active).toContain('BAT_WING_JET_BOOST');
    // Expire the Q2 game clock through tickPlayClock -> HALFTIME.
    g.clockRunning = true;
    g.clock = 1;
    g.tickPlayClock(2);
    expect(g.phase).toBe('HALFTIME');
    g.advancePeriod();
    g.kickoff({ touchback: true });
    // The pending nasty must not leak onto Q3's first play for a different team.
    expect(g.effects.active).not.toContain('BAT_WING_JET_BOOST');
  });

  it('recovering an interception fumble starts a new series', () => {
    const g = start();
    g.down = 4;
    g.yardsToGo = 10;
    g.los = 50;
    setup(g, 'QUICK_SLANTS');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    // Whichever DB grabs the bomb is one hit from death.
    g.roster.away.player('DEFENSE', 'DB1').currentHp = 1;
    g.roster.away.player('DEFENSE', 'DB2').currentHp = 1;
    // Interception 5 yards downfield; the interceptor dies short of the line to
    // gain and the offense recovers: a fresh first down, not a turnover on downs.
    const r = g.snap({
      force: { sacked: false, complete: false, intercepted: true, yards: 5 },
    });
    expect(r.fumble).toBe(true);
    expect(r.turnover).toBe(false);
    expect(r.turnoverOnDowns).toBe(false);
    expect(g.possession).toBe('home');
    expect(g.down).toBe(1);
    expect(g.los).toBe(55);
    expect(g.yardsToGo).toBe(10);
  });

  it('half-distance penalty cap preserves fractional yards near the goal line', () => {
    // Delay of Game from the offense's own 1-yard line must move the ball a half
    // yard instead of being nullified by an integer floor.
    const g = start();
    g.los = 1;
    // applyPenalty is private; drive it through the public play-clock path.
    g.playClock = 1;
    g.tickPlayClock(1);
    expect(g.los).toBeCloseTo(0.5);
    expect(g.yardsToGo).toBeCloseTo(10.5);
  });

  it('laces fractional recovery spots between the 99 and goal line', () => {
    // An interception recovered at 99.5 must stay at 99.5, not be clamped back to 99.
    const g = start();
    g.los = 95.5;
    setup(g, 'QUICK_SLANTS');
    g.callNasty('home', 'PUMPKIN_BOMB_PASS');
    g.roster.away.player('DEFENSE', 'DB1').currentHp = 1;
    g.roster.away.player('DEFENSE', 'DB2').currentHp = 1;
    const r = g.snap({ force: { sacked: false, complete: false, intercepted: true, yards: 4 } });
    expect(r.turnover).toBe(false);
    expect(g.possession).toBe('home');
    expect(g.los).toBeCloseTo(99.5);
  });

  it('never rounds a fractional LOS to the goal line as a safety', () => {
    // Five half-distance penalties from the 1 leave LOS at 1/32; a zero-yard run
    // must preserve that fractional position rather than rounding to 0 (safety).
    const g = start();
    g.los = 1;
    for (let i = 0; i < 5; i++) {
      g.playClock = 1;
      g.tickPlayClock(1);
    }
    expect(g.los).toBeCloseTo(1 / 32);
    setup(g);
    const r = g.snap({ force: { yards: 0, fumble: false, tackleDamage: 1 } });
    expect(r.safety).toBe(false);
    expect(g.los).toBeCloseTo(1 / 32);
  });

  it('preserves fractional yards to go across downs', () => {
    // Delay of Game from the own 1 leaves 10.5 yards to go; a 10-yard gain must
    // leave a half yard (not a floored 1), so a subsequent half-yard gain converts.
    const g = start();
    g.los = 1;
    g.playClock = 1;
    g.tickPlayClock(1);
    expect(g.yardsToGo).toBeCloseTo(10.5);
    setup(g);
    let r = g.snap({ force: { yards: 10, fumble: false, tackleDamage: 1 } });
    expect(r.firstDown).toBe(false);
    expect(g.yardsToGo).toBeCloseTo(0.5);
    setup(g);
    r = g.snap({ force: { yards: 0.5, fumble: false, tackleDamage: 1 } });
    expect(r.firstDown).toBe(true);
    expect(g.down).toBe(1);
  });

  it('football exposes a Phaser-free /sim subpath export', async () => {
    // resolveJsonModule is on (tsconfig.base.json), so the package manifest is a
    // typed import rather than a runtime node:fs read.
    const pkg = (await import('../../package.json')).default as {
      exports: Record<string, string>;
    };
    expect(pkg.exports['./sim']).toBe('./src/sim/index.ts');
    // The sim entry must re-export the engine without pulling in the Phaser scene.
    const mod = await import('../sim/index');
    expect(typeof mod.GameSession).toBe('function');
  });
});
