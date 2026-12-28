/**
 * Interface workshop: every screen of the interface kit with real teams, real plays and the real
 * input. Opens at the title and plays through to the result.
 *
 *   ?screen=title|teams|rival|arena|matchup|play|tricks|live|pause|banner|half|final|tie
 *   &kind=touchdown (which banner)  &home=reapers&away=ghouls&arena=ectoplasm-swamp  &seed=7
 *   &quarter=90 (seconds)
 *   &hands=pad:xbox (or keys, touch)  &at=2.5 (stand still at that second, 20 at the most)
 * Anything unknown means the usual. Keys 1 to 9 jump from screen to screen.
 */
import {
  InputManager,
  getArena,
  getFaction,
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
  trickIcon,
  type Banner,
  type BannerKind,
  type ResultState,
  type Screen,
} from '@monster-league/shared-core/ui16';
import { FieldPicture } from './fieldPicture';
import { LabMatch, type LabMatchOptions } from './labMatch';
import { SCREEN_NAMES, labOptions, type ScreenName } from './labOptions';

const options = labOptions(window.location.search);
const { seed, quarter: quarterSeconds } = options;
let home: FactionId = options.home;
let away: FactionId = options.away;
let arena: ArenaId = options.arena;

const root = document.getElementById('stage')!;
const input = new InputManager();
input.attach(window);
const art = new Art();
const field = new FieldPicture(root);
const host = new UiHost({ parent: root, input, art });
if (options.hands) host.devices.hands = { ...host.devices.hands, ...options.hands };

let name: ScreenName = 'title';
let match: LabMatch | null = null;

/** Open a screen; one that lies over a match shows that match's arena behind it. */
function show(label: ScreenName, screen: Screen, over: LabMatch | null = null): void {
  name = label;
  match = over;
  field.show(over?.arena ?? null);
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
  void field.prepare(arena, host.grid);
  show('matchup', new MatchUpScreen({ home, away, onDone: () => play(), onBack: pickArena }));
}

function newMatch(o: Partial<LabMatchOptions> = {}): LabMatch {
  const m: LabMatch = new LabMatch({
    home,
    away,
    arena,
    seed,
    quarterSeconds,
    pauseItems: [
      { label: 'RESTART', run: () => play() },
      { label: 'NEW TEAMS', run: pickTeams },
    ],
    onHalfTime: (state, go) =>
      result('half', state, SECOND_HALF, () => {
        show('play', m.hud, m);
        go();
      }),
    onFinal: (state) => result('final', state),
    ...o,
  });
  return m;
}

/** A new match on the page; `opening` false goes straight to the first play call. */
function play(opening = true): LabMatch {
  const m = newMatch();
  show('play', m.hud, m);
  m.start(opening);
  return m;
}

const SECOND_HALF: ResultState['prompts'] = [{ button: 'A', label: 'SECOND HALF' }];

function result(
  label: ScreenName,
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

/** For matches in which nobody presses anything: on to the second half. */
const goOn: LabMatchOptions['onHalfTime'] = (_, go) => go();

/** The score each banner speaks of; the bar above shows the same. */
const SCORES: Partial<Record<BannerKind, readonly [number, number]>> = {
  kickoff: [0, 0],
  touchdown: [20, 10],
  goal: [3, 2],
};
const scored = (kind: BannerKind): string =>
  `${teamLook(home).name} ${SCORES[kind]?.join(' - ') ?? ''}`;

const NEWS: Record<BannerKind, Banner> = {
  kickoff: { kind: 'kickoff', team: home, line: getArena(arena).name.toUpperCase() },
  touchdown: { kind: 'touchdown', team: home, line: scored('touchdown') },
  goal: { kind: 'goal', team: home, line: scored('goal') },
  firstDown: { kind: 'firstDown', team: home, line: '12 YARDS' },
  fumble: { kind: 'fumble', team: away, line: `${teamLook(away).nick} BALL` },
  casualty: {
    kind: 'casualty',
    team: away,
    line: getFaction(away).stars[1]!.name.toUpperCase(),
    skulls: { lost: 3, limit: 4 },
  },
  penalty: { kind: 'penalty', team: away, line: 'DELAY OF GAME: 5 YARDS' },
  trick: { kind: 'trick', team: home, line: 'GHOUL GAS', trick: trickIcon('GHOUL_GAS') },
};

const SCREENS: Record<ScreenName, () => void> = {
  title,
  teams: pickTeams,
  rival: () => {
    const screen = pickTeams();
    screen.input({ x: 0, y: 0, buttons: none(), pressed: { ...none(), A: true } }, 0);
    name = 'rival';
  },
  arena: pickArena,
  matchup: matchUp,
  play: () => void play(false),
  tricks: () => {
    const { hud } = play(false);
    hud.input({ x: 0, y: 1, buttons: none(), pressed: none() });
    name = 'tricks';
  },
  live: () => {
    play(false).hud.clear();
    name = 'live';
  },
  pause: () => {
    play(false).hud.pause(true);
    name = 'pause';
  },
  banner: () => {
    const { hud, session } = play(false);
    [session.score.home, session.score.away] = SCORES[options.kind] ?? [14, 10];
    hud.clear();
    hud.announce(NEWS[options.kind]);
    name = 'banner';
  },
  // the coaches play up to a result, so that its numbers are honest, and the match goes on from there
  half: () => newMatch().rush(),
  final: () => newMatch({ onHalfTime: goOn }).rush(),
  tie: () => {
    const onFinal = (state: ResultState): void => {
      const { score } = state.home;
      result('tie', { ...state, away: { ...state.away, score }, winner: null, tag: 'TIE GAME' });
    };
    newMatch({ onHalfTime: goOn, onFinal }).rush();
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
  arena: match?.arena ?? null,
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
  field.paint(host.grid);
}

async function begin(): Promise<void> {
  await art.load([...TITLE_ART, ...MENU_ART, ...HUD_ART]);
  await field.prepare(arena, host.grid);
  SCREENS[options.screen]();
  last = host.opened;
  if (options.at !== null) {
    // run up to that moment in even steps, then stand still
    const start = last;
    for (let f = 0; f < options.at * 30; f++) frame(start + (f * 1000) / 30);
    frame(start + options.at * 1000);
    ready = true;
    return;
  }
  window.addEventListener('keydown', (e) => {
    const jump = SCREEN_NAMES[Number(e.key) - 1];
    if (/^[1-9]$/.test(e.key) && jump) SCREENS[jump]();
  });
  const loop = (now: number): void => {
    frame(now);
    // from the first picture on a press counts
    ready = true;
    window.requestAnimationFrame(loop);
  };
  window.requestAnimationFrame(loop);
}

void begin();
