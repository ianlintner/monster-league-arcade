/** The sentences behind each screen. Plain functions, so they are easy to test and to translate. */
import type { BarState } from './scorebar';
import type { PlayCallState } from './playcall';
import { buttonName, directionKey, type Hands } from './device';
import { teamLook } from './teams';
import type { FactionId } from '../factions/index';

/** BONEYARD REAPERS reads letter by letter in some voices; say Boneyard Reapers. */
export const spoken = (text: string): string =>
  text.toLowerCase().replace(/(^|[\s('-])([\p{L}])/gu, (_, a: string, b: string) => a + b.toUpperCase());

export const teamName = (id: FactionId): string => spoken(teamLook(id).name);

const ORDER: Record<string, string> = { '1ST': 'first', '2ND': 'second', '3RD': 'third', '4TH': 'fourth', OT: 'overtime' };

/** "Boneyard Reapers 14, Fester Valley Stiffs 10. Second quarter, 1:47 left. Third and 6, Reapers have the ball." */
export function barWords(st: BarState, periodWord = 'quarter'): string {
  const score = `${teamName(st.home.team)} ${st.home.score}, ${teamName(st.away.team)} ${st.away.score}.`;
  const period = ORDER[st.period] ?? st.period.toLowerCase();
  const time = `${period === 'overtime' ? 'Overtime' : `${period[0]!.toUpperCase()}${period.slice(1)} ${periodWord}`}, ${st.clock} left.`;
  if (!st.tab) return `${score} ${time}`;
  const tab = st.tab.replace(/^(1ST|2ND|3RD|4TH) & /, (_, d: string) => `${ORDER[d]!} and `).toLowerCase();
  const ball = st.ball ? `, ${spoken(teamLook(st[st.ball].team).nick)} have the ball` : '';
  return `${score} ${time} ${tab[0]!.toUpperCase()}${tab.slice(1)}${ball}.`;
}

function push(dir: 'down' | 'right' | 'up', hands: Hands): string {
  if (hands.device === 'touch') return 'tap';
  const arrows: Record<string, string> = { '↑': 'up arrow', '↓': 'down arrow', '←': 'left arrow', '→': 'right arrow' };
  if (hands.device === 'pad') return `Pad ${dir}`;
  const label = directionKey(dir, hands.player).label;
  return `${arrows[label] ?? label} key`;
}

/** The three choices with the button for each, then the strip. */
export function playCallWords(st: PlayCallState, hands: Hands): string {
  const slots = ['A', 'B', 'C'] as const;
  const tricks = st.showing === 'tricks';
  const cards = st.cards.map((c, i) => {
    const extra = c.trick ? (c.trick.used ? ', already used' : `. ${c.trick.blurb}`) : `, ${c.tag.toLowerCase()}`;
    const coach = st.coach === i && !tricks ? ", the coach's pick" : '';
    return `${buttonName(slots[i]!, hands)}: ${spoken(c.title)}${extra}${coach}`;
  });
  const tail = tricks
    ? `${push('up', hands)}: back to the plays.`
    : `${push('down', hands)}: dirty tricks, ${st.tricksLeft} left. ${push('right', hands)}: more plays.`;
  return `${tricks ? 'Choose a dirty trick.' : 'Call a play.'} ${cards.map((c) => c.replace(/\.$/, '')).join('. ')}. ${tail}`;
}
