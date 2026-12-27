/**
 * FrameRecorder — samples real browser rAF intervals so the card's
 * "no frame above 33 ms during a scripted minute" can be measured in the
 * browser, not just in a synchronous sim loop. Kept free of Phaser so the
 * scene and the debug handle stay small.
 */
export const FRAME_SAMPLE_CAP = 4096;

export interface FrameStats {
  frames: number;
  maxMs: number;
  avgMs: number;
  p95Ms: number;
  over33: number;
}

export class FrameRecorder {
  private times: number[] = [];
  private last = 0;
  private count = 0;
  private rafId = 0;
  private readonly onFrame = (t: number): void => {
    if (this.last) {
      this.times.push(t - this.last);
      if (this.times.length > FRAME_SAMPLE_CAP) this.times.shift();
    }
    this.last = t;
    this.count++;
    this.rafId = requestAnimationFrame(this.onFrame);
  };

  start(): void {
    if (!this.rafId) this.rafId = requestAnimationFrame(this.onFrame);
  }

  stop(): void {
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.rafId = 0;
  }

  reset(): void {
    this.times = [];
    this.count = 0;
    this.last = 0;
  }

  /** Frames observed since start/reset and their raw intervals in ms. */
  snapshot(): { frames: number; intervals: number[] } {
    return { frames: this.count, intervals: [...this.times] };
  }

  /** Summary of collected intervals against a millisecond budget. */
  stats(budgetMs = 33): FrameStats {
    const ms = [...this.times].sort((a, b) => a - b);
    const total = ms.reduce((a, b) => a + b, 0);
    return {
      frames: ms.length,
      maxMs: ms.length ? ms[ms.length - 1]! : 0,
      avgMs: ms.length ? total / ms.length : 0,
      p95Ms: ms.length ? ms[Math.floor(ms.length * 0.95)]! : 0,
      over33: ms.filter((v) => v > budgetMs).length,
    };
  }
}
