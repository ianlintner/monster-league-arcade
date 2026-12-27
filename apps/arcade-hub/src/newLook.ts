/**
 * The new look behind `?look=new`. Its code and its pictures are fetched when a match starts in it,
 * so they can fail to arrive, or hang. Nobody is left in front of an empty window then: the same
 * match starts in the ordinary look, and a line says why.
 */
import type { StagePlace } from '@monster-league/shared-core/stage';
import { el } from '@monster-league/shared-core/ui';

/** Whether the address asks for the new look. Nothing links to it yet. */
export const wantsNewLook = (search: string): boolean =>
  new URLSearchParams(search).get('look') === 'new';

export interface StageMatch<Code> {
  /** The touch controls that lie over the picture. */
  readonly pad: HTMLElement;
  /** Fetch the code of the match. */
  readonly load: () => Promise<Code>;
  /** Fetch the pictures and start. Tells how to stop the match again. */
  readonly start: (code: Code, place: StagePlace) => Promise<() => void>;
  /** Start the same match in the ordinary look. */
  readonly instead: () => void;
}

/** Whoever has waited this long for the new look gets the ordinary one, which is there already. */
const PATIENCE_SECONDS = 30;

/** Show a match on the new stage. Returns how to leave it, which works at any moment. */
export function showOnStage<Code>(match: StageMatch<Code>): () => void {
  let left = false;
  const undo: (() => void)[] = [];
  const leave = (): void => {
    left = true;
    while (undo.length > 0) undo.pop()!();
  };
  const open = async (): Promise<void> => {
    const [{ openStagePage }, code] = await Promise.all([import('./stagePage'), match.load()]);
    if (left) return;
    const page = openStagePage(match.pad);
    undo.push(page.close);
    const stop = await match.start(code, page);
    page.ready();
    // Left while the pictures were loading: do not play on unseen.
    if (left) stop();
    else undo.push(stop);
  };
  const tooLate = new Promise<never>((_, giveUp) => {
    const error = new Error(`nothing after ${PATIENCE_SECONDS} seconds`);
    setTimeout(() => giveUp(error), PATIENCE_SECONDS * 1000);
  });
  Promise.race([open(), tooLate]).catch((error: unknown) => {
    if (left) return;
    console.warn('The new look could not be loaded:', error);
    leave();
    tellWhy();
    match.instead();
  });
  return leave;
}

const NOTICE_SECONDS = 8;

/** The style is here and not in the new look's own sheet, which may be what is missing. */
function tellWhy(): void {
  document.querySelector('[data-testid="look-notice"]')?.remove();
  const notice = el(
    'p',
    undefined,
    'The new look could not be loaded, so this match is in the ordinary one. Reload to try again.',
  );
  notice.dataset.testid = 'look-notice';
  notice.setAttribute('role', 'status');
  notice.style.cssText =
    'position:fixed;top:0;left:0;right:0;z-index:990;margin:0;padding:10px 16px;' +
    'font-family:var(--gsn-font-terminal);text-align:center;pointer-events:none;' +
    'color:var(--gsn-void-black);background:var(--gsn-hellfire-amber);';
  document.body.append(notice);
  setTimeout(() => notice.remove(), NOTICE_SECONDS * 1000);
}
