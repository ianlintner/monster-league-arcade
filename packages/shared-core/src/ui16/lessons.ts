/**
 * Prompts for those who need them. Everybody sees what the buttons do on his first plays; after that
 * the field stays free, and the prompts come back for someone who hesitates.
 */
const LESSONS = 3;
/** Standing still for so many seconds looks like a question. */
const PUZZLED = 3;

export class Lessons {
  private readonly learnt = new Map<string, number>();
  private still = 0;

  /** Whether to show the prompts of this kind of play now. `acts` is any button or push. */
  shows(lesson: string, dt: number, acts: boolean): boolean {
    this.still = acts ? 0 : this.still + dt;
    return (this.learnt.get(lesson) ?? 0) < LESSONS || this.still > PUZZLED;
  }

  /** A play of this kind is over. */
  passed(lesson: string): void {
    this.still = 0;
    this.learnt.set(lesson, (this.learnt.get(lesson) ?? 0) + 1);
  }
}
