/**
 * The title screen: the logo between a skeleton who breaks out of his grave and a vampire on
 * skates, and one line that tells how to start. Side by side on wide screens, stacked on phones.
 */
import type { InputSnapshot } from '../input/InputManager';
import { badgeWidth, drawBadge } from './badge';
import { badgeFor, buttonName } from './device';
import { drawText, textWidth } from './font';
import { cached } from './frame';
import { drawBank, growGrass } from './grass';
import type { Screen } from './host';
import { coverSky } from './scenery';
import { Surface } from './surface';
import { HORIZON, layoutTitle, skyLeft } from './titleLayout';
import { hot, type Hot, type Ui } from './ui';

/** Pictures of the title screen, loaded before the first one is shown. */
export const TITLE_ART: readonly string[] = [
  'title-back',
  'title-logo',
  'title-logo-small',
  'title-reaper',
  'title-vampire',
  'title-ice',
];

const ease = (t: number): number => 1 - (1 - Math.max(0, Math.min(1, t))) ** 3;

/** Night sky, stands and field behind the title. */
function back(ui: Ui, horizon: number): void {
  const pic = ui.art.get('title-back');
  const paint = (): Surface => {
    const s = new Surface(ui.w, ui.h);
    if (!pic) return s;
    coverSky(s, pic, horizon, HORIZON, skyLeft(ui.w, pic.w));
    growGrass(s, horizon);
    return s;
  };
  ui.s.copy(pic ? cached(`title/${ui.w}/${ui.h}/${horizon}`, paint) : paint());
}

export function drawTitleScreen(ui: Ui, t: number): Hot[] {
  const at = layoutTitle(ui);
  back(ui, at.horizon);
  const from = (delay: number, way: number): number =>
    ui.calm ? 0 : Math.round((1 - ease((t - delay) / 0.4)) * way);
  const put = (name: string, x: number, y: number): void => {
    const pic = ui.art.get(name);
    if (pic) ui.s.blit(pic, x, y);
  };
  // his rink breaks through the turf in the corner; upright phones have no corner to spare
  const ice = ui.art.get('title-ice');
  if (ice && !ui.portrait) ui.s.blit(ice, ui.w - ice.w + from(0.12, ui.w), ui.h - ice.h + 3);
  put('title-reaper', at.reaper.x, at.reaper.y + from(0, ui.h));
  put('title-vampire', at.vampire.x + from(0.12, ui.w), at.vampire.y);
  put(at.logo.name, at.logo.x, at.logo.y - from(0.3, 140));
  return startLine(ui, at.start, t);
}

/** PRESS START, slowly blinking, with the key for it. The whole screen can be touched. */
function startLine(ui: Ui, y: number, t: number): Hot[] {
  const words = ui.hands.device === 'touch' ? 'TOUCH TO START' : 'PRESS START';
  const key = ui.hands.device === 'keys' ? badgeFor('START', ui.hands) : null;
  const letters = textWidth('head', words);
  const w = Math.ceil((letters + (key ? badgeWidth(ui, key) + 9 : 0)) / 2) * 2;
  const x = Math.floor((ui.w + ui.safe.left - ui.safe.right - w) / 2);
  drawBank(ui.s, Math.floor(x + w / 2), y - 17, ui.portrait ? ui.w : Math.floor(w / 2) + 62);
  if (ui.calm || t % 1.1 < 0.75) {
    drawText(ui.s, words, x, y, { font: 'head', style: 'stone' });
    if (key) drawBadge(ui, key, x + letters + 9, y - 1);
  }
  return hot(ui, 'START', { x: 0, y: 0, w: ui.w, h: ui.h });
}

export class TitleScreen implements Screen {
  private readonly onStart: () => void;
  private ui: Ui | null = null;

  constructor(onStart: () => void) {
    this.onStart = onStart;
  }

  draw(ui: Ui, t: number): readonly Hot[] {
    this.ui = ui;
    return drawTitleScreen(ui, t);
  }

  input(snap: InputSnapshot): void {
    if (snap.pressed.A || snap.pressed.START) this.onStart();
  }

  words(): string {
    const how =
      this.ui && this.ui.hands.device !== 'touch'
        ? `Press ${buttonName('START', this.ui.hands)}`
        : 'Touch';
    return `Monster League. ${how} to start.`;
  }
}
