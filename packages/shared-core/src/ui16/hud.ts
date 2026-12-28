/**
 * Everything that lies over a match: the score bar at all times, the play call between downs, a
 * banner after big plays, and the pause menu. During a play only the bar is left.
 */
import type { InputSnapshot } from '../input/InputManager';
import { bannerTime, drawBanner, type Banner } from './banner';
import type { Choice } from './cards';
import type { Screen } from './host';
import { PAUSE_PROMPTS, drawPause, type PauseState } from './pause';
import { drawPlayCall, type PlayCallState } from './playcall';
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

/** Pictures the match needs before kick-off. */
export const HUD_ART: readonly string[] = ['crests-32', 'signs', 'tricks'];

export interface PlayCall {
  /** Shown three to a page; any number, none too. */
  plays: readonly Choice[];
  /** Asked again every frame, so a trick shows as set or used at once. Empty hides the way there. */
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

export interface PauseItem {
  label: string;
  run: () => void;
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

const SLOTS = ['A', 'B', 'C'] as const;
/** Cards are out of the picture this long after a call. */
const GONE = 0.42;
/** A trick stays in gold this long before the plays come back. */
const TRICK_SHOWN = 0.45;
/** Time to read why a trick was refused. */
const REFUSED_SHOWN = 2;
/** New cards are on their way in the very frame after the push. */
const SOON = 0.08;
/** Cards that come up by themselves take no press for this long: it was meant for what was there. */
const READY = 0.3;

interface Open {
  call: PlayCall;
  showing: 'plays' | 'tricks';
  /** Each list keeps its page while the other one is on show. */
  page: Record<'plays' | 'tricks', number>;
  /** When the strip came up, and when the cards on show did. */
  at: number;
  since: number;
  /** False until a picture has shown this page. */
  shown: boolean;
  /** From here on a press counts for a card. */
  ready: number;
  /** When the cards made room for a banner; they come up again after it. */
  away: number | null;
  called: { slot: 0 | 1 | 2; at: number } | null;
  trick: { slot: 0 | 1 | 2; at: number } | null;
  refused: { id: string; why: string; at: number } | null;
}

export class MatchHud implements Screen {
  private readonly o: MatchHudOptions;
  private readonly steps = new Steps();
  private clock = 0;
  private open: Open | null = null;
  private up: { banner: Banner; at: number; done?: () => void } | null = null;
  private readonly waiting: { banner: Banner; done?: () => void }[] = [];
  /** `shown` is false from a change until a picture has shown it. */
  private menu: { picked: number; shown: boolean } | null = null;

  constructor(o: MatchHudOptions) {
    this.o = o;
  }

  get paused(): boolean {
    return this.menu !== null;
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
    const { open } = this;
    if (!open || !this.calling || open.trick) return false;
    return open.shown && this.clock >= open.ready;
  }

  private get busy(): boolean {
    return this.up !== null || this.waiting.length > 0;
  }

  get urgent(): boolean {
    return this.up !== null;
  }

  /** Bring up the three cards, after any banner that is still to be seen. */
  callPlay(call: PlayCall): void {
    const tip = Math.max(0, Math.floor(call.plays.findIndex((p) => p.id === call.coach) / 3));
    const page = { plays: tip, tricks: 0 };
    const [at, away] = [this.clock, this.busy ? -Infinity : null];
    const fresh = { shown: false, ready: at + READY, called: null, trick: null, refused: null };
    this.open = { call, showing: 'plays', page, at, since: at, away, ...fresh };
    this.steps.rest();
  }

  /** At the snap: whatever is still there goes at once. */
  clear(): void {
    this.open = null;
  }

  /** Show a banner; more than one queue up. `done` runs when it has left. */
  announce(banner: Banner, done?: () => void): void {
    this.waiting.push({ banner, done });
  }

