/**
 * What the buttons stand for. A press is for the picture that was on show when it was made, however
 * late it is heard of: a game may read its input less often than it draws, or draw first. The input
 * numbers its presses, and every picture knows the number at which it was drawn.
 */
import type { ArcadeButton, InputSnapshot } from '../input/InputManager';

const BUTTONS = ['A', 'B', 'C', 'START'] as const satisfies readonly ArcadeButton[];
/** What each button is for, by a name of the screen's own. One that is left out is for nothing. */
export type Meanings = Partial<Record<ArcadeButton, string>>;
/** Changes to look back on: more than there can be from one look of a game to the next. */
const KEPT = 4;

export class Meaning {
  /** For each button the newest first, with the moment of the first picture that said so. */
  private readonly told: Record<ArcadeButton, { what: string | null; since: number }[]> = {
    A: [],
    B: [],
    C: [],
    START: [],
  };

  /** `first` is what counts before there is a picture. */
  constructor(first: Meanings = {}) {
    this.show(first, 0);
  }

  /** Call it with every picture: what the buttons are for on it, and the moment it is drawn. */
  show(now: Meanings, moment: number): void {
    for (const b of BUTTONS) {
      const told = this.told[b];
      const what = now[b] ?? null;
      if (told[0]?.what === what) continue;
      told.unshift({ what, since: moment });
      told.splice(KEPT);
    }
  }

  /** What the last picture says about this button. */
  of(b: ArcadeButton): string | null {
    return this.told[b][0]!.what;
  }

  /** What a press in `snap` was made for; null without one, and when the button was for nothing. */
  meant(snap: InputSnapshot, b: ArcadeButton): string | null {
    if (!snap.pressed[b]) return null;
    const came = snap.came?.[b] ?? Infinity;
    return this.told[b].find(({ since }) => came > since)?.what ?? null;
  }
}
