/**
 * Everything that lies over a match: the score bar at all times, the play call between downs, a
 * banner after big plays, and the pause menu. During a play only the bar is left.
 */
import type { InputSnapshot } from '../input/InputManager';
import { bannerLeaves, bannerTime, drawBanner, type Banner } from './banner';
import type { Choice } from './cards';
import type { Screen } from './host';
import { Meaning } from './meaning';
import { Offer, READY, type Slot } from './offer';
import { PAUSE_PROMPTS, drawPause } from './pause';
import { PauseMenu, type PauseItem } from './pauseMenu';
import { drawPlayCall, planPlayCall, type PlayCallState } from './playcall';
import type { Prompt } from './prompt';
import { drawScoreBar, type BarState } from './scorebar';
import {
  bannerWords,
  barWords,
  pauseActions,
  pauseWords,
  playCallWords,
  secondsLeft,
  trickWords,
} from './speak';
import { Steps, turn } from './steps';
import { hot, type Hot, type Ui } from './ui';

export type { PauseItem } from './pauseMenu';

/** Pictures the match needs before kick-off. */
export const HUD_ART: readonly string[] = ['crests-32', 'signs', 'tricks'];

export interface PlayCall {
  /** Shown three to a page; any number, none too. */
  plays: readonly Choice[];
  /**
   * Asked again every frame, so a trick shows as set or used at once. It may change at any time: a
   * press is for the trick that was on show when it came, or for nothing. Empty hides the way there.
   */
  tricks: () => readonly Choice[];
  /** Id of the play the coach would call. */
  coach?: string | null;
  tricksLeft: () => number;
  /** Seconds left to choose. */
  playClock?: () => number;
  onPlay: (id: string) => void;
  /**
   * A free or set trick was pressed: set it, take it back or use it, and return true. When the game
   * will not have it, return why, in a few capitals for the card (THE DEMON REF CANNOT BE BOUGHT).
   */
  onTrick: (id: string) => true | string;
}

export interface MatchHudOptions {
  /** The score line right now; read every frame. */
  bar: () => BarState;
  /** Football has quarters, hockey has periods. */
  periodWord?: string;
  /** Menu lines after RESUME. */
  pauseItems?: readonly PauseItem[];
  /** What the buttons do, for the pause menu. */
  hints?: () => readonly Prompt[];
  /** The match must stand still while this is true. */
  onPause?: (paused: boolean) => void;
}

/** Cards are out of the picture this long after a call. */
const GONE = 0.42;
/** A trick stays in gold this long before the plays come back. */
const TRICK_SHOWN = 0.45;
/** Time to read why a trick was refused. */
const REFUSED_SHOWN = 2;
/** New cards are on their way in the very frame after the push. */
const SOON = 0.08;

interface Open {
  call: PlayCall;
  showing: 'plays' | 'tricks';
  /** Each list keeps its page while the other one is on show. */
  page: Record<'plays' | 'tricks', number>;
  /** When the strip came up, and when the cards on show did. */
  at: number;
  since: number;
  /** What the pictures have shown. */
  readonly offer: Offer;
  /** From here on a press counts for a card. */
  ready: number;
  /** When the cards made room for a banner; they come up again after it. */
  away: number | null;
  /** The card that was chosen. From then on the page stays as it was. */
  called: { slot: Slot; at: number } | null;
  trick: { slot: Slot; at: number } | null;
  refused: { id: string; why: string; at: number } | null;
}

export class MatchHud implements Screen {
  private readonly o: MatchHudOptions;
  private readonly steps = new Steps();
  private clock = 0;
  private open: Open | null = null;
  private up: { banner: Banner; at: number; done?: () => void } | null = null;
  private readonly waiting: { banner: Banner; done?: () => void }[] = [];
  private menu: PauseMenu | null = null;
  /** The line from which on cards cover the picture, or will after a banner; null without cards. */
  top: number | null = null;
  /** START opens the menu once a picture has shown the match without it. */
  private readonly start = new Meaning({ START: 'pause' });

  constructor(o: MatchHudOptions) {
    this.o = o;
  }

  get paused(): boolean {
    return this.menu !== null;
  }

  /** The lines of the pause menu while it is open. */
  get menuState(): PauseMenu['state'] | null {
    return this.menu?.state ?? null;
  }

  /** True while a play is asked for, with no banner in front of it: the time for the play clock. */
  get calling(): boolean {
    return this.open !== null && this.open.called === null && !this.busy;
  }

  /**
   * True while a press counts for a card. It is for what was on show when it came: not for a page
   * nobody has seen yet, and not for cards that come up under a thumb still busy with the last play,
   * the pause menu or a dirty trick.
   */
  get choosing(): boolean {
    return this.live && this.open!.offer.shown;
  }

  /** The cards on show, by their ids, as the last picture had them. */
  get shown(): readonly string[] {
    return this.open?.offer.ids ?? [];
  }

