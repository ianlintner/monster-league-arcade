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
