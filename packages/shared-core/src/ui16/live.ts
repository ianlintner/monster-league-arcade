const write = (el: HTMLElement, text: string): void => {
  if (el.textContent !== text) el.textContent = text;
};

/**
 * Words for screen readers. The picture is one canvas, so everything on it is also said in hidden
 * text: what can be chosen politely, results at once, what the buttons do in a line of its own that
 * is not repeated with every step, and the current score in one that is never read out by itself.
 */
export class LiveText {
  readonly root: HTMLElement;
  private readonly calm: HTMLElement;
  private readonly urgent: HTMLElement;
  private readonly flash: HTMLElement;
  private readonly buttons: HTMLElement;
  private readonly score: HTMLElement;
  private last = '';

  constructor(doc: Document = document) {
    this.root = doc.createElement('div');
    this.root.dataset.testid = 'ui16-live';
    this.root.style.cssText =
      'position:absolute;width:1px;height:1px;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap';
    this.score = doc.createElement('p');
    this.score.dataset.testid = 'ui16-score';
    this.calm = doc.createElement('div');
    this.calm.setAttribute('role', 'status');
    this.calm.setAttribute('aria-live', 'polite');
    this.urgent = doc.createElement('div');
    this.urgent.setAttribute('role', 'alert');
    this.urgent.setAttribute('aria-live', 'assertive');
    this.flash = doc.createElement('div');
    this.flash.dataset.testid = 'ui16-news';
    this.flash.setAttribute('role', 'alert');
    this.buttons = doc.createElement('div');
    this.buttons.dataset.testid = 'ui16-actions';
    this.buttons.setAttribute('aria-live', 'polite');
    this.root.append(this.score, this.flash, this.calm, this.urgent, this.buttons);
  }

  /** Say something new; the same words twice in a row stay silent. */
  say(text: string, now = false): void {
    if (text === this.last) return;
    this.last = text;
    (now ? this.urgent : this.calm).textContent = text;
    (now ? this.calm : this.urgent).textContent = '';
  }

  /** The screen these words belong to is gone. */
  clear(): void {
    this.say('');
    this.news('');
    this.actions('');
    this.facts('');
  }

  /** What became of the last press, said at once and on its own. */
  news(text: string): void {
    write(this.flash, text);
  }

  /** What the buttons do; said when a screen opens and when another device is taken up. */
  actions(text: string): void {
    write(this.buttons, text);
  }

  /** The standing score line; never read out by itself. */
  facts(text: string): void {
    write(this.score, text);
  }
}
