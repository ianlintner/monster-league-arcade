/** The little that the match scene needs of Phaser when the stage draws the match, for tests. */
type Listener = () => void;

class Events {
  private readonly listeners = new Map<string, Set<Listener>>();

  once(name: string, listener: Listener): void {
    const known = this.listeners.get(name) ?? new Set();
    this.listeners.set(name, known.add(listener));
  }

  off(name: string, listener: Listener): void {
    this.listeners.get(name)?.delete(listener);
  }

  emit(name: string): void {
    const called = [...(this.listeners.get(name) ?? [])];
    this.listeners.delete(name);
    for (const listener of called) listener();
  }
}

export class Scene {
  readonly events = new Events();
}

export const CANVAS = 1;
export const Scale = { NONE: 0 };
export const Core = { Events: { DESTROY: 'destroy' } };

interface Running extends Scene {
  create(): void;
  update(time: number, delta: number): void;
}

/** Runs one scene. The test lets its frames pass, and like Phaser it needs one to get going. */
export class Game {
  /** The one that was started last, until it is destroyed. */
  static running: Game | null = null;
  readonly events = new Events();
  scene: Running | null = null;
  private readonly make: new () => Running;

  constructor({ scene }: { scene: new () => Running }) {
    this.make = scene;
    Game.running = this;
  }

  step(time: number, delta: number): void {
    if (this.scene) this.scene.update(time, delta);
    else (this.scene = new this.make()).create();
  }

  destroy(): void {
    if (Game.running === this) Game.running = null;
    this.scene?.events.emit('shutdown');
    this.events.emit('destroy');
  }
}
