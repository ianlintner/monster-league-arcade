/** The score bar tells nothing that nobody has seen yet. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedMatch;
afterEach(() => match.end());

const bar = () => match.ui.board.bar;
const start = (): void => {
  match = startMatch({}, { paintEvery: 0 });
  match.asked();
  match.scene.live = null;
};
/** A run into the end zone, with nobody in the way. */
const touchdown = (): void => {
  match.choose('INSIDE_GORE_RUN');
  match.snap();
  const { actors, carrier } = match.scene.live!;
  for (const actor of actors) if (actor.id !== carrier.id) Object.assign(actor, { x: -8, y: 20 });
  Object.assign(carrier, { x: 120, y: 0 });
  match.until(() => match.scene.mode === 'BANNER');
};

describe('the score bar', () => {
  it('says touchdown until somebody has to choose, and not how many yards are to go', () => {
    start();
    touchdown();
    const tabs = new Set<string | undefined>();
    match.until(
      () => Boolean(match.scene.patChoice),
      () => match.scene.patChoice || tabs.add(bar().tab),
    );
    expect([...tabs]).toEqual(['TOUCHDOWN']);
    expect(bar()).toMatchObject({ tab: 'EXTRA POINT', home: { score: 6 } });
  });

  it('counts the extra point when the ball is between the posts, and not before', () => {
    start();
    touchdown();
    match.until(() => Boolean(match.scene.patChoice) && match.ui.choosing);
    // the dice of the match: a good kick
    match.scene.session.extraPoint = function (this: typeof match.scene.session) {
      this.score.home += 1;
      this.phase = 'KICKOFF';
      return true;
    } as never;
    match.tap('A');
    match.until(() => match.scene.session.score.home === 7);
    let before = 0;
    match.until(
      () => bar().home.score === 7,
      () => {
        if (bar().home.score === 7) return;
        before++;
        expect(bar()).toMatchObject({ tab: 'EXTRA POINT', home: { score: 6 } });
      },
    );
    expect(before).toBeGreaterThan(30);
    expect(match.stage.ball.w).toBeGreaterThan(119);
    expect(bar().home.flash).toBeGreaterThan(0.8);
  });

  it('counts a field goal when it is good, and shows who has the ball now only then', () => {
    start();
    Object.assign(match.scene.session, { down: 4, los: 88, yardsToGo: 5 });
    match.choose('FIELD_GOAL');
    match.until(() => match.scene.mode === 'PRE_SNAP');
    const before = { ...bar() };
    match.hold('C');
    match.until(() => match.scene.kickHoldMs > 0);
    // let go where the meter is good
    match.until(() => {
      const share = (match.scene.kickHoldMs / 1000) % 1;
      return share > 0.45 && share < 0.55;
    });
    match.hold('C', false);
    match.until(() => match.scene.mode === 'BANNER');
    const { score } = match.scene.session;
    expect(bar()).toMatchObject({ tab: before.tab, ball: 'home', home: { score: 0 } });
    match.until(() => match.stage.ball.how !== 'flying');
    match.frame();
    expect(bar().home.score).toBe(score.home);
  });

  it('lets the seconds of a play run off, instead of jumping', () => {
    start();
    match.choose('INSIDE_GORE_RUN');
    match.snap();
    const seconds = (): number => {
      const [minutes, rest] = bar().clock.split(':').map(Number);
      return minutes! * 60 + rest!;
    };
    const steps: number[] = [seconds()];
    match.until(() => match.scene.mode === 'BANNER');
    for (let i = 0; i < 50; i++) {
      match.frame();
      steps.push(seconds());
    }
    expect(steps[0]! - steps.at(-1)!).toBeGreaterThan(3);
    expect(steps.at(-1)).toBe(Math.ceil(match.scene.session.clock));
    steps.slice(1).forEach((now, i) => expect(steps[i]! - now).toBeLessThanOrEqual(1));
  });
});
