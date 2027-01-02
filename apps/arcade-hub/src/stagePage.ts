/** The page around a match on the new stage: the picture fills the window. Loaded only for it. */
import type { StagePlace } from '@monster-league/shared-core/stage';
import './stagePage.css';

export interface StagePage extends StagePlace {
  /** The match is there: take the word away that filled the wait. */
  ready(): void;
  /** Give the window back to the page. */
  close(): void;
}

/** Open a full window for the match. */
export function openStagePage(): StagePage {
  const host = document.createElement('div');
  host.className = 'stage-host';
  const wait = document.createElement('p');
  wait.className = 'stage-host__wait';
  wait.setAttribute('role', 'status');
  wait.textContent = 'LOADING';
  host.append(wait);
  document.body.append(host);
  document.body.classList.add('stage-live');
  // A line of the pause menu that leaves the match takes the picture away while the finger is still
  // on it. Lifting it would be a tap on whatever the page shows there by then.
  host.addEventListener('touchend', (event) => {
    if (!host.isConnected) event.preventDefault();
  });
  return {
    host,
    ready: () => wait.remove(),
    close: () => {
      host.remove();
      document.body.classList.remove('stage-live');
    },
  };
}
