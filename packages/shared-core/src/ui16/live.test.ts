/** The hidden text: what is read out politely, what at once, and what only when somebody looks it up. */
import { describe, expect, it } from 'vitest';
import { LiveText } from './live';

const setUp = () => {
  const live = new LiveText();
  const part = (selector: string): Element => live.root.querySelector(selector)!;
  return {
    live,
    root: live.root,
    calm: part('[role="status"]'),
    urgent: part('[role="alert"][aria-live="assertive"]'),
    news: part('[data-testid="ui16-news"]'),
    actions: part('[data-testid="ui16-actions"]'),
    score: part('[data-testid="ui16-score"]'),
  };
};

describe('the hidden text', () => {
  it('reads choices and buttons politely, results and news at once, the score never by itself', () => {
    const { calm, urgent, news, actions, score } = setUp();
    expect(calm.getAttribute('aria-live')).toBe('polite');
    expect(actions.getAttribute('aria-live')).toBe('polite');
    expect(urgent).toBeTruthy();
    expect(news.getAttribute('role')).toBe('alert');
    expect(score.closest('[aria-live],[role="alert"],[role="status"]')).toBeNull();
  });

  it('has each kind of words in its own place, and only one sentence at a time', () => {
    const { live, calm, urgent, news, actions, score } = setUp();
    live.say('Call a play.');
    expect([calm.textContent, urgent.textContent]).toEqual(['Call a play.', '']);
    live.say('Final score.', true);
    expect([calm.textContent, urgent.textContent]).toEqual(['', 'Final score.']);
    live.news('Ghoul Gas is refused.');
    live.actions('J key: choose.');
    live.facts('Reapers 7.');
    expect([news.textContent, actions.textContent, score.textContent]).toEqual([
      'Ghoul Gas is refused.',
      'J key: choose.',
      'Reapers 7.',
    ]);
  });

  it('is empty once the screen is gone, and then says the same words again', () => {
    const { live, root, calm } = setUp();
    live.say('Call a play.');
    live.news('Ghoul Gas is refused.');
    live.actions('J key: choose.');
    live.facts('Reapers 7.');
    live.clear();
    expect(root.textContent).toBe('');
    live.say('Call a play.');
    expect(calm.textContent).toBe('Call a play.');
  });

  it('is not written again while the words are the same, or it would be read out in every frame', () => {
    const { live, calm, news, actions, score } = setUp();
    const write = (): void => {
      live.say('Call a play.');
      live.news('Ghoul Gas is refused.');
      live.actions('J key: choose.');
      live.facts('Reapers 7.');
    };
    write();
    const nodes = [calm, news, actions, score].map((el) => el.firstChild);
    expect(nodes.every((n) => n)).toBe(true);
    write();
    [calm, news, actions, score].forEach((el, i) => expect(el.firstChild === nodes[i]).toBe(true));
  });
});
