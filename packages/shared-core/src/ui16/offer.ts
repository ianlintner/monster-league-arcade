/** What is on offer on A, B and C: the cards of one page, as the pictures have shown them. */
import type { InputSnapshot } from '../input/InputManager';
import type { Choice } from './cards';
import { Meaning, type Meanings } from './meaning';

const SLOTS = ['A', 'B', 'C'] as const;
const NUMBERS = [0, 1, 2] as const;
export type Slot = (typeof NUMBERS)[number];
/** Cards that come up by themselves take no press for this long: it was meant for what was there. */
export const READY = 0.3;

/** What a press on a card is for: this choice, as it is now. Once it is set the same press undoes it. */
const nameOf = ({ id, card }: Choice): string => `${card.trick?.state ?? 'play'} ${id}`;

export class Offer {
  /** The cards of the last picture, each with the time from which it takes a press. */
  private seen: readonly { choice: Choice; ready: number }[] | null = null;
  private readonly buttons = new Meaning();

  /** True once a picture has shown this page. */
  get shown(): boolean {
    return this.seen !== null;
  }

  /** Whose cards the last picture showed, from left to right. */
  get ids(): readonly string[] {
    return (this.seen ?? []).map(({ choice }) => choice.id);
  }

  /** Another page comes up. A press for the last picture is still on its way, so that is not forgotten. */
  turn(): void {
    this.seen = null;
  }

  /** A picture shows these cards at `clock`. They take a press only when the page is `live`. */
  show(cards: readonly Choice[], clock: number, live: boolean, moment: number): void {
    const last = this.seen;
    this.seen = cards.map((choice, i) => {
      const was = last?.[i];
      // the list has changed by itself: the thumb was on its way to the card that was here before
      const moved = last !== null && (!was || nameOf(was.choice) !== nameOf(choice));
      return { choice, ready: moved ? clock + READY : (was?.ready ?? 0) };
    });
    const now: Meanings = {};
    this.seen.forEach(({ choice, ready }, i) => {
      if (live && clock >= ready && choice.card.trick?.state !== 'used')
        now[SLOTS[i]!] = nameOf(choice);
    });
    this.buttons.show(now, moment);
  }

  /** False for a card on which a touch does nothing. */
  takes(target: string): boolean {
    const slot = SLOTS.find((b) => b === target);
    return !slot || this.buttons.of(slot) !== null;
  }

  /**
   * The card a press was made for, and where it is now, for it may have moved since then. Null for
   * none, and when it has left the list or the page or is something else by now.
   */
  pressed(snap: InputSnapshot, list: readonly Choice[]): { slot: Slot; choice: Choice } | null {
    for (const b of SLOTS) {
      const meant = this.buttons.meant(snap, b);
      const is = (choice?: Choice): boolean => choice !== undefined && nameOf(choice) === meant;
      const slot = NUMBERS.find((i) => is(this.seen?.[i]?.choice));
      const choice = list.find(is);
      if (slot !== undefined && choice) return { slot, choice };
    }
    return null;
  }

  /** The same cards after one was chosen, whatever becomes of the list. That one may leave it. */
  kept(list: readonly Choice[], chosen: Slot): readonly Choice[] {
    return (this.seen ?? []).map(({ choice }, i) => {
      const now = list.find((c) => c.id === choice.id);
      const { trick } = choice.card;
      if (now || !trick || i !== chosen) return now ?? choice;
      return { ...choice, card: { ...choice.card, trick: { ...trick, state: 'used' } } };
    });
  }
}
