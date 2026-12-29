/**
 * Words over the field: how far a play went, the damage of a hit, who came apart. They rise from the
 * spot where it happened. The interface writes them, in the letters it uses everywhere.
 */
import { unprojectOldScreen, type Stage } from '@monster-league/shared-core/stage';
import type { StyleName } from '@monster-league/shared-core/ui16';

/** A word where the picture shows it: the middle of its lowest line. */
export interface Label {
  readonly text: string;
  readonly x: number;
  readonly y: number;
  readonly style: StyleName;
  readonly large: boolean;
}

interface Spot {
  readonly u: number;
  readonly w: number;
}
interface Word extends Spot {
  readonly text: string;
  /** Pixels above the spot. */
  readonly above: number;
  readonly style: StyleName;
  readonly large?: boolean;
}

/** Seconds that the word about a play stays, and how it rises. */
const STAYS = 1.15;
const RISE = { from: 52, to: 74, seconds: 0.24 };
/** The old screen has the middle of the field here. */
const MIDDLE = 26.5;

const placeOf = (x: number, y: number): Spot => {
  const at = unprojectOldScreen(x, y);
  return { u: at.y - MIDDLE, w: at.x };
};

export class FieldWords {
  /** For the next picture only. */
  private words: Word[] = [];
  private play: { text: string; at: Spot; age: number } | null = null;

  /**
   * A play is over here. `told` means that a banner says what it was worth: nothing is written for
   * it, and nothing else rises there while the banner is up.
   */
  ended(text: string, at: Spot, told = false): void {
    this.play = text || told ? { text, at: { u: at.u, w: at.w }, age: 0 } : null;
  }

  /** Take everything down: the match starts over. */
  clear(): void {
    this.play = null;
    this.words = [];
  }

  update(dt: number): void {
    if (!this.play) return;
    this.play.age += dt;
    if (this.play.age >= STAYS) this.play = null;
  }

  /** Damage that rises from a hit. Returns those that go on: none while a play has its word there. */
  popups<T extends { x: number; y: number; text: string; ttl: number }>(
    hits: readonly T[],
    dt: number,
  ): T[] {
    if (this.play) return [];
    for (const { x, y, text, ttl } of hits) {
      const above = 46 + Math.round(12 * (1 - ttl));
      this.words.push({ ...placeOf(x, y + 20), text, above, style: 'bone' });
    }
    hits.forEach((hit) => (hit.ttl -= dt));
    return hits.filter(({ ttl }) => ttl > 0);
  }

  /** The names of those who came apart. `first` hears where each lies, once. */
  casualties<T extends { x: number; y: number; ttl: number; label?: string }>(
    fallen: readonly T[],
    dt: number,
    first: (victim: T, at: Spot) => void,
  ): T[] {
    for (const victim of fallen) {
      const at = placeOf(victim.x, victim.y);
      first(victim, at);
      if (victim.label) this.words.push({ ...at, text: victim.label, above: 62, style: 'blood' });
      victim.ttl -= dt;
    }
    return fallen.filter(({ ttl }) => ttl > 0);
  }

  /** Where everything is written in this picture. */
  take({ floor, camera }: Stage): Label[] {
    const { play } = this;
    if (play?.text) {
      const share = Math.min(1, play.age / RISE.seconds);
      const above = RISE.from + (RISE.to - RISE.from) * share * (2 - share);
      const style = /^[+]/.test(play.text) ? 'goldStone' : 'stone';
      this.words.push({ ...play.at, text: play.text, above, style, large: true });
    }
    const labels = this.words.map(({ u, w, above, text, style, large = false }): Label => {
      const foot = floor.stand(u, w, camera);
      return { text, x: foot.x, y: foot.y - Math.round(above), style, large };
    });
    this.words = [];
    return labels;
  }
}
