/**
 * The wait after a whistle. Any button cuts it short, but a ball that is still in the air comes down
 * first, and is seen there.
 */
import { BUSY, SEEN } from './rhythm';

export class Lull {
  private since = 0;
  /** Seconds from the whistle until a kick has come down. */
  private flight = 0;
  private wanted = false;

  /** The whistle blew at `now`. */
  begin(now: number): void {
    [this.since, this.flight, this.wanted] = [now, 0, false];
  }

  /** A kick is in the air for `seconds` from the whistle. Returns them. */
  kick(seconds: number): number {
    this.flight = seconds;
    return seconds;
  }

  /** Somebody wants to go on. A thumb that was still busy with the play does not count. */
  cut(now: number): void {
    this.wanted ||= now - this.since >= BUSY;
  }

  /** Whether the wait ends now, on somebody's wish. Says so once. */
  ends(now: number): boolean {
    if (!this.wanted || now - this.since < (this.flight && this.flight + SEEN)) return false;
    this.wanted = false;
    return true;
  }
}
