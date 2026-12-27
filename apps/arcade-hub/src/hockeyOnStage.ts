/** The hockey match on the new stage, which fills the window. Loaded only for `?look=new`. */
import { InputManager, mountTouchControls, type AudioManager } from '@monster-league/shared-core';
import { bootHockeyStage } from '@monster-league/hockey/stage';
import { asCpu, asFaction, parseSeed } from './hockeyUrl';
import { openStagePage } from './stagePage';

/** Start the match the address asks for. `humans=away` plays the away team. */
export async function startOnStage(audio: AudioManager): Promise<void> {
  const params = new URLSearchParams(location.search);
  const input = new InputManager();
  const pad = mountTouchControls({ input });
  const human = params.get('humans') === 'away' ? 'away' : 'home';
  await bootHockeyStage(openStagePage(pad), {
    config: {
      seed: parseSeed(params.get('seed')),
      homeFaction: asFaction(params.get('home'), 'nightstalkers'),
      awayFaction: asFaction(params.get('away'), 'ghouls'),
      humans: [human],
      homeCpu: asCpu(params.get('cpu'), 'easy'),
      awayCpu: asCpu(params.get('cpu'), 'normal'),
    },
    input,
    audio,
    touch: () => pad.offsetHeight > 0,
  });
}
