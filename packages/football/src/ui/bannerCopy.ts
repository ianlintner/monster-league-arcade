/** Which broadcast banner a headline gets, and the words at the top of it. */
export type BannerKind =
  | 'TOUCHDOWN'
  | 'TURNOVER'
  | 'FUMBLE'
  | 'NASTY'
  | 'PENALTY'
  | 'CASUALTY'
  | 'REF_LIQUIDATED'
  | 'FORFEIT'
  | 'HALFTIME'
  | 'QUARTER_END'
  | 'NEUTRAL';

/** The headline over a banner's detail line. */
export function bannerTitle(kind: BannerKind): string {
  switch (kind) {
    case 'TOUCHDOWN':
      return 'TOUCHDOWN!';
    case 'TURNOVER':
      return 'TURNOVER!';
    case 'FUMBLE':
      return 'FUMBLE!';
    case 'NASTY':
      return 'NASTY AUDIBLE ACTIVATED!';
    case 'PENALTY':
      return 'BOGUS PENALTY!';
    case 'CASUALTY':
      return 'PLAYER LIQUIDATED!';
    case 'REF_LIQUIDATED':
      return 'REF LIQUIDATED!';
    case 'FORFEIT':
      return 'FORFEIT BY CARNAGE!';
    case 'HALFTIME':
      return 'HALF TIME!';
    case 'QUARTER_END':
      return 'QUARTER OVER';
    case 'NEUTRAL':
      return 'PLAY RESULT';
  }
}

/** Classify a `GameSession.bannerFor` headline into a broadcast banner kind. */
export function bannerKindForText(text: string): BannerKind {
  const t = text.toUpperCase();
  if (t.startsWith('TOUCHDOWN')) return 'TOUCHDOWN';
  if (t.startsWith('INTERCEPTED') || t.startsWith('TURNOVER ON DOWNS')) return 'TURNOVER';
  if (t.startsWith('FUMBLE')) return 'FUMBLE';
  if (t.startsWith('REF LIQUIDATED') || t.startsWith('REF BASHING')) return 'REF_LIQUIDATED';
  if (t.startsWith('FORFEIT')) return 'FORFEIT';
  if (t.startsWith('HALF TIME')) return 'HALFTIME';
  if (t.startsWith('END OF Q')) return 'QUARTER_END';
  if (t.includes('YARDS —')) return 'PENALTY';
  if (t.startsWith('PLAYER LIQUIDATED')) return 'CASUALTY';
  if (t.includes('NASTY')) return 'NASTY';
  // Scoring and ordinary-play lines from `bannerFor` (SAFETY!, FIELD GOAL IS
  // GOOD!, FIELD GOAL NO GOOD, PUNT, SACKED!, INCOMPLETE, FIRST DOWN!, +N YARDS)
  // are not a casualty: fall through to a neutral broadcast banner rather than
  // mislabelling every routine play as "PLAYER LIQUIDATED!".
  return 'NEUTRAL';
}
