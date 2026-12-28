/** Every screen of the kit with the longest texts of the game, for the tests that look at all of them. */
import { ARENAS } from '../factions/index';
import { drawArenaSelect } from './arenaSelect';
import { bannerTime, drawBanner, type Banner } from './banner';
import type { Chalk } from './chalk';
import { ink } from './colors';
import { drawMatchUp } from './matchup';
import { drawPause, type PauseState } from './pause';
import { drawPlayCall, type PlayCallState } from './playcall';
import { drawResult, type ResultState } from './result';
import { drawScoreBar, type BarState } from './scorebar';
import type { Rect } from './surface';
import { teamRatings } from './teams';
import { drawTeamSelect } from './teamSelect';
import { drawTitleScreen } from './titleScreen';
import type { Hot, Ui } from './ui';

/** The longest names in the playbook, and the longest sentences about dirty tricks. */
export const PLAYS = ['DEEP CROSSING COFFIN', 'FLEA-FLICKER FRIGHT', 'BOOTLEG BANSHEE'];
export const STOPS = ['LINEBACKER HEX BLITZ', 'BANSHEE MAN-EATER', 'TOMBSTONE PLUNGE'];
export const TRICKS = ['PUMPKIN BOMB PASS', 'BAT-WING JET BOOST', 'HEX OF CONFUSION'];
export const BLURBS = [
  'Toxic cloud stuns and poisons tacklers (Button B).',
  "RB gets 3 jack-o'-lantern grenades (Button B).",
  'Hunt the Necro-Ref; slay him and the Demon Ref flags you.',
];
/** The longest thing the rules say to a trick. */
const REFUSAL = 'THE DEMON REF CANNOT BE BOUGHT';
const chalk: Chalk = {
  attack: true,
  ours: [
    { x: 0, y: -2 },
    { x: 20, y: 0 },
  ],
  theirs: null,
  routes: [
    {
      points: [
        { x: 20, y: 0 },
        { x: 20, y: 9 },
        { x: 8, y: 14 },
      ],
      color: ink('461'),
      head: true,
    },
  ],
};
/** At rest, but its drawings are not finished: nothing comes from the store of finished cards. */
export const CALL: PlayCallState = {
  cards: PLAYS.map((title, i) => ({ title, tag: i ? 'SHORT' : 'DEEP', chalk })),
  gold: 1,
  showing: 'plays',
  more: true,
  tricksLeft: 6,
  playClock: 25,
  since: 0.6,
  open: 9,
};
export const TRICK_PAGE: PlayCallState = {
  ...CALL,
  showing: 'tricks',
  cards: TRICKS.map((title, icon) => ({
    title,
    tag: '',
    trick: { icon, blurb: BLURBS[icon]!, state: (['free', 'used', 'set'] as const)[icon]! },
  })),
};
export const BAR: BarState = {
  home: { team: 'reapers', score: 42 },
  away: { team: 'nightstalkers', score: 38 },
  ball: 'away',
  period: '4TH',
  clock: '12:47',
  tab: '4TH & INCHES',
};
const ROWS = ['TOTAL YARDS', 'RUSHING', 'PASSING', 'FIRST DOWNS', 'TURNOVERS', 'CASUALTIES'].map(
  (label, i) => ({ label, home: 312, away: 9, best: 'high' as const, skull: i === 5 }),
);
export const RESULTS: readonly ResultState[] = (
  [
    ['home', 'LAST ONES STANDING'],
    ['away', 'WINNER'],
    [null, 'TIE GAME'],
  ] as const
).map(([winner, tag]) => ({
  title: 'FINAL SCORE',
  home: { team: 'nightstalkers', score: 24 },
  away: { team: 'deadskins', score: winner ? 17 : 24 },
  rows: ROWS,
  winner,
  tag,
}));
/** A game that counts nothing else. */
export const SCORE_ONLY: ResultState = { ...RESULTS[0]!, rows: [] };
export const PAUSE: PauseState = {
  items: ['RESUME', 'RESTART', 'NEW TEAMS', 'QUIT'],
  picked: 1,
  hints: [
    { dirs: ['up', 'left', 'down', 'right'], label: 'STEER' },
    { button: 'A', label: 'DIVE TACKLE' },
    { button: 'B', label: 'SWITCH' },
  ],
};
/** More lines and longer ones than any menu of today. */
export const PAUSE_LONG: PauseState = {
  items: ['RESUME', 'RESTART MATCH', 'NEW TEAMS', 'SOUND OFF', 'CONTROLS', 'ARCADE HUB'],
  picked: 1,
  hints: [
    { dirs: ['up', 'left', 'down', 'right'], label: 'RUN' },
    { button: 'A', label: 'DIVE TACKLE' },
    { button: 'B', label: 'USE TRICK' },
    { button: 'C', label: 'CHECK & TURBO' },
  ],
};
/** The longest line of each kind that the rules of both sports can bring. */
export const BANNERS: readonly Banner[] = [
  { kind: 'kickoff', team: 'deadskins', line: 'BRIMSTONE HELLFIRE PIT' },
  { kind: 'touchdown', team: 'nightstalkers', line: 'TRANSYLVANIA NIGHTSTALKERS 48 - 48' },
  { kind: 'goal', team: 'reapers', words: 'FIELD GOAL!', line: 'FESTER VALLEY STIFFS 21 - 20' },
  { kind: 'fumble', team: 'ghouls', words: 'INTERCEPTED!', line: 'NIGHTSTALKERS BALL' },
  { kind: 'firstDown', team: 'ghouls', line: '12 YARDS' },
  {
    kind: 'casualty',
    team: 'reapers',
    line: 'GRISTLE GUNDERSON',
    skulls: { lost: 3, limit: 4 },
  },
  {
    kind: 'casualty',
    team: 'reapers',
    line: 'COUNT CUTBACK & NOSFERATU NED',
    skulls: { lost: 4, limit: 4 },
  },
  // hockey counts to six
  { kind: 'casualty', team: 'ghouls', line: 'NIGHTSTALKERS', skulls: { lost: 5, limit: 6 } },
  { kind: 'penalty', team: 'reapers', line: 'BREATHING ON THE ZOMBIE: 4.5 YARDS' },
  { kind: 'trick', team: 'ghouls', line: 'BAT-WING JET BOOST', trick: 2 },
  { kind: 'trick', team: 'reapers', words: 'REFUSED!', line: `BRIBE REF: ${REFUSAL}`, trick: 7 },
  {
    kind: 'trick',
    team: 'ghouls',
    words: 'FIZZLED!',
    line: 'BAT-WING JET BOOST: NOT ON THIS PLAY',
    trick: 2,
  },
];

