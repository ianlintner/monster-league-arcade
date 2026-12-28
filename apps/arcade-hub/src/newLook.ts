/**
 * The new look behind `?look=new`. Its code and its pictures are fetched when a match starts in it,
 * so they can fail to arrive, or hang. Nobody is left in front of an empty window then: the same
 * match starts in the ordinary look, and a line says why.
 */
import type { StartOnStage } from '@monster-league/shared-core/stage';
import { el } from '@monster-league/shared-core/ui';
import type { StagePage } from './stagePage';

/** Whether the address asks for the new look. Nothing links to it yet. */
export const wantsNewLook = (search: string): boolean =>
  new URLSearchParams(search).get('look') === 'new';

export interface StageMatch {
  /** The touch controls that lie over the picture. */
  readonly pad: HTMLElement;
  /** Fetch the code and the pictures. */
  readonly load: () => Promise<StartOnStage>;
  /** Start the same match in the ordinary look. */
  readonly instead: () => void;
}

/** Whoever has waited this long for the new look gets the ordinary one, which is there already. */
const PATIENCE_SECONDS = 30;

const NOTICE = 'look-notice';

/** Show a match on the new stage. Returns how to leave it, which works at any moment. */
export function showOnStage(match: StageMatch): () => void {
  // A line about the match before may not be true of this one.
  document.querySelector(`[data-testid="${NOTICE}"]`)?.remove();
  let left = false;
  const undo: (() => void)[] = [];
  const leave = (): void => {
    left = true;
    while (undo.length > 0) undo.pop()!();
  };
  const openPage = async (): Promise<StagePage | null> => {
    const { openStagePage } = await import('./stagePage');
    if (left) return null;
    const page = openStagePage(match.pad);
    undo.push(page.close);
    return page;
  };
  const open = async (): Promise<void> => {
    const [page, start] = await Promise.all([openPage(), match.load()]);
    // Left or given up on in the meantime. Even a start that is stopped at once would do harm: it
    // takes the controls from the match that runs by now.
    if (left || !page) return;
    undo.push(start(page));
    page.ready();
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
  const notice = el(
    'p',
    undefined,
    'The new look could not be loaded, so this match is in the ordinary one. Reload to try again.',
  );
  notice.dataset.testid = NOTICE;
  notice.setAttribute('role', 'status');
  notice.style.cssText =
    'position:fixed;top:0;left:0;right:0;z-index:990;margin:0;padding:10px 16px;' +
    'font-family:var(--gsn-font-terminal);text-align:center;pointer-events:none;' +
    'color:var(--gsn-void-black);background:var(--gsn-hellfire-amber);';
  document.body.append(notice);
  setTimeout(() => notice.remove(), NOTICE_SECONDS * 1000);
}