  private get live(): boolean {
    const { open } = this;
    return open !== null && this.calling && !open.trick && this.clock >= open.ready;
  }

  /** A banner is up or about to come. */
  get busy(): boolean {
    return this.up !== null || this.waiting.length > 0;
  }

  get urgent(): boolean {
    return this.up !== null;
  }

  /** The menu has the whole window; else a finger beside the bar and the cards is for the match. */
  get over(): boolean {
    return !this.paused;
  }

  /** Bring up the three cards, after any banner that is still to be seen. */
  callPlay(call: PlayCall): void {
    const tip = Math.max(0, Math.floor(call.plays.findIndex((p) => p.id === call.coach) / 3));
    const page = { plays: tip, tricks: 0 };
    const [at, away] = [this.clock, this.busy ? -Infinity : null];
    const fresh = { offer: new Offer(), called: null, trick: null, refused: null };
    this.open = { call, showing: 'plays', page, at, since: at, ready: at + READY, away, ...fresh };
    this.steps.rest();
  }

  /** At the snap: whatever is still there goes at once. */
  clear(): void {
    this.open = null;
  }

  /** A new match: the cards and banners of the last one are gone, those still unseen too. */
  reset(): void {
    this.open = this.up = null;
    this.waiting.length = 0;
  }

  /** Show a banner; more than one queue up. `done` runs when it has left. */
  announce(banner: Banner, done?: () => void): void {
    this.waiting.push({ banner, done });
  }

  /** Nobody wants to wait: the banner on show leaves at once, and those behind it never come. */
  hurry(): void {
    for (const { done } of this.waiting.splice(0)) done?.();
    const { up } = this;
    if (up) up.at = Math.min(up.at, this.clock - bannerLeaves(up.banner));
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.menu = on ? new PauseMenu(() => this.o.pauseItems ?? []) : null;
    // whoever pauses in the middle of a run still pushes the stick
    this.steps.rest();
    if (this.open) this.open.ready = this.clock + READY;
    this.o.onPause?.(on);
  }

  draw(ui: Ui, t: number, dt: number): readonly Hot[] {
    if (!this.paused) this.advance(dt);
    const line = this.o.bar();
    const bar = drawScoreBar(ui, line);
    // touching the score pauses the match
    const hots: Hot[] = hot(ui, 'START', bar);
    const open = this.open;
    this.top = null;
    if (open) {
      // asked once, so that what is drawn is what a press is for
      const page = this.page(open);
      const state = this.cards(open, page);
      const plan = planPlayCall(ui, state);
      const cards = drawPlayCall(ui, state, plan);
      this.top = open.called ? null : (plan.cards[0]?.y ?? plan.strip.y);
      open.offer.show(page, this.clock, this.live, ui.moment);
      // a target only where a touch does something: the strip at once, a card a moment later, and
      // neither of them while the trick that was just set stands in gold
      if (!open.trick) hots.push(...cards.filter((h) => open.offer.takes(h.id)));
    }
    if (this.up) drawBanner(ui, this.up.banner, this.clock - this.up.at);
    this.start.show(this.menu ? {} : { START: 'pause' }, ui.moment);
    if (!this.menu) return hots;
    // the match goes dark behind the menu; the score stays readable
    ui.s.shade(0, 0, ui.w, ui.h, 3);
    drawScoreBar(ui, line);
    const under = { hints: this.hints, clear: bar.y + bar.h };
    return drawPause(ui, { ...this.menu.show(ui.moment), ...under }, t);
  }

  private advance(dt: number): void {
    this.clock += dt;
    const { open, up } = this;
    if (open?.called && this.clock - open.called.at > GONE) this.open = null;
    if (open?.trick && this.clock - open.trick.at > TRICK_SHOWN) {
      open.trick = null;
      this.flip(open, 'plays');
      open.ready = this.clock + READY;
    }
    if (open?.refused && this.clock - open.refused.at > REFUSED_SHOWN) open.refused = null;
    if (up && this.clock - up.at >= bannerTime(up.banner.kind, up.banner.hold)) {
      this.up = null;
      up.done?.();
    }
    if (!this.up && this.waiting.length) this.up = { ...this.waiting.shift()!, at: this.clock };
    if (this.open) this.makeRoom(this.open);
  }

  /** Cards and banners are never up together: the cards leave, and come again after the banner. */
  private makeRoom(open: Open): void {
    if (this.busy) {
      open.away ??= this.clock;
      return;
    }
    if (open.away === null) return;
    open.away = null;
    open.at = open.since = this.clock;
    open.ready = this.clock + READY;
    this.steps.rest();
  }

