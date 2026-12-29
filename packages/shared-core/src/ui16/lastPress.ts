/**
 * A finger has closed the game and is still down when the page behind it comes up. When it lifts, the
 * browser takes that for a press on whatever lies under it now. That one press is for nobody.
 */
export function swallowPress(win: Window): void {
  const stop = (e: Event): void => {
    e.preventDefault();
    e.stopPropagation();
    forget();
  };
  const forget = (): void => {
    win.removeEventListener('click', stop, true);
    win.removeEventListener('pointerdown', forget, true);
    win.removeEventListener('keydown', forget, true);
  };
  win.addEventListener('click', stop, true);
  // no press has come of it: the next one is meant
  win.addEventListener('pointerdown', forget, true);
  win.addEventListener('keydown', forget, true);
}
