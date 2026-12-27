/** Cards for the play call, made from the playbook's own data. */
import { defenseChalk, offenseChalk, type FormationShape, type PlayShape } from './chalk';
import type { PlayCard } from './playcall';

export interface OffenseShape extends PlayShape {
  id: string;
  name: string;
  formation: string;
  avgYards: number;
}
export interface DefenseShape extends Pick<PlayShape, 'assignments'> {
  id: string;
  name: string;
  formation: string;
  runStop: number;
  passCover: number;
  pressure: number;
}
export interface TrickShape {
  kind: string;
  name: string;
  blurb: string;
}

/** A card with the id the game knows the play by. */
export interface Choice {
  id: string;
  card: PlayCard;
}

/** "Bootleg Banshee (Play Action)" is shown without the remark. */
const title = (name: string): string => name.replace(/\s*\(.*\)$/, '').toUpperCase();

const LONG = 12;
/** The word on a card's tag. */
export function playTag(p: Pick<OffenseShape, 'kind' | 'avgYards'>): string {
  if (p.kind !== 'PASS') return p.kind.replace('_', ' ');
  return p.avgYards >= LONG ? 'DEEP' : 'SHORT';
}

/**
 * Offence for pages of three. With runs, short and deep passes at hand every page has a run on A, a
 * short pass on B and a deep one on C, so a thumb learns where to go; the shorter lists start again,
 * and kicks come last. A list without all three is shown as it comes. Any length will do, none too.
 */
export function offenseChoices(
  plays: readonly OffenseShape[],
  formations: Readonly<Record<string, FormationShape>>,
  against: FormationShape,
): Choice[] {
  const make = (p: OffenseShape): Choice => ({
    id: p.id,
    card: {
      title: title(p.name),
      tag: playTag(p),
      chalk: offenseChalk(p, formations[p.formation]!, against),
    },
  });
  const by = (tag: string): Choice[] => plays.filter((p) => playTag(p) === tag).map(make);
  const columns = [by('RUN'), by('SHORT'), by('DEEP')];
  if (columns.some((c) => !c.length)) return plays.map(make);
  const pages = Math.max(...columns.map((c) => c.length));
  const out: Choice[] = [];
  for (let page = 0; page < pages; page++) for (const c of columns) out.push(c[page % c.length]!);
  const kicks = plays.filter((p) => p.kind !== 'RUN' && p.kind !== 'PASS').map(make);
  return [...out, ...kicks];
}

/** Defence in the playbook's order, tagged by what it is good at. */
export function defenseChoices(
  plays: readonly DefenseShape[],
  formations: Readonly<Record<string, FormationShape>>,
  against: FormationShape,
): Choice[] {
  return plays.map((p) => {
    const best = Math.max(p.runStop, p.passCover, p.pressure);
    const tag = best === p.pressure ? 'BLITZ' : best === p.runStop ? 'STOP RUN' : 'COVER';
    return {
      id: p.id,
      card: {
        title: title(p.name),
        tag,
        chalk: defenseChalk(p, formations[p.formation]!, against),
      },
    };
  });
}

/** Dirty tricks with their pictures, in the order of the picture sheet. */
export function trickChoices(
  tricks: readonly TrickShape[],
  used: (kind: string) => boolean,
): Choice[] {
  return tricks.map((t, icon) => ({
    id: t.kind,
    card: {
      title: title(t.name),
      tag: '',
      trick: {
        icon: TRICK_ORDER.indexOf(t.kind) >= 0 ? TRICK_ORDER.indexOf(t.kind) : icon,
        blurb: t.blurb,
        used: used(t.kind),
      },
    },
  }));
}

const TRICK_ORDER: readonly string[] = [
  'PUMPKIN_BOMB_PASS',
  'DYNAMITE_PITCH',
  'BAT_WING_JET_BOOST',
  'GHOUL_GAS',
  'QB_CRYPT_BLITZ',
  'PHANTOM_SHROUD',
  'HEX_OF_CONFUSION',
  'BRIBE_REF',
  'KILL_REF',
];
