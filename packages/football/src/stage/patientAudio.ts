/**
 * The sounds of a match, told at the right moment. The match knows how a kick ends as soon as it has
 * left the foot, but the crowd must not roar before the ball is between the posts.
 */
import { MatchAudio, type AudioCue } from '../scenes/matchAudio';

export class PatientAudio extends MatchAudio {
  /** What the match had to say since the last picture. */
  private fresh: AudioCue[] = [];
  private readonly later: { readonly cue: AudioCue; left: number }[] = [];

  /** It waits until the picture is done: only then it is clear how long. */
  override play(cue: AudioCue): void {
    this.fresh.push(cue);
  }

  /** At once, for what can be seen right now. */
  atOnce(id: AudioCue['sfx'][number]): void {
    super.play({ sfx: [id], voice: null });
  }

  /** `dt` seconds have passed. What is new is told after `wait` seconds. */
  follow(dt: number, wait = 0): void {
    for (const one of this.later) one.left -= dt;
    this.later.push(...this.fresh.map((cue) => ({ cue, left: wait })));
    this.fresh = [];
    while (this.later.length > 0 && this.later[0]!.left <= 0) super.play(this.later.shift()!.cue);
  }

  /** The match it belongs to is gone: what was still to be said stays unsaid. */
  drop(): void {
    this.fresh = [];
    this.later.length = 0;
  }

  /** Nobody waits any longer. */
  hurry(): void {
    for (const one of this.later) one.left = 0;
  }
}
