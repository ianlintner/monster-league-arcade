/** Load pictures as plain pixels. The only file of the stage, besides the screen, for browsers. */
import { assetUrl } from '../assets';
import type { FactionId } from '../factions';
import { OLD_CAST, type OldCast } from './oldCast';
import { cutProps, type PropBox, type PropPlaces } from './props';
import { readCharacter, type CharacterNote } from './characterSheet';
import type { Dressed, ImagePixels } from './pose';
import { SIZE_STEPS } from './sprites';
import { standIn } from './standIns';

async function fetched(path: string): Promise<Response> {
  const response = await fetch(assetUrl(path));
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  return response;
}

export async function loadPixels(path: string): Promise<ImagePixels> {
  const blob = await (await fetched(path)).blob();
  // Exact colours: no colour management, no blending with the clear parts.
  const bitmap = await createImageBitmap(blob, {
    colorSpaceConversion: 'none',
    premultiplyAlpha: 'none',
  });
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  const context = canvas.getContext('2d', { willReadFrequently: true })!;
  context.drawImage(bitmap, 0, 0);
  bitmap.close();
  return context.getImageData(0, 0, canvas.width, canvas.height);
}

export async function loadProps(): Promise<PropBox> {
  const [image, places] = await Promise.all([
    loadPixels('assets/stage/props.png'),
    fetched('assets/stage/props.json').then((r) => r.json() as Promise<PropPlaces>),
  ]);
  return cutProps(image, places);
}

/** One of today's teams, both kits. */
export async function loadStandIn(team: FactionId): Promise<Dressed & Pick<OldCast, 'zone'>> {
  const { sheet, repaint, zone } = OLD_CAST[team];
  const [home, away] = await Promise.all([
    loadPixels(`assets/sprites/${sheet}.png`),
    loadPixels(`assets/sprites/${sheet}-away.png`),
  ]);
  return { ...standIn(home, away, repaint), zone };
}

/** One of the new characters, by the name of its sheet, like `skeleton-qb`. */
export async function loadCharacter(name: string): Promise<Dressed> {
  const folder = 'assets/characters';
  const note = (await (await fetched(`${folder}/${name}.json`)).json()) as CharacterNote;
  const sheets = SIZE_STEPS.map((step) => loadPixels(`${folder}/${note.sizes[step]!.sheet}`));
  return readCharacter(note, await Promise.all(sheets));
}
