import { describe, expect, it } from 'vitest';
import { createHockeyInput, DUO_KEYS, SOLO_KEYS, steerToward } from './inputModel';

const codes = (map: (typeof SOLO_KEYS)[0]): string[] => Object.values(map).flat() as string[];

describe('hockey controls', () => {
  it('one player has WASD and the arrows, and two keys for every order', () => {
    const input = createHockeyInput(1);
    for (const code of ['KeyD', 'ArrowRight']) {
      input.setKey(code, true);
      expect(input.poll(0)).toMatchObject({ x: 1, y: 0 });
      input.setKey(code, false);
    }
    const orders = { A: ['Space', 'KeyJ'], B: ['KeyE', 'KeyK'], C: ['ShiftLeft', 'KeyL'] };
    for (const [button, keys] of Object.entries(orders))
      for (const code of keys) {
        input.setKey(code, true);
        input.setKey(code, false);
        expect(input.poll(0).pressed[button as 'A' | 'B' | 'C'], code).toBe(true);
      }
    input.setKey('KeyQ', true);
    expect(input.poll(0).pressed.SWITCH).toBe(true);
  });

  it('two players on one keyboard never share a key', () => {
    const [one, two] = [codes(DUO_KEYS[0]), codes(DUO_KEYS[1])];
    expect(one.filter((code) => two.includes(code))).toEqual([]);
    const input = createHockeyInput(2);
    input.setKey('KeyW', true);
    input.setKey('ArrowDown', true);
    input.setKey('KeyC', true);
    const [a, b] = [input.poll(0), input.poll(1)];
    expect(a).toMatchObject({ x: 0, y: -1, buttons: { C: false } });
    expect(b).toMatchObject({ x: 0, y: 1, buttons: { C: true } });
  });

  it('leaves the page its own keys', () => {
    for (const map of [SOLO_KEYS[0], SOLO_KEYS[1], DUO_KEYS[0], DUO_KEYS[1]])
      for (const code of ['Tab', 'KeyM', 'Enter', 'Escape']) expect(codes(map)).not.toContain(code);
  });

  it('a finger on the ice leads the skater to it, and holds still on top of it', () => {
    expect(steerToward({ x: 130, y: 60 }, { x: 100, y: 20 })).toEqual({ x: 0.6, y: 0.8 });
    expect(steerToward({ x: 104, y: 23 }, { x: 100, y: 20 })).toBeNull();
    expect(steerToward(null, { x: 100, y: 20 })).toBeNull();
  });
});
