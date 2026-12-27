import { describe, expect, it } from 'vitest';
import { createMatch, step } from '../sim/sim';
import { endMatch } from '../sim/actions';
import {
  bannerText,
  finalBanner,
  formatClock,
  matchResult,
  playLabel,
  scoreKey,
  scoreSnapshot,
} from './scoreboard';
import { skipBreak } from '../sim/pace';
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

  it('says so while a period opens with a rush and the clock waits', () => {
    const m = createMatch({ ...DEFAULT_CONFIG, homeCpu: 'easy', awayCpu: 'easy' });
    const play = (until: () => boolean): void => {
      while (!until()) {
        skipBreak(m);
        step(m);
      }
    };
    expect(bannerText(m)).toBe('FACE-OFF');
    play(() => m.phase === 'PLAY');
    expect(playLabel(m)).toBe('PLAY');
    play(() => m.period === 2);
    expect(bannerText(m)).toContain('THE CLOCK WAITS');
    play(() => m.phase === 'PLAY');
    expect(playLabel(m)).toBe('OPENING RUSH');
    play(() => m.clock < 60);
    expect(playLabel(m)).toBe('PLAY');
  });

  it('reports a shootout beside the score, never inside it', () => {
    const m = createMatch({ seed: 3, homeCpu: 'easy', awayCpu: 'easy' });
    while (m.phase !== 'MATCH_END') step(m);
    const result = matchResult(m);
    expect(result.shootout).not.toBeNull();
    expect(result.home).toBe(result.away);
    expect(scoreSnapshot(m)).toMatchObject({ home: result.home, away: result.away });
    expect(finalBanner(m)).toContain(`FINAL  ${result.home} - ${result.away}`);
    expect(finalBanner(m)).toContain('IN A SHOOTOUT');
  });

  it('calls the last break the final horn, not another period', () => {
    const m = createMatch({ ...DEFAULT_CONFIG, periods: 3 });
    m.phase = 'PERIOD_END';
    expect(bannerText(m)).toBe('END OF PERIOD 1');
    m.period = 3;
    expect(bannerText(m)).toBe('FINAL HORN');
  });
});
