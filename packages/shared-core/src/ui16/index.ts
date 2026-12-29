/**
 * The interface kit: a console game's interface instead of a web page. Letters, frames, badges,
 * score bar, play call, banners and menus, all drawn at real size on the game's pixel grid.
 *
 * Start with `UiHost` (puts it on the page), `MatchHud` (everything over a match) and the screens
 * in `menus`. The guide is docs/ui16.md.
 */
export { Art, type ReadFile } from './art';
export { bannerTime, drawBanner, type Banner, type BannerKind } from './banner';
export { badgeSize, drawBadge } from './badge';
export {
  defenseChoices,
  offenseChoices,
  playTag,
  trickChoices,
  trickIcon,
  type Choice,
} from './cards';
export { ink, onGrid, type Ink } from './colors';
export { drawCrest, type CrestSize } from './crest';
export {
  DeviceWatch,
  badgeFor,
  buttonName,
  type Device,
  type Hands,
  type PadBrand,
} from './device';
export { capHeight, drawText, textWidth, type FontName, type StyleName } from './font';
export { drawFrame, drawPlaque } from './frame';
export { pickGrid, type Grid } from './grid';
export { UiHost, type Backing, type HostOptions, type Screen } from './host';
export { HUD_ART, MatchHud, type MatchHudOptions, type PauseItem, type PlayCall } from './hud';
export { Lessons } from './lessons';
export { LiveText } from './live';
export {
  ArenaSelectScreen,
  MENU_ART,
  MatchUpScreen,
  RESULT_ART,
  ResultScreen,
  TeamSelectScreen,
} from './menus';
export { drawPlayCall, layoutPlayCall, type PlayCallState, type PlayCard } from './playcall';
export { promptWords } from './speak';
export { drawHints, drawKickMeter, drawNotice, hintsHeight, type KickMeter } from './onField';
export type { Prompt } from './prompt';
export type { ResultState, StatRow } from './result';
export { BAR_H, clockText, downText, drawScoreBar, periodName, type BarState } from './scorebar';
export { Surface, bitmap, type Bitmap, type Rect } from './surface';
export { TEAM_IDS, teamLook, teamRatings, type TeamLook } from './teams';
export { TITLE_ART, TitleScreen } from './titleScreen';
export {
  TouchPad,
  layoutPad,
  padCover,
  type PadButton,
  type PadCover,
  type PadPlan,
} from './touchPad';
export type { TrickFace, TrickState } from './trickCard';
export { anywhere, makeUi, pick, type Hot, type Insets, type Ui } from './ui';
