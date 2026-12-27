/** The page around a match on the new stage: the picture fills the window. Loaded only for it. */
import type { StagePlace } from '@monster-league/shared-core/stage';
import './stagePage.css';

export interface StagePage extends StagePlace {
  /** Give the window back to the page. */
  close(): void;
}

/** Open a full window for the match. `pad` are the touch controls that may lie over it. */
export function openStagePage(pad: HTMLElement): StagePage {
  const host = document.createElement('div');
  host.className = 'stage-host';
  document.body.append(host);
  document.body.classList.add('stage-live');
  return {
    host,
    // Held upright, the touch pad covers the bottom; held sideways only the two corners.
    covered: () =>
      pad.offsetHeight > 0 && window.innerHeight > window.innerWidth
        ? window.innerHeight - pad.getBoundingClientRect().top
        : 0,
    close: () => {
      host.remove();
      document.body.classList.remove('stage-live');
    },
  };
}
