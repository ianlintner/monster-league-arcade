/**
 * setupTiles — shared option tile / stat strip builders for the pre-match
 * setup screen (ML-LEAGUE L2). Extracted so setupScreen.ts stays under the
 * ARCHITECTURE.md ~400-line ceiling as the Players row lands.
 */
import { el } from '@monster-league/shared-core/ui';

export const PLAYER_OPTIONS: readonly { id: '1' | '2'; name: string; detail: string }[] = [
  { id: '1', name: '1P vs CPU', detail: 'Classic · CPU owns the away team' },
  { id: '2', name: '2P hot-seat', detail: 'P1 home · P2 away · CPU off' },
];

export function statDetail(
  species: string,
  stats: { speed: number; power: number; passing: number; defense: number },
): HTMLElement {
  const wrap = el('span', 'gsn-setup__tile-stats', `${species} · `);
  for (const [key, value] of Object.entries(stats)) {
    wrap.append(
      el(
        'span',
        'gsn-setup__stat',
        `${key.slice(0, 3).toUpperCase()} ${'▮'.repeat(value)}${'▯'.repeat(10 - value)}`,
      ),
    );
  }
  return wrap;
}

export function optionTile(
  testId: string,
  value: string,
  name: string,
  image: string | null,
  detail: HTMLElement,
  onPick: () => void,
): HTMLButtonElement {
  const tile = el('button', 'gsn-setup__tile');
  tile.type = 'button';
  tile.dataset.value = value;
  tile.dataset.testid = testId;
  if (image !== null) {
    const icon = el('img');
    icon.src = image;
    icon.alt = '';
    icon.decoding = 'async';
    tile.append(icon);
  }
  tile.append(el('span', 'gsn-setup__tile-name', name), detail);
  tile.addEventListener('click', onPick);
  return tile;
}
