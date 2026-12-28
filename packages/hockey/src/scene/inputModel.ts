/**
 * Hockey's controls on the shared InputManager: which keys press which button, and how a
 * finger on the ice becomes a stick direction. Pure data and maths; the manager holds every
 * key, finger and gamepad, so all of them follow one set of rules.
 *
 * SHOOT is A, PASS is B, CHECK is C (held it is turbo as well), SWITCH and TURBO are extras.
 * Tab, M, Enter and Escape are never the game's: they stay the page's.
 */
import { InputManager, KEY_MAPS, type KeyMap, type PlayerIndex } from '@monster-league/shared-core';
import type { Vec } from '../sim/types';

const [P1, P2] = [KEY_MAPS[0], KEY_MAPS[1]];
const NO_KEYS: KeyMap = { up: [], down: [], left: [], right: [], A: [], B: [], C: [], START: [] };

type KeyMaps = Record<PlayerIndex, KeyMap>;

/**
 * One player: WASD or arrows, with the arcade J / K / L buttons next to Space / E / Shift. The first
 * key of a button is the one that the picture names.
 */
export const SOLO_KEYS: KeyMaps = {
  0: {
    up: [...P1.up, ...P2.up],
    down: [...P1.down, ...P2.down],
    left: [...P1.left, ...P2.left],
    right: [...P1.right, ...P2.right],
    A: P1.A,
    B: [...P1.B, 'KeyE'],
    C: [...P1.C, 'ShiftLeft', 'ShiftRight'],
    START: P1.START,
    SWITCH: ['KeyQ'],
  },
  1: NO_KEYS,
};

/** Two players share the keyboard: the shared arcade maps for P1 and P2, no key in both. */
export const DUO_KEYS: KeyMaps = {
  0: { ...P1, B: [...P1.B, 'KeyE'], C: [...P1.C, 'ShiftLeft'], SWITCH: ['KeyQ'] },
  // Player two pauses with P or their own Start: Enter is what chooses on the pause menu.
  1: { ...P2, C: [...P2.C, 'ShiftRight'], START: [], SWITCH: ['KeyV'] },
};

/** The controls for one match. Touch and the pointer press player one's buttons. */
export function createHockeyInput(players: number): InputManager {
  return new InputManager(players > 1 ? DUO_KEYS : SOLO_KEYS);
}

/** A finger this close to the skater (in canvas pixels) means: stay here. */
const STEER_DEADZONE = 8;

/** The way from the skater to the finger, or null when there is nowhere to go. */
export function steerToward(finger: Vec | null, skater: Vec): Vec | null {
  if (!finger) return null;
  const [x, y] = [finger.x - skater.x, finger.y - skater.y];
  const far = Math.hypot(x, y);
  return far > STEER_DEADZONE ? { x: x / far, y: y / far } : null;
}
