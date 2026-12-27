import { describe, expect, it } from 'vitest';
import { createMatch, step } from '../sim/sim';
import { endMatch } from '../sim/actions';
import { bannerText, finalBanner, formatClock, scoreKey, scoreSnapshot } from './scoreboard';
import { DEFAULT_CONFIG } from '../sim/config';

describe('hockey score display', () => {
  it('rounds the clock up once for both displays, never 0:60', () => {
    expect(formatClock(60)).toBe('1:00');
    expect(formatClock(59.999999)).toBe('1:00');
    expect(formatClock(49.9)).toBe('0:50');
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(-1)).toBe('0:00');
  });

  it('reads the live sim clock instead of the period start', () => {
    const m = createMatch({ ...DEFAULT_CONFIG, periods: 3 });
    const snap0 = scoreSnapshot(m);
    expect(snap0.clock).toBe('1:00');
    expect(snap0.period).toBe(1);
    // A 5 s face-off, then 5 s of play: the displayed clock must drop from 1:00.
    for (let i = 0; i < 660; i++) step(m, { move: {} });
    expect(scoreSnapshot(m).clock).toBe('0:55');
    expect(scoreKey(scoreSnapshot(m))).not.toBe(scoreKey(snap0));
  });

  it('labels the final from the sim winner, including a carnage forfeit', () => {
    const m = createMatch({ ...DEFAULT_CONFIG, periods: 3 });
    m.stats.goals.home = 3;
    m.stats.goals.away = 1;
    m.fatigueTeam = 'home';
    endMatch(m, 'CARNAGE');
    expect(m.winner).toBe('away');
    expect(finalBanner(m)).toContain('AWAY WINS ON CARNAGE');
    expect(bannerText(m)).toContain('FINAL  3 - 1');
    const tie = createMatch({ ...DEFAULT_CONFIG, periods: 3 });
    endMatch(tie, 'SCORE');
    expect(finalBanner(tie)).toContain('TIE GAME');
    expect(bannerText(tie)).toContain('FINAL  0 - 0');
  });

  it('calls the last break the final horn, not another period', () => {
    const m = createMatch({ ...DEFAULT_CONFIG, periods: 3 });
    m.phase = 'PERIOD_END';
    expect(bannerText(m)).toBe('END OF PERIOD 1');
    m.period = 3;
    expect(bannerText(m)).toBe('FINAL HORN');
  });
});