  pause(on: boolean): void {
    if (on === this.paused) return;
    this.menu = on ? { picked: 0, shown: false } : null;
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
    if (open) {
      const cards = drawPlayCall(ui, this.cards(open));
      open.shown = true;
      // a target only where a touch does something: the strip at once, a card a moment later, and
      // neither of them while the trick that was just set stands in gold
      if (!open.trick)
        hots.push(...cards.filter((h) => this.choosing || !SLOTS.some((b) => b === h.id)));
    }
    if (this.up) drawBanner(ui, this.up.banner, this.clock - this.up.at);
    if (!this.menu) return hots;
    this.menu.shown = true;
    // the match goes dark behind the menu; the score stays readable
    ui.s.shade(0, 0, ui.w, ui.h, 3);
    drawScoreBar(ui, line);
    return drawPause(ui, this.pauseState(), t);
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
    if (up && this.clock - up.at >= bannerTime(up.banner.kind)) {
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
      this.menuInput(snap, dir);
      return;
    }
    if (snap.pressed.START) {
      this.pause(true);
      return;
    }
    const { open } = this;
    if (!open || !this.calling || open.trick) return;
    const slot = SLOTS.findIndex((b) => snap.pressed[b]);
    // the button comes first: a push in the same moment must not change what it is for
    if (slot >= 0 && this.choosing) this.choose(open, slot as 0 | 1 | 2);
    else if (dir === 'right') this.turnPage(open, 1);
    else if (dir === 'left') this.turnPage(open, -1);
    else if (dir === 'down' && open.showing === 'plays' && open.call.tricks().length)
      this.flip(open, 'tricks');
    else if (dir === 'up' && open.showing === 'tricks') this.flip(open, 'plays');
  }

  tap(id: string): void {
    const n = Number(id.replace('item:', ''));
    if (!this.menu || !id.startsWith('item:') || n >= this.items.length) return;
    this.menu.picked = n;
    this.run();
  }

  words(ui: Ui): string {
    if (this.menu) return pauseWords(this.pauseState());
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
    return this.menu ? pauseActions(this.pauseState(), PAUSE_PROMPTS, ui.hands) : '';
  }

  facts(): string {
    const line = barWords(this.o.bar(), this.o.periodWord);
    const left = this.calling ? this.open?.call.playClock?.() : undefined;
    return left === undefined ? line : `${line} ${secondsLeft(left)} to call a play.`;
  }

  private list(open: Open): readonly Choice[] {
    return open.showing === 'plays' ? open.call.plays : open.call.tricks();
  }

  private pages(open: Open): number {
    return Math.ceil(this.list(open).length / 3);
  }

  /** The cards on show; the last page may have fewer than three, and a list may shrink. */
  private page(open: Open): readonly Choice[] {
    const at = Math.max(0, Math.min(open.page[open.showing], this.pages(open) - 1)) * 3;
    return this.list(open).slice(at, at + 3);
  }

  private cards(open: Open): PlayCallState {
    const page = this.page(open);
    const { call, showing, refused } = open;
    const tricks = call.tricks();
    const coach =
      showing === 'plays' && call.coach ? page.findIndex((c) => c.id === call.coach) : -1;
    const slot =
      open.called?.slot ?? open.trick?.slot ?? (coach >= 0 ? (coach as 0 | 1 | 2) : null);
    const left = open.called?.at ?? open.away;
    return {
      cards: page.map(({ id, card }) =>
        card.trick && refused?.id === id
          ? { ...card, trick: { ...card.trick, refused: refused.why } }
          : card,
      ),
      gold: slot,
      coach: coach >= 0 ? (coach as 0 | 1 | 2) : null,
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
    open.shown = false;
    open.refused = null;
  }

  private choose(open: Open, slot: 0 | 1 | 2): void {
    const choice = this.page(open)[slot];
    if (!choice) return;
    if (open.showing === 'plays') {
      open.called = { slot, at: this.clock };
      open.call.onPlay(choice.id);
    } else if (choice.card.trick?.state !== 'used') {
      const answer = open.call.onTrick(choice.id);
      const at = this.clock;
      open.refused = answer === true ? null : { id: choice.id, why: answer, at };
      if (answer === true) open.trick = { slot, at };
    }
  }

  private get items(): PauseItem[] {
    return [{ label: 'RESUME', run: () => undefined }, ...(this.o.pauseItems ?? [])];
  }

  private pauseState(): PauseState {
    return {
      items: this.items.map((i) => i.label),
      picked: this.menu?.picked ?? 0,
      hints: this.o.hints?.() ?? [],
    };
  }

  private menuInput(snap: InputSnapshot, dir: string | null): void {
    const menu = this.menu!;
    const { A, B, START } = snap.pressed;
    // a button is for the line that is lit, also when the stick is pushed in the same moment
    if (menu.shown && (START || B)) this.pause(false);
    else if (menu.shown && A) this.run();
    else if (dir === 'down' || dir === 'up') {
      const rows = this.items.map((_, i) => i);
      menu.picked = turn(rows, menu.picked, dir === 'down' ? 1 : -1);
      menu.shown = false;
    }
  }

  private run(): void {
    const item = this.items[this.menu!.picked]!;
    this.pause(false);
    item.run();
  }
}
