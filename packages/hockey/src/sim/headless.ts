/** Printable entry point for the headless runner (bundled by scripts/hockey-headless.mjs). */
import { formatReport, runMatch, summarize } from './runner';
import type { MatchConfig } from './types';

export function printMatch(config: Partial<MatchConfig>): void {
  const report = summarize(runMatch({ config }));
  console.info(`Monster League Hockey — headless match (seed ${config.seed ?? 666})`);
  console.info(formatReport(report));
}
