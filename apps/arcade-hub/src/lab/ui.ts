/**
 * Interface workshop: every screen of the interface kit with real teams, real plays and the real
 * input. Opens at the title and plays through to the result.
 *
 *   ?screen=title|teams|rival|arena|matchup|play|tricks|live|pause|half|final|tie|banner
 *   &kind=touchdown  &home=reapers&away=ghouls&arena=ectoplasm-swamp  &seed=7
 *   &hands=pad:xbox (or keys, touch)  &at=2.5 (stand still at that second)
 * Keys 1 to 9 jump from screen to screen.
 */
import {
  ARENAS,
  FACTIONS,
  InputManager,
  type ArenaId,
  type FactionId,
} from '@monster-league/shared-core';
import {
  Art,
  ArenaSelectScreen,
  HUD_ART,
  MENU_ART,
  MatchUpScreen,
  ResultScreen,
  TITLE_ART,
  TeamSelectScreen,
  TitleScreen,
  UiHost,
  teamLook,
  type Banner,
  type BannerKind,
  type Hands,
  type ResultState,
  type Screen,
} from '@monster-league/shared-core/ui16';
import { FieldPicture } from './fieldPicture';
import { LabMatch } from './labMatch';

const query = new URLSearchParams(window.location.search);
const known = <T extends string>(list: readonly T[], value: string | null, other: T): T =>
  list.find((x) => x === value) ?? other;

const teams = FACTIONS.map((f) => f.id);
let home: FactionId = known(teams, query.get('home'), 'reapers');
let away: FactionId = known(teams, query.get('away'), 'deadskins');
let arena: ArenaId = known(
  ARENAS.map((a) => a.id),
  query.get('arena'),
  'cursed-graveyard',
);
const seed = Number(query.get('seed') ?? 1993);

const root = document.getElementById('stage')!;
const input = new InputManager();
input.attach(window);
const art = new Art();
const field = new FieldPicture(root);
const host = new UiHost({ parent: root, input, art });
const hands = query.get('hands')?.split(':');
if (hands)
  host.devices.hands = {
    ...host.devices.hands,
    device: known(['keys', 'pad', 'touch'] as const, hands[0]!, 'keys'),
    brand: known(['xbox', 'playstation', 'nintendo', 'other'] as const, hands[1] ?? null, 'other'),
  } satisfies Hands;

let name = '';
let match: LabMatch | null = null;

function show(label: string, screen: Screen, overField = false): void {
  name = label;
  if (!overField) match = null;
  field.show(overField);
  host.show(screen);
}

function title(): void {
  show('title', new TitleScreen(pickTeams));
}

function pickTeams(): TeamSelectScreen {
  const screen = new TeamSelectScreen({
    home,
    away,
    onDone: (h, a) => {
      [home, away] = [h, a];
      pickArena();
    },
    onBack: title,
  });
  show('teams', screen);
  return screen;
}

function pickArena(): void {
  show(
    'arena',
    new ArenaSelectScreen({
      arena,
      onDone: (a) => {
        arena = a;
        matchUp();
      },
      onBack: pickTeams,
    }),
  );
}

function matchUp(): void {
  show('matchup', new MatchUpScreen({ home, away, onDone: () => play(), onBack: pickArena }));
}

function play(): LabMatch {
  const m = new LabMatch({
    home,
    away,
    seed,
    pauseItems: [
      { label: 'RESTART', run: () => play() },
      { label: 'NEW TEAMS', run: pickTeams },
    ],
    onHalfTime: (state, go) =>
      result('half', state, [{ button: 'A', label: 'SECOND HALF' }], () => {
        match = m;
        show('play', m.hud, true);
        go();
      }),
    onFinal: (state) => result('final', state),
  });
  match = m;
  show('play', m.hud, true);
  m.start();
  return m;
}

function result(
  label: string,
  state: ResultState,
  prompts?: ResultState['prompts'],
  onDone: () => void = () => play(),
): void {
  show(
    label,
    new ResultScreen({
      state: { ...state, prompts: prompts ?? state.prompts },
      onDone,
      onOther: prompts ? undefined : pickTeams,
    }),
  );
}