  input(snap: InputSnapshot): void {
    const dir = this.steps.next(snap, performance.now() / 1000);
    if (this.menu) {
      this.run(this.menu.input(snap, dir));
      return;
    }
    if (this.start.meant(snap, 'START')) {
      this.pause(true);
      return;
    }
    const { open } = this;
    if (!open || !this.calling || open.trick) return;
    // the button comes first: a push in the same moment must not change what it is for
    const pressed = this.live ? open.offer.pressed(snap, this.list(open)) : null;
    if (pressed) this.choose(open, pressed.slot, pressed.choice);
    else if (dir === 'right') this.turnPage(open, 1);
    else if (dir === 'left') this.turnPage(open, -1);
    else if (dir === 'down' && open.showing === 'plays' && open.call.tricks().length)
      this.flip(open, 'tricks');
    else if (dir === 'up' && open.showing === 'tricks') this.flip(open, 'plays');
  }

  tap(id: string): void {
    const row = /^item:(\d+)$/.exec(id)?.[1];
    if (this.menu && row) this.run(this.menu.tap(Number(row)));
  }

  words(ui: Ui): string {
    if (this.menu) return pauseWords({ ...this.menu.state, hints: this.hints });
    if (this.up) return bannerWords(this.up.banner);
    return this.open && this.calling ? playCallWords(this.cards(this.open), ui.hands) : '';
  }

  /** What became of the trick that was just pressed. */
  news(): string {
    const { open } = this;
    if (!open || this.menu || !this.calling) return '';
    const pressed = this.cards(open).cards.find(
      (c, i) => c.trick?.refused !== undefined || open.trick?.slot === i,
    );
    return pressed ? trickWords(pressed) : '';
  }

  actions(ui: Ui): string {
    if (!this.menu) return '';
    return pauseActions({ ...this.menu.state, hints: this.hints }, PAUSE_PROMPTS, ui.hands);
  }

  facts(): string {
    const line = barWords(this.o.bar(), this.o.periodWord);
    const left = this.calling ? this.open?.call.playClock?.() : undefined;
    return left === undefined ? line : `${line} ${secondsLeft(left)} to call a play.`;
  }

  private list(open: Open): readonly Choice[] {
    return open.showing === 'plays' ? open.call.plays : open.call.tricks();
  }

  private pages(open: Open, list = this.list(open)): number {
    return Math.ceil(list.length / 3);
  }

  /** The cards on show; the last page may have fewer than three, and a list may shrink. */
  private page(open: Open): readonly Choice[] {
    const list = this.list(open);
    const chosen = open.called ?? open.trick;
    if (chosen) return open.offer.kept(list, chosen.slot);
    const at = Math.max(0, Math.min(open.page[open.showing], this.pages(open, list) - 1)) * 3;
    return list.slice(at, at + 3);
  }

  private cards(open: Open, page = this.page(open)): PlayCallState {
    const { call, showing, refused } = open;
    const tricks = call.tricks();
    const coach =
      showing === 'plays' && call.coach ? page.findIndex((c) => c.id === call.coach) : -1;
    const slot = open.called?.slot ?? open.trick?.slot ?? (coach >= 0 ? (coach as Slot) : null);
    const left = open.called?.at ?? open.away;
    return {
      cards: page.map(({ id, card }) =>
        card.trick && refused?.id === id
          ? { ...card, trick: { ...card.trick, refused: refused.why } }
          : card,
      ),
      gold: slot,
      coach: coach >= 0 ? (coach as Slot) : null,
      showing,
      more: this.pages(open) > 1,
      tricksLeft: tricks.length ? call.tricksLeft() : null,
      tricksSet: tricks.filter((t) => t.card.trick?.state === 'set').length,
      playClock: call.playClock?.(),
      since: this.clock - open.since,
      open: this.clock - open.at,
      called: left === null ? undefined : this.clock - left,
    };
  }

  private turnPage(open: Open, by: number): void {
    const pages = Array.from({ length: this.pages(open) }, (_, i) => i);
    if (pages.length < 2) return;
    const { page, showing } = open;
    page[showing] = turn(pages, Math.min(page[showing], pages.length - 1), by);
    this.renew(open);
  }

  private flip(open: Open, showing: Open['showing']): void {
    open.showing = showing;
    this.renew(open);
  }

  /** Other cards come up. */
  private renew(open: Open): void {
    open.since = this.clock - SOON;
    open.offer.turn();
    open.refused = null;
  }

  private choose(open: Open, slot: Slot, choice: Choice): void {
    const at = this.clock;
    if (open.showing === 'plays') {
      open.called = { slot, at };
      open.call.onPlay(choice.id);
      return;
    }
    const answer = open.call.onTrick(choice.id);
    open.refused = answer === true ? null : { id: choice.id, why: answer, at };
    if (answer === true) open.trick = { slot, at };
  }

  private get hints(): readonly Prompt[] {
    return this.o.hints?.() ?? [];
  }

  /** The menu closes first, so a line may open what it likes. */
  private run(item: PauseItem | null): void {
    if (!item) return;
    this.pause(false);
    item.run();
  }
}
