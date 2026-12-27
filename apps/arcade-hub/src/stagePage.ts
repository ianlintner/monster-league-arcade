/** The page around a match on the new stage: the picture fills the window. Loaded only for it. */
import { NO_COVER, type Cover, type StagePlace } from '@monster-league/shared-core/stage';
import './stagePage.css';

export interface StagePage extends StagePlace {
  /** The match is there: take the word away that filled the wait. */
  ready(): void;
  /** Give the window back to the page. */
  close(): void;
}

/**
 * What the touch pad covers of the picture in `host`: held upright the whole lower edge, held
 * sideways only both corners.
 */
function coverOf(pad: HTMLElement, host: HTMLElement): Cover {
  if (pad.offsetHeight === 0) return NO_COVER;
  const picture = host.getBoundingClientRect();
  if (picture.height > picture.width) {
    return { bottom: Math.max(0, picture.bottom - pad.getBoundingClientRect().top) };
  }
  const [stick, buttons] = [...pad.children].map((part) => part.getBoundingClientRect());
  if (!stick || !buttons) return NO_COVER;
  return {
    bottom: 0,
    left: { width: stick.right - picture.left, height: picture.bottom - stick.top },
    right: { width: picture.right - buttons.left, height: picture.bottom - buttons.top },
  };
}

/** Open a full window for the match. `pad` are the touch controls that may lie over it. */
export function openStagePage(pad: HTMLElement): StagePage {
  const host = document.createElement('div');
  host.className = 'stage-host';
  const wait = document.createElement('p');
  wait.className = 'stage-host__wait';
  wait.setAttribute('role', 'status');
  wait.textContent = 'LOADING';
  host.append(wait);
  document.body.append(host);
  document.body.classList.add('stage-live');
  // A button that leaves the match takes the pad away while the finger is still on it. Lifting it
  // would be a tap on whatever the page shows there by then.
  pad.addEventListener('touchend', (event) => {
    if (!pad.isConnected) event.preventDefault();
  });
  return {
    host,
    covered: () => coverOf(pad, host),
    ready: () => wait.remove(),
    close: () => {
      host.remove();
      document.body.classList.remove('stage-live');
    },
  };
}
