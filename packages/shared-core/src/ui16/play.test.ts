import { beforeAll, beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import { InputManager, emptySnapshot, type InputSnapshot } from '../input/InputManager';
import type { Art } from './art';
import { trickChoices, type Choice } from './cards';
import { DeviceWatch, badgeFor, buttonName, directionKey, padBrand } from './device';
import { UiHost, type Screen } from './host';
import { HUD_ART, MatchHud, type PlayCall } from './hud';
import { ArenaSelectScreen, MENU_ART, ResultScreen, TeamSelectScreen } from './menus';
import { clockText, downText, periodName, type BarState } from './scorebar';
import { barWords, bannerWords, resultWords } from './speak';
import { Steps } from './steps';
import { TitleScreen } from './titleScreen';
import { KEYS, TOUCH, testArt, uiFor } from './testKit';
import type { Ui } from './ui';

let art: Art;
beforeAll(async () => {
  art = testArt();
  await art.load([...MENU_ART, ...HUD_ART]);
});

const press = (...names: (keyof InputSnapshot['pressed'])[]): InputSnapshot => {
  const s = emptySnapshot();
  for (const n of names) s.pressed[n] = true;
  return s;
};
const push = (x: number, y: number): InputSnapshot => ({ ...emptySnapshot(), x, y });

const BAR: BarState = {
  home: { team: 'reapers', score: 14 },
  away: { team: 'deadskins', score: 10 },
  ball: 'home',
  period: '2ND',
  clock: '1:47',
  tab: '3RD & 6',
};

describe('buttons follow the device', () => {
  const words = (hands: typeof KEYS): string[] =>
    (['A', 'B', 'C', 'START'] as const).map((b) => badgeFor(b, hands).label);

  it('names keys, pad buttons and touch', () => {
    expect(words(KEYS)).toEqual(['J', 'K', 'L', 'P']);
    expect(words({ ...KEYS, player: 1 })).toEqual(['Z', 'X', 'C', 'ENTER']);
    expect(words({ ...KEYS, device: 'pad', brand: 'xbox' })).toEqual(['A', 'B', 'X', 'START']);
    expect(words({ ...KEYS, device: 'pad', brand: 'nintendo' })).toEqual(['B', 'A', 'Y', 'START']);
    expect(words(TOUCH)).toEqual(['A', 'B', 'C', 'START']);
    expect(badgeFor('A', { ...KEYS, device: 'pad', brand: 'playstation' }).sign).toBe('cross');
    expect(buttonName('C', KEYS)).toBe('L key');
    expect(buttonName('A', TOUCH)).toBe('Tap A');
    expect(directionKey('right', 1).label).toBe('→');
  });

  it('knows a pad by its id', () => {
    expect(padBrand('Xbox 360 Controller (XInput STANDARD GAMEPAD)')).toBe('xbox');
    expect(padBrand('DualSense Wireless Controller (Vendor: 054c Product: 0ce6)')).toBe(
      'playstation',
    );
    expect(padBrand('Pro Controller (Vendor: 057e Product: 2009)')).toBe('nintendo');
    expect(padBrand('Generic USB Joystick')).toBe('other');
  });

  it('switches with the last press', () => {
    const watch = new DeviceWatch();
    const changed = vi.fn();
    watch.onChange = changed;
    watch.attach(window);
    const touch = new Event('pointerdown') as Event & { pointerType: string };
    touch.pointerType = 'touch';
    window.dispatchEvent(touch);
    expect(watch.hands.device).toBe('touch');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyQ' }));
    expect(watch.hands.device, 'a key the game does not use').toBe('touch');
    window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyJ' }));
    expect(watch.hands.device).toBe('keys');
    const pad = {
      id: 'Xbox pad',
      buttons: Array.from({ length: 16 }, () => ({ pressed: false })),
      axes: [0, 0],
    };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
    watch.sample();
    expect(watch.hands.device, 'a pad lying on the table').toBe('keys');
    pad.buttons[0]!.pressed = true;
    watch.sample();
    expect(watch.hands).toMatchObject({ device: 'pad', brand: 'xbox' });
    expect(changed).toHaveBeenCalledTimes(3);
    watch.detach();
    Reflect.deleteProperty(navigator, 'getGamepads');
  });
});

describe('Steps', () => {
  it('steps at once, waits, then repeats while held', () => {
    const s = new Steps();
    const got: (string | null)[] = [];
    for (let f = 0; f < 60; f++) got.push(s.next({ x: 1, y: 0 }, f / 60));
    expect(got[0]).toBe('right');
    expect(got.slice(1, 21).every((d) => d === null)).toBe(true);
    expect(got.filter(Boolean).length).toBeGreaterThanOrEqual(5);
    expect(s.next({ x: 0, y: 0 }, 1.1)).toBeNull();
    expect(s.next({ x: 0.2, y: -0.9 }, 1.2)).toBe('up');
  });
});

describe('over the match', () => {
  const plays: Choice[] = Array.from({ length: 9 }, (_, i) => ({
    id: `play${i}`,
    card: { title: `PLAY ${i}`, tag: 'RUN' },
  }));
  let used: Set<string>;
  let call: PlayCall & { onPlay: Mock<PlayCall['onPlay']>; onTrick: Mock<PlayCall['onTrick']> };
  let hud: MatchHud;
  let ui: Ui;
  let onPause: Mock<(paused: boolean) => void>;
  const restart = vi.fn<() => void>();

  /** Run the picture for a while; returns what can be touched at the end. */
  const run = (seconds: number): string[] => {
    let hots: string[] = [];
    for (let f = 0; f < seconds * 60; f++) hots = hud.draw(ui, 0, 1 / 60).map((h) => h.id);
    return hots;
  };

  beforeEach(() => {
    used = new Set();
    const kinds = ['PUMPKIN_BOMB_PASS', 'DYNAMITE_PITCH', 'GHOUL_GAS', 'BRIBE_REF'];
    call = {
      plays,
      tricks: () =>
        trickChoices(
          kinds.map((kind) => ({ kind, name: kind, blurb: 'Boom.' })),
          (k) => used.has(k),
        ),
      coach: 'play4',
      tricksLeft: () => kinds.length - used.size,
      playClock: () => 18,
      onPlay: vi.fn<PlayCall['onPlay']>(),
      onTrick: vi.fn<PlayCall['onTrick']>((id) => {
        used.add(id);
        return true;
      }),
    };
    onPause = vi.fn<(paused: boolean) => void>();
    hud = new MatchHud({
      bar: () => BAR,
      onPause,
      pauseItems: [{ label: 'RESTART', run: restart }],
    });
    ui = uiFor([1366, 768, 1], art);
  });

  it('leaves only the score bar during a play', () => {
    hud.callPlay(call);
    expect(run(1)).toEqual(expect.arrayContaining(['A', 'B', 'C', 'START']));
    hud.clear();
    expect(run(0.1)).toEqual(['START']);
    ui.s.clear();
    run(0.1);
    const lowest = ui.s.data.reduce((at, c, i) => (c === 0 ? at : i), 0);
    expect(Math.floor(lowest / ui.w)).toBeLessThan(32);
  });

  it('opens on the page with the tip of the coach and calls a play once', () => {
    hud.callPlay(call);
    run(1);
    expect(hud.words(ui)).toContain("K key: Play 4, run, the coach's pick");
    hud.input(press('B'));
    hud.input(press('B'));
    expect(call.onPlay).toHaveBeenCalledExactlyOnceWith('play4');
    expect(hud.choosing).toBe(false);
    run(0.6);
    expect(run(0.1)).toEqual(['START']);
  });

  it('turns pages both ways and round the end', () => {
    hud.callPlay(call);
    hud.input(push(1, 0));
    hud.input(press('A'));
    expect(call.onPlay).toHaveBeenLastCalledWith('play6');
    hud.callPlay({ ...call, coach: 'play8' });
    hud.input(emptySnapshot());
    hud.input(push(1, 0));
    hud.input(press('C'));
    expect(call.onPlay).toHaveBeenLastCalledWith('play2');
  });

  it('spends a dirty trick, shows it as used and returns to the plays', () => {
    hud.callPlay(call);
    hud.input(push(0, 1));
    expect(hud.words(ui)).toMatch(/^Choose a dirty trick\. J key: Pumpkin_bomb_pass\. Boom/i);
    hud.input(press('A'));
    expect(call.onTrick).toHaveBeenCalledExactlyOnceWith('PUMPKIN_BOMB_PASS');
    run(0.6);
    expect(hud.words(ui)).toMatch(/^Call a play/);
    expect(hud.words(ui)).toContain('3 left');
    hud.input(emptySnapshot());
    hud.input(push(0, 1));
    hud.input(press('A'));
    expect(call.onTrick, 'the used one').toHaveBeenCalledTimes(1);
    expect(call.onPlay).not.toHaveBeenCalled();
  });

  it('shows banners one after the other and tells when each has left', () => {
    const order: string[] = [];
    hud.announce(
      {
        kind: 'casualty',
        team: 'deadskins',
        line: 'LURCH LOMBARDI',
        skulls: { lost: 2, limit: 4 },
      },
      () => order.push('casualty'),
    );
    hud.announce({ kind: 'touchdown', team: 'reapers', line: 'BONEYARD REAPERS 20 - 10' }, () =>
      order.push('touchdown'),
    );
    run(0.5);
    expect(hud.words(ui)).toBe('Casualty! Lurch Lombardi. 2 of 4 lost.');
    expect(hud.urgent).toBe(true);
    run(2);
    expect(order).toEqual(['casualty']);
    expect(hud.words(ui)).toBe('Touchdown! Boneyard Reapers 20 - 10.');
    run(3);
    expect(order).toEqual(['casualty', 'touchdown']);
    expect(hud.words(ui)).toBe('');
  });

  it('pauses with Start, stops the banner meanwhile and resumes', () => {
    const done = vi.fn();
    hud.announce({ kind: 'firstDown', team: 'reapers' }, done);
    run(0.2);
    hud.input(press('START'));
    expect(onPause).toHaveBeenLastCalledWith(true);
    run(5);
    expect(done).not.toHaveBeenCalled();
    expect(hud.words(ui)).toBe('Time out. Resume, 1 of 2.');
    hud.input(push(0, 1));
    expect(hud.words(ui)).toBe('Time out. Restart, 2 of 2.');
    hud.input(press('A'));
    expect(restart).toHaveBeenCalledTimes(1);
    expect(onPause).toHaveBeenLastCalledWith(false);
    run(2);
    expect(done).toHaveBeenCalledTimes(1);
  });
});

describe('the title', () => {
  it('starts with Start or A and says which button that is', () => {
    const start = vi.fn<() => void>();
    const screen = new TitleScreen(start);
    screen.input(press('B'));
    expect(start).not.toHaveBeenCalled();
    screen.input(press('START'));
    screen.input(press('A'));
    expect(start).toHaveBeenCalledTimes(2);
    screen.draw(uiFor([1366, 768, 1], art), 1);
    expect(screen.words()).toBe('Monster League. Press P key to start.');
    screen.draw(uiFor([390, 844, 3], art, TOUCH), 1);
    expect(screen.words()).toBe('Monster League. Touch to start.');
  });
});

describe('choosing teams', () => {
  it('never lets a team play itself, and goes back one step at a time', () => {
    const onDone = vi.fn();
    const onBack = vi.fn();
    const s = new TeamSelectScreen({ home: 'reapers', away: 'reapers', onDone, onBack });
    s.input(press('A'), 0);
    expect(s.state).toMatchObject({ step: 'away', team: 'deadskins', taken: 'reapers' });
    const seen = new Set<string>();
    for (let i = 0; i < 8; i++) {
      seen.add(s.state.team);
      s.input(push(1, 0), i);
      s.input(push(0, 0), i + 0.5);
    }
    expect([...seen].sort()).toEqual(['deadskins', 'ghouls', 'nightstalkers']);
    s.tap('team:reapers');
    expect(s.state.team).not.toBe('reapers');
    s.input(press('B'), 20);
    expect(s.state).toMatchObject({ step: 'home', team: 'reapers' });
    s.input(press('B'), 21);
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows a team on the first touch and takes it on the second', () => {
    const onDone = vi.fn();
    const s = new TeamSelectScreen({ onDone });
    s.tap('team:ghouls');
    expect(s.state).toMatchObject({ step: 'home', team: 'ghouls' });
    s.tap('team:ghouls');
    s.tap('team:nightstalkers');
    s.tap('team:nightstalkers');
    expect(onDone).toHaveBeenCalledExactlyOnceWith('ghouls', 'nightstalkers');
    expect(s.words()).toContain('Transylvania Nightstalkers, Vampires');
  });

  it('chooses the arena with either direction', () => {
    const onDone = vi.fn();
    const s = new ArenaSelectScreen({ onDone });
    s.input(push(0, 1), 0);
    s.input(push(1, 0), 1);
    s.input(press('A'), 2);
    expect(onDone).toHaveBeenCalledExactlyOnceWith('ectoplasm-swamp');
  });
});

describe('words', () => {
  it('tells the score and the situation', () => {
    expect(barWords(BAR)).toBe(
      'Boneyard Reapers 14, Fester Valley Stiffs 10. Second quarter, 1:47 left. Third and 6, Reapers have the ball.',
    );
    expect(barWords({ ...BAR, tab: undefined, period: '1ST' }, 'period')).toContain(
      'First period, 1:47 left.',
    );
    expect(bannerWords({ kind: 'goal', team: 'ghouls', words: 'FIELD GOAL!' })).toBe('Field goal!');
  });

  it('writes clock, downs and periods like television', () => {
    expect([clockText(107), clockText(59.2), clockText(0), clockText(-3)]).toEqual([
      '1:47',
      '1:00',
      '0:00',
      '0:00',
    ]);
    expect([downText(3, 6, 40), downText(4, 0.4, 40), downText(1, 8, 92)]).toEqual([
      '3RD & 6',
      '4TH & INCHES',
      '1ST & GOAL',
    ]);
    expect([periodName(1), periodName(4), periodName(5), periodName(4, 3)]).toEqual([
      '1ST',
      '4TH',
      'OT',
      'OT',
    ]);
  });

  it('reads out the result at once', () => {
    const state = {
      title: 'FINAL SCORE',
      home: { team: 'reapers', score: 24 },
      away: { team: 'deadskins', score: 17 },
      winner: 'home',
      tag: 'WINNER',
      rows: [{ label: 'TOTAL YARDS', home: 312, away: 204 }],
    } as const;
    expect(resultWords(state)).toBe(
      'Final score. Boneyard Reapers 24, Fester Valley Stiffs 17. Boneyard Reapers: winner. Total yards: 312 to 204.',
    );
    const onDone = vi.fn();
    const screen = new ResultScreen({ state, onDone });
    expect(screen.urgent).toBe(true);
    screen.input(press('A'), 0.1);
    expect(onDone, 'a button still down from the last play').not.toHaveBeenCalled();
    screen.input(press('A'), 1);
    expect(onDone).toHaveBeenCalledTimes(1);
  });
});

describe('on the page', () => {
  const setup = (screen: Screen, poll?: boolean) => {
    const input = new InputManager();
    const parent = document.createElement('div');
    document.body.append(parent);
    const host = new UiHost({ parent, input, art, poll });
    host.show(screen);
    return { host, input, parent, now: performance.now() };
  };
  const point = (type: string, x: number, y: number, id = 1): Event =>
    Object.assign(new Event(type, { cancelable: true, bubbles: true }), {
      clientX: x,
      clientY: y,
      pointerId: id,
      button: 0,
      pointerType: 'touch',
    });

  it('fills the window without taking space on the page', () => {
    const { host, parent } = setup({ draw: () => [] });
    expect(host.canvas.style.position).toBe('fixed');
    expect(parseFloat(host.canvas.style.width)).toBeGreaterThanOrEqual(window.innerWidth);
    expect(host.canvas.getAttribute('aria-hidden')).toBe('true');
    expect(host.live.root.style.position).toBe('absolute');
    host.destroy();
    expect(parent.childElementCount).toBe(0);
  });

  it('turns a touch into a real button press, held until the finger lifts', () => {
    const seen: InputSnapshot[] = [];
    const { host, now } = setup({
      draw: () => [{ id: 'A', box: { x: 0, y: 0, w: 60, h: 60 } }],
      input: (s) => void seen.push(s),
    });
    host.tick(now + 16);
    host.canvas.dispatchEvent(point('pointerdown', 20, 20));
    host.tick(now + 32);
    host.tick(now + 48);
    host.canvas.dispatchEvent(point('pointerup', 20, 20));
    host.tick(now + 64);
    expect(seen.map((s) => s.pressed.A)).toEqual([false, true, false, false]);
    expect(seen.map((s) => s.buttons.A)).toEqual([false, true, true, false]);
    host.destroy();
  });

  it('hands other touches to the screen and says its words', () => {
    const tap = vi.fn();
    const { host, now } = setup({
      draw: () => [{ id: 'team:ghouls', box: { x: 0, y: 0, w: 60, h: 60 } }],
      tap,
      words: () => 'Pick your team',
      facts: () => 'Reapers 7, Ghouls 3.',
    });
    host.tick(now + 16);
    host.canvas.dispatchEvent(point('pointerdown', 5, 5));
    expect(tap).toHaveBeenCalledExactlyOnceWith('team:ghouls');
    expect(host.live.root.querySelector('[role="status"]')!.textContent).toBe('Pick your team');
    const score = host.live.root.querySelector('[data-testid="ui16-score"]')!;
    expect(score.textContent).toBe('Reapers 7, Ghouls 3.');
    expect(score.closest('[aria-live]'), 'the clock must not be read out every second').toBeNull();
    host.destroy();
  });

  it('leaves the input alone when the game polls it itself', () => {
    const got = vi.fn();
    const { host, input, now } = setup({ draw: () => [], input: got }, false);
    input.setTouch(0, 'A', true);
    host.tick(now + 16);
    expect(got).not.toHaveBeenCalled();
    const snap = input.poll(0);
    expect(snap.pressed.A).toBe(true);
    host.feed(snap);
    expect(got).toHaveBeenCalledExactlyOnceWith(snap, expect.any(Number));
    host.destroy();
  });
});
