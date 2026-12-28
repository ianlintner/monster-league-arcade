/** Loads the painted pictures of the kit. A missing picture draws nothing and never stops a screen. */
import { assetUrl } from '../assets';
import { decodePng } from './png';
import type { Bitmap } from './surface';

export type ReadFile = (name: string) => Promise<Uint8Array<ArrayBuffer>>;

const fromSite: ReadFile = async (name) => {
  const res = await fetch(assetUrl(`assets/ui16/${name}.png`));
  if (!res.ok) throw new Error(`${name}: ${res.status}`);
  return new Uint8Array(await res.arrayBuffer());
};

export class Art {
  private readonly pictures = new Map<string, Bitmap>();
  private readonly waiting = new Map<string, Promise<void>>();
  private readonly read: ReadFile;

  constructor(read: ReadFile = fromSite) {
    this.read = read;
  }

  get(name: string): Bitmap | null {
    return this.pictures.get(name) ?? null;
  }

  /** Load what is not there yet, and fail when anything is missing, for a match that needs all of it. */
  async need(names: readonly string[]): Promise<this> {
    await this.load(names);
    const missing = names.filter((name) => this.get(name) === null);
    if (missing.length > 0) throw new Error(`Pictures are missing: ${missing.join(', ')}`);
    return this;
  }

  put(name: string, picture: Bitmap): void {
    this.pictures.set(name, picture);
  }

  /** Load what is not there yet. Failures are reported once and skipped. */
  async load(names: readonly string[]): Promise<void> {
    await Promise.all(
      names.map((name) => {
        if (this.pictures.has(name)) return undefined;
        let job = this.waiting.get(name);
        if (!job) {
          job = this.read(name)
            .then(decodePng)
            .then((p) => this.put(name, p))
            .catch((e: unknown) => console.warn(`Picture not loaded: ${name}`, e));
          this.waiting.set(name, job);
        }
        return job;
      }),
    );
  }
}
