/** The rhythm of a match in the new look, and what its cards, banners and menus do. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { WINDOWS } from '../../../shared-core/src/stage/testWindows';
import { GROUND } from './fieldGround';
import type { FootballStage } from './footballStage';
import { PlayWords } from './playWords';
import { startMatch, type PlayedMatch } from './testScene';

vi.mock('phaser', () => import('./testPhaser'));
vi.setConfig({ testTimeout: 60_000 });

let match: PlayedMatch;
afterEach(() => match.end());

const RUN = 'INSIDE_GORE_RUN';
const FAST = { paintEvery: 0 };

/** Let frames pass, and count them. */
function frames(done: () => boolean, seconds = 30): number {
  let count = 0;
  match.until(done, () => count++, seconds);
  return count;
}
const wait = (seconds: number): void => {
  for (let i = 0; i < seconds * 60; i++) match.frame();
};
const live = (play = RUN): void => {
  match.choose(play);
  match.snap();
};
/** Put whoever has the ball so many yards beyond the line, in the open. */
const carryTo = (x: number): void => {
  const { actors, carrier } = match.scene.live!;
  for (const actor of actors) if (actor.id !== carrier.id) Object.assign(actor, { x: -8, y: 20 });
  Object.assign(carrier, { x, y: 0 });
};
/** The run is over right where it is. */
const down = (): void => {
  Object.assign(match.scene.live!.carrier, { y: 40 });
  match.until(() => match.scene.mode === 'BANNER');
};

/** Ways to a whistle, small and big. */
const WHISTLES: Record<string, () => void> = {
  'a short run': () => {
    live();
    carryTo(4);
    down();
  },
  'a run for new downs': () => {
    live();
    carryTo(14);
    down();
  },
  'a touchdown': () => {
    live();
    carryTo(120);
    match.until(() => match.scene.mode === 'BANNER');
  },
  'a stop on fourth down': () => {
    match.asked();
    match.scene.session.down = 4;
    match.scene.session.yardsToGo = 9;
    match.scene.live = null;
    live('COFFIN_SWEEP');
    carryTo(1);
    down();
  },
};

describe('the camera and the cards', () => {
  it('has lit ground to show wherever it backs off to at the kick-off of an upright phone', () => {
    match = startMatch({}, { ...FAST, window: WINDOWS['on an upright phone']! });
    let furthest = Infinity;
    match.frame();
    match.until(
      () => match.ui.choosing,
      () => (furthest = Math.min(furthest, match.stage.camera.w)),
    );
    wait(2);
    furthest = Math.min(furthest, match.stage.camera.w);
    expect(furthest, 'it does back off far behind the field').toBeLessThan(-20);
    // the last yards of the drawn ground sink into the dark; behind them there is nothing
    expect(furthest).toBeGreaterThan(GROUND.w0 + 4.5);
  });
});

describe('at the line', () => {
  it('writes what the buttons do only once the chosen card has left the picture', () => {
    const written = vi.spyOn(PlayWords.prototype, 'drawWords');
    match = startMatch();
    match.choose(RUN);
    let over = 0;
    let carded = 0;
    for (let i = 0; i < 90; i++) {
      written.mockClear();
      match.frame();
      if (!match.ui.hud.shown.length) continue;
      carded++;
      over += written.mock.calls.length;
    }
    expect(carded, 'the card stays for a moment').toBeGreaterThan(5);
    expect(over).toBe(0);
    expect(written, 'and then the prompts are there').toHaveBeenCalled();
    written.mockRestore();
  });
});

