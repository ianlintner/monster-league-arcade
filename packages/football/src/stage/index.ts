/**
 * The football game in the new look. Loaded only when the page asks for it, so the default look
 * carries none of it.
 */
import type { StartOnStage } from '@monster-league/shared-core/stage';
import { Visit, loadVisit, type VisitOptions } from './visit';

export type { VisitOptions } from './visit';

/** Fetch what the visit needs. Only the start touches anything that another match may be using. */
export async function loadFootballStage(options: VisitOptions): Promise<StartOnStage> {
  const art = await loadVisit(options);
  return (place) => {
    const visit = new Visit(place, options, art);
    return () => visit.end();
  };
}
