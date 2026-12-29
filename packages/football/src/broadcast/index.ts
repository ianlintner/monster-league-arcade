/**
 * What a football match tells the interface: cards for the play call, banners, the score bar and the
 * numbers. Plain data made from the rules engine, without a field, a scene or a page.
 */
export { barOf, resultOf } from './bar';
export { coachTip, defenseCards, extraPointCards, offenseCards } from './cards';
export {
  REFUSALS,
  extraPointNews,
  penaltyNews,
  playNews,
  playWord,
  refusalNews,
  topNews,
  yardText,
  type Teams,
} from './news';
export { MatchStats, lostBall, newDowns } from './stats';
export { TrickBox, suits } from './tricks';