describe('after the whistle', () => {
  it.each(Object.entries(WHISTLES))('the next cards are up within two seconds: %s', (_, way) => {
    match = startMatch({}, FAST);
    way();
    const count = frames(() => match.ui.hud.calling);
    expect(count / 60).toBeLessThanOrEqual(2);
    expect(count / 60).toBeGreaterThan(0.5);
  });

  it.each([
    ['a short run', 1],
    ['a run for new downs', 1],
    ['a touchdown', 2],
  ] as const)('that is also true for the last play of a quarter: %s', (way, banners) => {
    match = startMatch({}, FAST);
    match.asked();
    Object.assign(match.scene.session, { clock: 1.5 });
    WHISTLES[way]!();
    expect(match.scene.session.clock).toBe(0);
    const heard = new Set<string>();
    let shown = 0;
    let busy = false;
    let pause = 0;
    let longest = 0;
    frames(() => {
      const { hud } = match.ui;
      if (hud.busy && !busy) shown++;
      busy = hud.busy;
      heard.add(match.heard());
      // a kick in the air is not a wait
      pause = hud.calling || match.stage.ball.how === 'flying' ? 0 : pause + 1;
      longest = Math.max(longest, pause);
      if (match.scene.patChoice && match.ui.choosing) match.scene.patChoice.remaining = 0;
      return hud.calling && match.scene.session.quarter === 2;
    });
    match.frame();
    heard.add(match.heard());
    expect(longest / 60).toBeLessThanOrEqual(2);
    expect(shown).toBe(banners);
    expect([...heard].join(' ')).toMatch(/End of 1st/i);
  });

  it.each(['A', 'B', 'C'] as const)(
    '%s skips the wait, once the thumb had time to rest',
    (button) => {
      match = startMatch({}, FAST);
      WHISTLES['a touchdown']!();
      // still from the play itself
      match.tap(button);
      wait(0.1);
      expect(match.ui.hud.calling).toBe(false);
      wait(0.2);
      match.tap(button);
      expect(frames(() => match.ui.hud.calling) / 60).toBeLessThanOrEqual(0.35);
    },
  );

  it('a finger anywhere on the field skips it as well', () => {
    match = startMatch({}, { ...FAST, window: WINDOWS['on a sideways phone']! });
    const target = (id: string) => match.ui.game.host.hots.find((hot) => hot.id === id)?.seen;
    WHISTLES['a touchdown']!();
    match.frame();
    const [field, score] = [target('A')!, target('START')!];
    const { w, h } = match.ui.game.host.grid;
    expect(field.w).toBe(w);
    // all of it but the score, which pauses the match
    expect(field.y).toBeGreaterThanOrEqual(score.y + score.h);
    expect(field.y + field.h).toBe(h);
    expect(h - field.h).toBeLessThan(40);
    match.until(() => match.ui.choosing);
    match.frame();
    expect(target('A')!.w).toBeLessThan(w / 2);
  });

  it('a big play gets a banner, and a small one does not', () => {
    for (const [way, news] of [
      ['a short run', null],
      ['a run for new downs', /First down!/i],
      ['a touchdown', /Touchdown!.*Reapers 6 - 0/i],
      ['a stop on fourth down', /Stopped!.*Stiffs ball/i],
    ] as const) {
      match = startMatch({}, FAST);
      WHISTLES[way]!();
      let said = '';
      frames(() => {
        if (match.ui.hud.urgent) said = match.heard();
        return match.ui.hud.calling;
      });
      if (news) expect(said, way).toMatch(news);
      else expect(said, way).toBe('');
      match.end();
    }
    match = startMatch({}, FAST);
  });

  it('writes the yards over the spot, unless the banner tells them', () => {
    for (const [way, words] of [
      ['a short run', ['+4']],
      ['a run for new downs', []],
    ] as const) {
      match = startMatch();
      const { show } = match.scene as unknown as { show: FootballStage };
      WHISTLES[way]!();
      const written = new Set<string>();
      frames(() => {
        for (const { text } of show.labels) written.add(text);
        return match.ui.hud.calling;
      });
      expect([...written], way).toEqual(words);
      match.end();
    }
    match = startMatch({}, FAST);
  });
});

describe('the cards', () => {
  it('call the play they show, whichever page it is on', () => {
    match = startMatch({}, FAST);
    match.asked();
    const first = [...match.ui.hud.shown];
    expect(first).toHaveLength(3);
    match.choose('TOMBSTONE_PLUNGE');
    expect(match.scene.session.selectedOffensePlayId).toBe('TOMBSTONE_PLUNGE');
    expect(match.scene.mode).toBe('PRE_SNAP');
  });

  it('ask for a defence, and the other team waits for it', () => {
    match = startMatch({}, FAST);
    match.scene.session.possession = 'away';
    match.asked();
    wait(6);
    expect(match.scene.mode, 'nobody snaps while we choose').toBe('PICK');
    match.choose('LB_BLITZ_HEX');
    match.until(() => match.scene.mode === 'LIVE');
    expect(match.scene.session.possession).toBe('away');
    expect(match.scene.session.selectedDefensePlayId).toBe('LB_BLITZ_HEX');
  });

  it('are answered by our coach before the other team is fined for our waiting', () => {
    match = startMatch({}, FAST);
    match.scene.session.possession = 'away';
    match.asked();
    const { down, los } = match.scene.session;
    match.until(() => match.scene.mode === 'PRE_SNAP', undefined, 40);
    expect(match.scene.session).toMatchObject({ down, los });
    expect(match.scene.session.playClock).toBeGreaterThan(1);
  });

  it('decide between one point and two', () => {
    for (const [card, points] of [
      ['KICK', 7],
      ['CONVERSION', 8],
    ] as const) {
      match = startMatch({}, FAST);
      WHISTLES['a touchdown']!();
      match.until(() => Boolean(match.scene.patChoice) && match.ui.choosing);
      expect(match.ui.hud.shown).toEqual(['KICK', 'CONVERSION']);
      match.tap(card === 'KICK' ? 'A' : 'B');
      match.until(() => match.scene.mode === 'PICK' || match.scene.session.phase !== 'EXTRA_POINT');
      expect([6, points]).toContain(match.scene.session.score.home);
      match.end();
    }
    match = startMatch({}, FAST);
  });
});