export const bannerName = (b: Banner): string => `banner ${b.kind} ${b.words ?? ''} ${b.line}`;

export interface Sample {
  name: string;
  /** Draws the screen `t` seconds after it opened. */
  draw: (ui: Ui, t: number) => readonly Hot[];
  /**
   * The words nobody can do without: names, numbers, choices and buttons. Small windows may leave
   * out pictures and explanations, never these.
   */
  must: readonly string[];
}

const plain =
  (draw: (ui: Ui) => Rect | boolean): Sample['draw'] =>
  (ui) => {
    draw(ui);
    return [];
  };
const call =
  (st: PlayCallState): Sample['draw'] =>
  (ui, t) =>
    drawPlayCall(ui, { ...st, open: t, since: Math.min(st.since, t) });
const NUMBERS = ROWS.map((r) => `${r.label} ${r.home} ${r.away}`);

export const SAMPLES: readonly Sample[] = [
  {
    name: 'score bar',
    draw: plain((ui) => drawScoreBar(ui, BAR)),
    must: ['42', '38', '4TH', '12:47', '4TH & INCHES'],
  },
  {
    name: 'score bar at the goal line',
    draw: plain((ui) => drawScoreBar(ui, { ...BAR, tab: '1ST & GOAL' })),
    must: ['42', '38', '4TH', '12:47', '1ST & GOAL'],
  },
  {
    name: 'score bar of a power play',
    draw: plain((ui) => drawScoreBar(ui, { ...BAR, ball: null, tab: 'POWER PLAY' })),
    must: ['42', '38', '4TH', '12:47', 'PLAY'],
  },
  {
    name: 'play call',
    draw: (ui, t) => {
      drawScoreBar(ui, BAR);
      return call(CALL)(ui, t);
    },
    must: [...PLAYS, 'DEEP', 'SHORT', 'TRICKS 6', 'MORE', ':25'],
  },
  {
    name: 'kicks',
    draw: call({
      ...CALL,
      cards: ['PUNT', 'FIELD GOAL'].map((kick) => ({ title: kick, tag: kick, chalk })),
    }),
    must: ['PUNT', 'FIELD GOAL', 'TRICKS 6'],
  },
  {
    name: 'defence',
    draw: call({ ...CALL, cards: STOPS.map((title) => ({ title, tag: 'STOP RUN', chalk })) }),
    must: [...STOPS, 'STOP RUN'],
  },
  {
    name: 'dirty tricks',
    draw: call(TRICK_PAGE),
    must: [...TRICKS, 'USED', 'SET', 'PLAYS', 'MORE'],
  },
  {
    name: 'a dirty trick refused',
    draw: call({
      ...TRICK_PAGE,
      cards: TRICK_PAGE.cards.map((c, i) =>
        i === 0 ? { ...c, trick: { ...c.trick!, refused: REFUSAL } } : c,
      ),
    }),
    must: [...TRICKS, 'NO!', 'USED', 'SET'],
  },
  {
    name: 'two tricks set',
    draw: call({ ...CALL, tricksSet: 2 }),
    must: [...PLAYS, '2 SET', 'MORE'],
  },
  {
    name: 'no plays',
    draw: call({ ...CALL, cards: [], gold: null, more: false }),
    must: ['NO PLAY TO CALL', 'TRICKS 6'],
  },
  ...BANNERS.map((b): Sample => ({
    name: bannerName(b),
    // it holds its place until it leaves
    draw: (ui, t) => {
      drawBanner(ui, b, Math.min(t, bannerTime(b.kind) - 0.3));
      return [];
    },
    must: [b.line!, ...(b.words ? [b.words] : [])],
  })),
  { name: 'title', draw: drawTitleScreen, must: ['START'] },
  ...(['home', 'away'] as const).map((step): Sample => ({
    name: `team select, ${step}`,
    draw: (ui, t) => {
      const taken = step === 'away' ? 'reapers' : null;
      return drawTeamSelect(ui, { step, team: 'nightstalkers', taken, moved: t }, t);
    },
    must: [
      step === 'home' ? 'PICK YOUR TEAM' : 'PICK A RIVAL YOU',
      'TRANSYLVANIA NIGHTSTALKERS',
      ...teamRatings('nightstalkers').map((r) => r.label),
      'CHOOSE BACK',
    ],
  })),
  ...ARENAS.map((a): Sample => ({
    name: `arena ${a.id}`,
    draw: (ui) => drawArenaSelect(ui, a.id),
    must: ['PICK THE ARENA', ...ARENAS.map((x) => x.name.toUpperCase()), 'CHOOSE BACK'],
  })),
  {
    name: 'match-up',
    draw: (ui, t) => drawMatchUp(ui, { home: 'deadskins', away: 'nightstalkers' }, t),
    must: [
      'FESTER VALLEY STIFFS TRANSYLVANIA NIGHTSTALKERS',
      ...teamRatings('ghouls')
        .slice(0, 3)
        .map((r) => r.label),
      'KICK OFF BACK',
    ],
  },
  ...[...RESULTS, SCORE_ONLY].map((st): Sample => ({
    name: `result, ${st.rows.length ? st.tag : 'only the score'}`,
    draw: (ui, t) => drawResult(ui, st, t),
    must: [
      `FINAL SCORE ${st.home.score} ${st.away.score} ${st.tag}`,
      ...(st.winner ? [st.winner === 'home' ? 'NIGHTSTALKERS' : 'STIFFS'] : []),
      ...(st.rows.length ? NUMBERS : []),
      'REMATCH NEW TEAMS',
    ],
  })),
  {
    name: 'pause',
    draw: (ui, t) => drawPause(ui, PAUSE, t),
    must: ['TIME OUT', ...PAUSE.items, 'CHOOSE RESUME'],
  },
  {
    name: 'pause with a long list',
    draw: (ui, t) => drawPause(ui, PAUSE_LONG, t),
    must: [...PAUSE_LONG.items, 'CHOOSE RESUME'],
  },
  {
    name: 'pause with one line',
    draw: (ui, t) => drawPause(ui, { items: ['RESUME'], picked: 0, hints: [] }, t),
    must: ['TIME OUT', 'RESUME', 'CHOOSE RESUME'],
  },
];
