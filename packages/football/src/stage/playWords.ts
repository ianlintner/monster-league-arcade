/**
 * What lies over a running play: stick and buttons for thumbs, the meter of a kick, and what the
 * buttons do for as long as somebody has to be told.
 */
import type { GameScreen } from '@monster-league/shared-core/stage';
import {
  BAR_H,
  Lessons,
  capHeight,
  drawHints,
  drawKickMeter,
  drawText,
  hintsHeight,
  promptWords,
  textWidth,
  type Hands,
  type Prompt,
  type Ui,
} from '@monster-league/shared-core/ui16';
import { KICK_METER, meterValue } from '../field/KickMeter';
import type { MatchRuntime } from '../scenes/matchController';
import { activeTeamFor } from '../scenes/playerControl';
import type { Label } from './fieldWords';
import { prompts } from './prompts';

const DIRS = ['up', 'left', 'down', 'right'] as const;
const DEFENDING: readonly Prompt[] = [
  { dirs: DIRS, label: 'STEER' },
  { button: 'A', label: 'DIVE' },
  { button: 'B', label: 'SWITCH' },
];
const ATTACKING: readonly Prompt[] = [
  { dirs: DIRS, label: 'RUN' },
  { button: 'A', label: 'DIVE' },
  { button: 'C', label: 'HIKE, TURBO' },
];

/** The letters over the receivers need no word on the picture; off the picture they do. */
const worded = (prompt: Prompt): Prompt => ({ ...prompt, label: prompt.label || 'THROW' });

/** A word over the field, as a whole inside the picture and below the score. */
function write(ui: Ui, { text, x, y, style, large }: Label): void {
  const font = large ? 'head' : ui.fine;
  const [wide, tall] = [(textWidth(font, text) >> 1) + 4, capHeight(font)];
  const middle = Math.round(Math.max(wide, Math.min(ui.w - wide, x)));
  const top = Math.round(Math.max(BAR_H + 6, Math.min(ui.h - tall - 24, y - tall)));
  drawText(ui.s, text, middle, top, { font, style, align: 'center' });
}

export class PlayWords {
  /** The player does something. Whoever stands still is told again what he can do. */
  busy = false;
  private readonly desk: MatchRuntime;
  private readonly game: GameScreen;
  private readonly lessons = new Lessons();
  private words: readonly Prompt[] = [];
  /** Rows at the lower edge that the words beside the keys may take. Thumbs have their pad. */
  rows = 0;

  constructor(desk: MatchRuntime, game: GameScreen) {
    this.desk = desk;
    this.game = game;
  }

  /** One more play of this kind is over. Nobody kicks often enough to know the meter by heart. */
  passed(): void {
    if (this.lesson !== 'kick') this.lessons.passed(this.lesson);
  }

  /** Labels, pad and meter, under everything else. `free`: the players have the buttons. */
  draw(ui: Ui, dt: number, free: boolean, labels: readonly Label[]): void {
    const { desk } = this;
    for (const label of labels) write(ui, label);
    const { pad, cover } = this.game;
    this.words = free ? this.taught(dt) : [];
    this.rows = pad.on ? 0 : hintsHeight(ui);
    if (pad.on) {
      const labels = prompts(desk)
        .map(worded)
        .map(({ button, label }) => [button, label]);
      pad.labels = Object.fromEntries(labels);
      pad.draw(ui.s);
    }
    // the press that snaps the ball swings the meter, so it is there before
    if (!desk.isKickPlay || (desk.mode !== 'LIVE' && desk.mode !== 'PRE_SNAP')) return;
    const at = desk.kickLocked ?? meterValue(desk.kickHoldMs / 1000);
    const { sweetBandMin: from, sweetBandMax: to } = KICK_METER;
    drawKickMeter(ui, { at, from, to, locked: desk.kickLocked !== null }, cover.bottom);
  }

  /** What the buttons do on the field now, for the hidden text: written on the picture or not. */
  spoken(hands: Hands): string {
    return promptWords(prompts(this.desk).map(worded), hands);
  }

  /** The pad has the same words on its buttons. */
  drawWords(ui: Ui): void {
    const { pad, cover } = this.game;
    if (!pad.on) drawHints(ui, this.words, cover.bottom);
  }

  private taught(dt: number): readonly Prompt[] {
    const open = this.desk.audible !== null;
    return this.lessons.shows(this.lesson, dt, this.busy) || open ? prompts(this.desk) : [];
  }

  private get lesson(): 'run' | 'pass' | 'kick' | 'defence' {
    const { session, controllers, isKickPlay, isPassPlay } = this.desk;
    if (activeTeamFor(controllers, session.possession) !== session.possession) return 'defence';
    return isKickPlay ? 'kick' : isPassPlay ? 'pass' : 'run';
  }

  /** The moves of the team you play right now, for the pause menu. */
  get moves(): readonly Prompt[] {
    return this.lesson === 'defence' ? DEFENDING : ATTACKING;
  }
}
