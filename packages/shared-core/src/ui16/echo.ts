/**
 * Finds out whether a press did something, so that it can be heard: a button that was taken, or a
 * step through a list. It goes by what the screen says before and after. A press that changes nothing
 * stays silent, and so does everything that happens by itself.
 */
import type { InputSnapshot } from '../input/InputManager';
import { heading } from './steps';

export type Answer = 'button' | 'step';

/** Seconds within which a screen has answered. A new one needs a frame for its first picture. */
const PATIENCE = 0.2;

export class Echo {
  private asked: { by: Answer; at: number } | null = null;
  private said = '';
  private pushed = false;

  /** Somebody has pressed something, at a time in seconds. */
  press(snap: InputSnapshot, now: number): void {
    const pushes = heading(snap) !== null;
    if (Object.values(snap.pressed).some(Boolean)) this.asked = { by: 'button', at: now };
    else if (pushes && !this.pushed) this.asked = { by: 'step', at: now };
    this.pushed = pushes;
  }

  /** What the screen says now. Returns what it has answered to, once. */
  hear(words: string, now: number): Answer | null {
    const { asked, said } = this;
    this.said = words;
    if (asked && now - asked.at > PATIENCE) this.asked = null;
    if (!this.asked || words === said) return null;
    this.asked = null;
    return asked!.by;
  }
}
