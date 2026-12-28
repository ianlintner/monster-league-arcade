/** The pause menu while it is open: which line is lit, and what a press or a touch is for. */
import type { InputSnapshot } from '../input/InputManager';
import type { Direction } from './icons';
import { Meaning } from './meaning';
import { turn } from './steps';

export interface PauseItem {
  label: string;
  run: () => void;
}

const RESUME: PauseItem = { label: 'RESUME', run: () => undefined };

export class PauseMenu {
  /** Asked again every time: a line may come, go or change its words while the menu is open. */
  private readonly more: () => readonly PauseItem[];
  /** The line that is lit: its row, and its words, which find it when it has moved. */
  private row = 0;
  private lit = RESUME.label;
  /** The lines as the last picture had them. */
  private seen: readonly string[] = [];
  private readonly buttons = new Meaning();

  constructor(more: () => readonly PauseItem[]) {
    this.more = more;
  }

  /** All lines, and the row of the one that is lit. When that one is gone it is the first. */
  get state(): { items: string[]; picked: number } {
    const items = this.items.map((i) => i.label);
    const picked = items[this.row] === this.lit ? this.row : items.indexOf(this.lit);
    return { items, picked: Math.max(0, picked) };
  }

  /** For a picture: the menu as it is now. From here on presses and touches are for these lines. */
  show(moment: number): PauseMenu['state'] {
    const { state } = this;
    this.seen = state.items;
    this.light(state.picked, state.items);
    this.buttons.show({ A: this.lit, B: 'close', START: 'close' }, moment);
    return state;
  }

  /** The line that a press is for, or null. A push moves the light. */
  input(snap: InputSnapshot, dir: Direction | null): PauseItem | null {
    const { buttons } = this;
    if (buttons.meant(snap, 'B') || buttons.meant(snap, 'START')) return RESUME;
    // a button is for the line that is lit, also when the stick is pushed in the same moment
    if (buttons.meant(snap, 'A') === this.lit) return this.find(this.lit, this.row);
    if (dir === 'down' || dir === 'up') {
      const { items, picked } = this.state;
      this.light(turn([...items.keys()], picked, dir === 'down' ? 1 : -1), items);
    }
    return null;
  }

  /** The line that was touched, by its row in the last picture; null when it is gone. */
  tap(row: number): PauseItem | null {
    return this.find(this.seen[row], row);
  }

  private get items(): readonly PauseItem[] {
    return [RESUME, ...this.more()];
  }

  private light(row: number, items: readonly string[]): void {
    this.row = row;
    this.lit = items[row]!;
  }

  private find(label: string | undefined, row: number): PauseItem | null {
    const { items } = this;
    if (items[row]?.label === label) return items[row] ?? null;
    return items.find((i) => i.label === label) ?? null;
  }
}
