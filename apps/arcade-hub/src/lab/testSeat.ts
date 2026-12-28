/** Plays the workshop match for the tests: with the buttons, by what the hidden text says. */
import { expect } from 'vitest';
import type { PlayResult } from '@monster-league/football/sim';
import { emptySnapshot } from '@monster-league/shared-core';
import { Art, makeUi, pickGrid } from '@monster-league/shared-core/ui16';
import { LabMatch, type LabMatchOptions } from './labMatch';

/** A match somebody plays: buttons go in, and what is said comes out. */
export class Seat {
  readonly m: LabMatch;
  /** Everything the interface has said, in order. */
  readonly said: string[] = [];
  /** Seconds since the match began. */
  time = 0;
  private readonly ui = makeUi(
    pickGrid(1366, 768, 1),
    new Art(() => Promise.reject(new Error('no pictures here'))),
    { device: 'keys', brand: 'other', player: 0 },
  );

  constructor(o: Partial<LabMatchOptions> = {}, rushed = false) {
    this.m = new LabMatch({
      home: 'reapers',
      away: 'deadskins',
      arena: 'ectoplasm-swamp',
      seed: 7,
      pauseItems: [],
      onHalfTime: (_, go) => go(),
      onFinal: () => undefined,
      ...o,
    });
    if (rushed) this.m.rush();
    else this.m.start();
  }

  get words(): string {
    return this.m.hud.words(this.ui);
  }

  get actions(): string {
    return this.m.hud.actions(this.ui);
  }

  get news(): string {
    return this.m.hud.news();
  }

  run(seconds: number): void {
    for (let f = 0; f < seconds * 30; f++) {
      this.time += 1 / 30;
      this.m.tick(1 / 30);
      this.m.hud.draw(this.ui, 0, 1 / 30);
      if (this.words && this.words !== this.said.at(-1)) this.said.push(this.words);
    }
  }

  until(done: () => boolean, seconds = 60): void {
    for (let n = 0; n < seconds * 10 && !done(); n++) this.run(0.1);
    expect(done(), `after ${seconds} seconds: ${this.words}`).toBe(true);
  }

  private give(change: object): void {
    this.m.hud.input(emptySnapshot());
    this.m.hud.input({ ...emptySnapshot(), ...change });
    this.run(0.1);
  }

  push(x: number, y: number): void {
    this.give({ x, y });
  }

  /** Turn to the page with this card and press its button. */
  choose(title: string): void {
    for (let page = 0; page < 9; page++) {
      const key = this.words.match(new RegExp(`([JKL]) key: ${title}`))?.[1];
      if (key) {
        const button = { J: 'A', K: 'B', L: 'C' }[key]!;
        this.give({ pressed: { ...emptySnapshot().pressed, [button]: true } });
        return;
      }
      this.push(1, 0);
    }
    throw new Error(`no card ${title}: ${this.words}`);
  }

  /** From the plays to the tricks, press one, and back. */
  trick(title: string): void {
    this.push(0, 1);
    this.choose(title);
  }

  huddle(): void {
    this.until(() => this.m.hud.choosing);
  }

  /** Call a play and wait for the next huddle; returns what the engine made of it. */
  play(title: string): PlayResult {
    this.choose(title);
    this.until(() => this.m.session.phase !== 'PRE_SNAP');
    const r = this.m.session.lastResult!;
    this.huddle();
    return r;
  }
}
