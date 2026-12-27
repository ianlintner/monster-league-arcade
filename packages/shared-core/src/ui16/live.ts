/**
 * Words for screen readers. The picture is one canvas, so everything that matters is also said in
 * hidden text: calm news politely, scores and results at once, and the current score in a line that
 * can be looked up at any time without being read out every second.
 */
export class LiveText {
  readonly root: HTMLElement;
  private readonly calm: HTMLElement;
  private readonly urgent: HTMLElement;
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
    this.root.append(this.score, this.calm, this.urgent);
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
    this.facts('');
  }

  /** The standing score line; never read out by itself. */
  facts(text: string): void {
    if (this.score.textContent !== text) this.score.textContent = text;
  }
}
