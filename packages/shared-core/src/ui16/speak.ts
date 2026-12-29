/** The sentences behind each screen. Plain functions, so they are easy to test and to translate. */
import { ARENAS, getArena, getFaction, type ArenaId, type FactionId } from '../factions/index';
import { bannerWord, type Banner } from './banner';
import type { MatchUp } from './matchup';
import type { Direction } from './icons';
import type { PauseState } from './pause';
import { emptyWords, type PlayCallState, type PlayCard } from './playcall';
import type { Prompt } from './prompt';
import type { ResultState } from './result';
import type { BarState } from './scorebar';
import { teamsOf, type TeamSelectState } from './teamSelect';
import { buttonName, directionKey, type Hands } from './device';
import { teamLook, teamRatings } from './teams';
import type { TrickFace } from './trickCard';

/** Capitals are spelled out letter by letter by some voices: BONEYARD becomes Boneyard. */
export const spoken = (text: string): string =>
  text
    .toLowerCase()
    .replace(/(^|[\s('-])(\p{L})/gu, (_, a: string, b: string) => a + b.toUpperCase());

/** First letter large, the rest small: for whole sentences. */
const sentence = (text: string): string => {
  const low = text.toLowerCase();
  return low.charAt(0).toUpperCase() + low.slice(1);
};

export const teamName = (id: FactionId): string => spoken(teamLook(id).name);

const ORDER: Record<string, string> = {
  '1ST': 'first',
  '2ND': 'second',
  '3RD': 'third',
  '4TH': 'fourth',
  OT: 'overtime',
};

const scoreWords = (
  home: { team: FactionId; score: number },
  away: { team: FactionId; score: number },
): string => `${teamName(home.team)} ${home.score}, ${teamName(away.team)} ${away.score}.`;

/** "Boneyard Reapers 14, Fester Valley Stiffs 10. Second quarter, 1:47 left. Third and 6, Reapers have the ball." */
export function barWords(st: BarState, periodWord = 'quarter'): string {
  const score = scoreWords(st.home, st.away);
  const period = ORDER[st.period] ?? st.period;
  const time = `${period === 'overtime' ? 'Overtime' : `${sentence(period)} ${periodWord}`}, ${st.clock} left.`;
  if (!st.tab) return `${score} ${time}`;
  const tab = st.tab.replace(/^(1ST|2ND|3RD|4TH) & /, (_, d: string) => `${ORDER[d]!} and `);
  const ball = st.ball ? `, ${spoken(teamLook(st[st.ball].team).nick)} have the ball` : '';
  return `${score} ${time} ${sentence(tab)}${ball}.`;
}

/** As the plate below the score shows them. */
export function secondsLeft(seconds: number): string {
  const n = Math.max(0, Math.ceil(seconds));
  return `${n} ${n === 1 ? 'second' : 'seconds'}`;
}

function push(dir: Direction, hands: Hands): string {
  if (hands.device === 'touch') return 'Tap';
  if (hands.device === 'pad') return `Pad ${dir}`;
  const arrows: Record<string, string> = {
    '↑': 'Up arrow',
    '↓': 'Down arrow',
    '←': 'Left arrow',
    '→': 'Right arrow',
  };
  const { label } = directionKey(dir, hands);
  return arrows[label] ?? `${label} key`;
}

/**
 * "A key, D key: move. J key: choose. K key: back." Touch has no directions: you tap there. A prompt
 * may be for other hands than those of the screen, those of a second player.
 */
export function promptWords(prompts: readonly Prompt[], hands: Hands): string {
  const steer = (dirs: readonly Direction[], own: Hands): string =>
    own.device !== 'pad'
      ? dirs.map((d) => push(d, own)).join(', ')
      : dirs.length > 2
        ? 'Pad'
        : `Pad ${dirs.join(' or ')}`;
  return prompts
    .flatMap((p) => {
      const own = p.hands ?? hands;
      if (!p.button && own.device === 'touch') return [];
      const how = p.button ? buttonName(p.button, own) : steer(p.dirs ?? [], own);
      return [`${how}: ${p.label.toLowerCase()}.`];
    })
    .join(' ');
}

const choices = (list: readonly string[]): string => `Choices: ${list.join(', ')}.`;

/** The three choices with the button for each, then what the strip offers. */
export function playCallWords(st: PlayCallState, hands: Hands): string {
  const tricks = st.showing === 'tricks';
  const cards = st.cards.map((c, i) => {
    const about = c.trick ? aboutTrick(c.trick) : c.tag && `, ${c.tag.toLowerCase()}`;
    const coach = st.coach === i && !tricks ? ", the coach's pick" : '';
    return `${buttonName((['A', 'B', 'C'] as const)[i]!, hands)}: ${spoken(c.title)}${about}${coach}.`;
  });
  const title = !cards.length
    ? `${sentence(emptyWords(st))}.`
    : tricks
      ? 'Choose a dirty trick, each once a half.'
      : 'Call a play.';
  const out = [title, ...cards];
  if (tricks) out.push(`${push('up', hands)}: back to the plays.`);
  else if (st.tricksLeft !== null) {
    const set = st.tricksSet ? `, ${st.tricksSet} set for this play` : '';
    out.push(`${push('down', hands)}: dirty tricks, ${st.tricksLeft} left${set}.`);
  }
  if (st.more) out.push(`${push('right', hands)}: more ${tricks ? 'tricks' : 'plays'}.`);
  return out.join(' ');
}

const STATES = { free: '', set: ', set for this play', used: ', already used' } as const;
const aboutTrick = ({ state, blurb }: TrickFace): string =>
  `${STATES[state]}. ${blurb.replace(/\.$/, '')}`;

/** What became of the trick that was just pressed. */
export function trickWords({ title, trick }: PlayCard): string {
  const end = trick?.refused
    ? `refused: ${trick.refused.toLowerCase()}`
    : trick?.state === 'set'
      ? 'set for this play'
      : trick?.state === 'used'
        ? 'used'
        : 'taken back';
  return `${spoken(title)} is ${end}.`;
}

export function bannerWords(b: Banner): string {
  const line = b.line ? ` ${spoken(b.line)}.` : '';
  const lost = b.skulls ? ` ${b.skulls.lost} of ${b.skulls.limit} lost.` : '';
  return `${sentence(bannerWord(b))}${line}${lost}`;
}

const ratings = (id: FactionId): string =>
  teamRatings(id)
    .map((r) => `${r.label.toLowerCase()} ${r.value}`)
    .join(', ');

const POSITIONS: Readonly<Record<string, string>> = {
  QB: 'quarterback',
  RB: 'running back',
  WR: 'wide receiver',
  TE: 'tight end',
  DL: 'defensive lineman',
  LB: 'linebacker',
  DB: 'defensive back',
};

export function teamSelectWords(st: TeamSelectState): string {
  const what = st.step === 'home' ? 'Pick your team' : 'Pick a rival';
  const f = getFaction(st.team);
  const stars = f.stars.map((p) => `${POSITIONS[p.position] ?? p.position} ${p.name}`).join(', ');
  const field = getArena(f.homeArena).name;
  return `${what}: ${teamName(st.team)}, ${f.species}. Out of 10: ${ratings(st.team)}. Stars: ${stars}. Home field: ${field}.`;
}

export function teamSelectActions(
  st: TeamSelectState,
  prompts: readonly Prompt[],
  hands: Hands,
): string {
  const you = st.taken ? `You are ${teamName(st.taken)}. ` : '';
  const free = teamsOf(st)
    .filter((id) => id !== st.taken)
    .map(teamName);
  return `${you}${choices(free)} ${promptWords(prompts, hands)}`;
}

export function arenaWords(id: ArenaId): string {
  const a = getArena(id);
  return `Pick the arena: ${a.name}. ${a.description} Watch out for: ${a.hazards.join(', ').toLowerCase()}.`;
}

export const arenaActions = (prompts: readonly Prompt[], hands: Hands): string =>
  `${choices(ARENAS.map((a) => a.name))} ${promptWords(prompts, hands)}`;

export const matchUpWords = (m: MatchUp): string =>
  `${teamName(m.home)} against ${teamName(m.away)}. ${spoken(teamLook(m.home).nick)}: ${ratings(m.home)}. ${spoken(teamLook(m.away).nick)}: ${ratings(m.away)}.`;

export const pauseWords = (st: PauseState): string =>
  `Time out. ${sentence(st.items[st.picked]!)}, ${st.picked + 1} of ${st.items.length}.`;

export function pauseActions(st: PauseState, prompts: readonly Prompt[], hands: Hands): string {
  const list = choices(st.items.map((i) => i.toLowerCase()));
  const hints = promptWords(st.hints, hands);
  return `${list} ${promptWords(prompts, hands)}${hints && ` In the match: ${hints}`}`;
}

export function resultWords(st: ResultState): string {
  const end = st.winner
    ? ` ${teamName(st[st.winner].team)}: ${st.tag.toLowerCase()}.`
    : ` ${sentence(st.tag)}.`;
  const number = (n: number): string => (n < 0 ? `minus ${-n}` : `${n}`);
  const rows = st.rows.map((r) => ` ${sentence(r.label)}: ${number(r.home)} to ${number(r.away)}.`);
  return `${sentence(st.title)}. ${scoreWords(st.home, st.away)}${end}${rows.join('')}`;
}