describe('the snap', () => {
  it('comes as soon as everybody stands, also for who cannot wait', () => {
    match = startMatch({}, FAST);
    match.choose(RUN);
    expect(match.scene.mode).toBe('PRE_SNAP');
    match.tap('C');
    expect(match.scene.mode, 'they still run to the line').toBe('PRE_SNAP');
    expect(frames(() => match.scene.mode === 'LIVE') / 60).toBeLessThan(1.6);
  });
});

describe('the pause menu', () => {
  it('holds everything, also the other coach, and lets it go on', () => {
    match = startMatch({}, FAST);
    live();
    wait(0.3);
    match.tap('START');
    expect(match.ui.paused).toBe(true);
    const { liveElapsed } = match.scene;
    const { clock } = match.scene.session;
    wait(3);
    expect(match.scene.liveElapsed).toBe(liveElapsed);
    expect(match.scene.session.clock).toBe(clock);
    match.tap('START');
    wait(0.2);
    expect(match.scene.liveElapsed).toBeGreaterThan(liveElapsed);
  });

  it('starts the match again at once, and leads to new teams and out', () => {
    const [newTeams, leave, turn] = [vi.fn(), vi.fn(), vi.fn()];
    match = startMatch({}, { ...FAST, ways: { newTeams, leave, sound: { on: () => true, turn } } });
    const choose = (line: string): void => {
      match.tap('START');
      const { items } = match.ui.hud.menuState!;
      for (let i = 0; i < items.indexOf(line); i++) {
        match.push('down');
        match.frame();
        match.push();
        wait(0.1);
      }
      match.tap('A');
    };
    live();
    Object.assign(match.scene.session.score, { home: 21, away: 3 });
    choose('RESTART');
    expect(match.scene.session.score).toEqual({ home: 0, away: 0 });
    expect(match.scene.mode).toBe('PICK');
    match.asked();
    choose('SOUND: ON');
    expect(turn).toHaveBeenCalledTimes(1);
    choose('NEW TEAMS');
    expect(newTeams).toHaveBeenCalledTimes(1);
    choose('LEAVE');
    expect(leave).toHaveBeenCalledTimes(1);
  });
});

describe('thumbs', () => {
  it('have a stick and buttons while the players run, and the cards at all other times', () => {
    match = startMatch({}, { ...FAST, window: WINDOWS['on a sideways phone']! });
    const { pad } = match.ui.game;
    match.asked();
    expect(pad.on).toBe(false);
    live();
    match.frame();
    expect(pad.on).toBe(true);
    expect(Object.keys(pad.labels).length).toBeGreaterThan(0);
    carryTo(4);
    down();
    match.frame();
    expect(pad.on).toBe(false);
  });
});

describe('half time and the end', () => {
  it('show the numbers, name who gets the ball, and go on when the player wants', () => {
    match = startMatch({}, FAST);
    match.asked();
    Object.assign(match.scene.session, { quarter: 2, clock: 0.1, clockRunning: true });
    match.until(() => match.ui.covers);
    match.frame();
    expect(match.heard()).toMatch(/Half time/);
    wait(8);
    expect(match.ui.covers).toBe(true);
    match.tap('A');
    match.until(() => match.scene.mode === 'PICK');
    match.frame();
    expect(match.scene.session.quarter).toBe(3);
    expect(match.heard()).toMatch(/STIFFS BALL/);
  });

  it.each([
    [{ home: 7, away: 21 }, /Fester Valley Stiffs: winner/],
    [{ home: 24, away: 10 }, /Boneyard Reapers: winner/],
    // There is no overtime.
    [{ home: 14, away: 14 }, /Tie game/],
  ])('gives the final score and who won: %o', (score, said) => {
    match = startMatch({}, FAST);
    match.asked();
    Object.assign(match.scene.session, { quarter: 4, clock: 0.1, clockRunning: true, score });
    match.until(() => match.ui.covers);
    match.frame();
    expect(match.heard()).toMatch(/Final score/);
    expect(match.heard()).toMatch(said);
  });
});
