/** Deterministic scripted-minute benchmark shared with the scene debug hook. */
export interface BenchResult {
  frames: number;
  avgMs: number;
  p95Ms: number;
  maxMs: number;
  totalMs: number;
}

/** Run N fixed sim ticks plus real scene renders and report per-frame timings. */
export function runBench<T>(
  ticks: number,
  emptyFrame: () => T,
  stepFrame: (frame: T, index: number) => void,
  render: () => void,
): BenchResult {
  const samples: number[] = [];
  const start = performance.now();
  for (let i = 0; i < ticks; i++) {
    const t0 = performance.now();
    const frame = emptyFrame();
    stepFrame(frame, i);
    render();
    samples.push(performance.now() - t0);
  }
  const total = performance.now() - start;
  samples.sort((a, b) => a - b);
  return {
    frames: samples.length,
    avgMs: total / samples.length,
    p95Ms: samples[Math.floor(samples.length * 0.95)]!,
    maxMs: samples.at(-1)!,
    totalMs: total,
  };
}