/** Play whole downs without anybody watching, so a result screen has honest numbers. */
function rushed(until: 'half' | 'final'): ResultState {
  let out: ResultState | null = null;
  const m = new LabMatch({
    home,
    away,
    seed,
    pauseItems: [],
    onHalfTime: (state, go) => (until === 'half' ? (out = state) : go()),
    onFinal: (state) => (out = state),
  });
  m.start();
  m.simulate(() => out !== null);
  return out ?? m.result('FINAL SCORE', 'WINNER');
}

/** The score each banner speaks of; the bar above shows the same. */
const SCORES: Partial<Record<BannerKind, readonly [number, number]>> = {
  touchdown: [20, 10],
  goal: [3, 2],
};
const scored = (kind: BannerKind): string =>
  `${teamLook(home).name} ${SCORES[kind]?.join(' - ') ?? ''}`;

const NEWS: Record<BannerKind, Banner> = {
  touchdown: { kind: 'touchdown', team: home, line: scored('touchdown') },
  goal: { kind: 'goal', team: home, line: scored('goal') },
  firstDown: { kind: 'firstDown', team: home, line: '12 YARDS' },
  fumble: { kind: 'fumble', team: away, line: `${teamLook(away).nick} BALL` },
  casualty: { kind: 'casualty', team: away, line: 'LURCH LOMBARDI', skulls: { lost: 3, limit: 4 } },
  penalty: { kind: 'penalty', team: away, line: 'DELAY OF GAME: 5 YARDS' },
};

const SCREENS: Record<string, () => void> = {
  title,
  teams: pickTeams,
  rival: () => {
    const screen = pickTeams();
    screen.input({ x: 0, y: 0, buttons: none(), pressed: { ...none(), A: true } }, 0);
    name = 'rival';
  },
  arena: pickArena,
  matchup: matchUp,
  play: () => void play(),
  tricks: () => {
    const m = play();
    m.hud.input({ x: 0, y: 1, buttons: none(), pressed: none() });
    name = 'tricks';
  },
  live: () => {
    play().hud.clear();
    name = 'live';
  },
  pause: () => {
    play().hud.pause(true);
    name = 'pause';
  },
  banner: () => {
    const kind = known(Object.keys(NEWS) as BannerKind[], query.get('kind'), 'touchdown');
    const { hud, session } = play();
    [session.score.home, session.score.away] = SCORES[kind] ?? [14, 10];
    hud.clear();
    hud.announce(NEWS[kind]);
    name = 'banner';
  },
  half: () => result('half', rushed('half'), [{ button: 'A', label: 'SECOND HALF' }], pickTeams),
  final: () => result('final', rushed('final')),
  tie: () => {
    const state = rushed('final');
    const score = state.home.score;
    result('tie', { ...state, away: { ...state.away, score }, winner: null, tag: 'TIE GAME' });
  },
};

function none(): Record<'A' | 'B' | 'C' | 'START', boolean> {
  return { A: false, B: false, C: false, START: false };
}

declare global {
  interface Window {
    /** Read-only view for browser tests. */
    __ui16?: () => object;
  }
}
window.__ui16 = () => ({
  screen: name,
  ready,
  grid: host.grid,
  hots: host.hots,
  cost: host.cost,
  device: host.devices.hands.device,
  choosing: match?.hud.choosing ?? false,
  paused: match?.hud.paused ?? false,
  phase: match?.session.phase ?? null,
  score: match ? { ...match.session.score } : null,
});

let ready = false;
let last = 0;
function frame(now: number): void {
  const dt = Math.min(0.1, (now - last) / 1000);
  last = now;
  match?.tick(dt);
  host.tick(now);
  field.fit(host.grid);
}

async function begin(): Promise<void> {
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
  (SCREENS[query.get('screen') ?? 'title'] ?? title)();
  window.addEventListener('keydown', (e) => {
    const n = Number(e.key);
    if (n >= 1 && n <= 9) Object.values(SCREENS)[n - 1]?.();
  });
  last = performance.now();
  const still = query.get('at');
  if (still !== null) {
    // run up to that moment in even steps, then stand still
    const start = last;
    for (let f = 0; f <= Number(still) * 60; f++) frame(start + (f * 1000) / 60);
    ready = true;
    return;
  }
  const loop = (now: number): void => {
    frame(now);
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
  ready = true;
}

void begin();
