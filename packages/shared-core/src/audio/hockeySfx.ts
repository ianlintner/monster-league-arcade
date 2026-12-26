/**
 * Hockey SFX voices for the shared Genesis synthesiser.
 *
 * Kept in its own file so the synth core stays under the repo's max-lines
 * budget. `HockeyVoices` is the narrow set of synth primitives the cues use;
 * `GenesisSynth` passes itself (structurally) plus the current time and SFX bus.
 */
import type { SfxId } from './GenesisSynth';

export type HockeySfxId = Extract<
  SfxId,
  'ice-skate' | 'puck-pass' | 'puck-shot' | 'post-clang' | 'glove-save' | 'arena-horn'
>;

export const HOCKEY_SFX_IDS: readonly HockeySfxId[] = [
  'ice-skate',
  'puck-pass',
  'puck-shot',
  'post-clang',
  'glove-save',
  'arena-horn',
];

export interface HockeyVoices {
  osc(
    type: OscillatorType,
    hz: number,
    t: number,
    dur: number,
    peak: number,
    dest: AudioNode,
    isBgm: boolean,
  ): OscillatorNode;
  noise(
    t: number,
    dur: number,
    peak: number,
    cutoff: number,
    dest: AudioNode,
    isBgm: boolean,
    filterType?: BiquadFilterType,
    sweepTo?: number,
  ): void;
  fmVoice(
    hz: number,
    ratio: number,
    index: number,
    t: number,
    dur: number,
    peak: number,
    dest: AudioNode,
    isBgm: boolean,
    carrierType: OscillatorType,
  ): OscillatorNode;
  midiToHz(midi: number): number;
}

/** True when this id belongs to the hockey cue family. */
export function isHockeySfx(id: SfxId): id is HockeySfxId {
  return (HOCKEY_SFX_IDS as readonly SfxId[]).includes(id);
}

/** Play one hockey cue through the synth primitives. */
export function playHockeySfx(v: HockeyVoices, id: HockeySfxId, t: number, d: AudioNode): void {
  switch (id) {
    case 'ice-skate':
      v.noise(t, 0.18, 0.18, 5200, d, false, 'bandpass', 1800);
      break;
    case 'puck-pass':
      v.osc('triangle', 640, t, 0.07, 0.28, d, false);
      v.noise(t, 0.12, 0.12, 1100, d, false, 'bandpass', 2600);
      break;
    case 'puck-shot': {
      const o = v.fmVoice(180, 1.5, 3, t, 0.32, 0.45, d, false, 'sawtooth');
      o.frequency.exponentialRampToValueAtTime(760, t + 0.28);
      v.noise(t, 0.09, 0.3, 2000, d, false, 'lowpass');
      break;
    }
    case 'post-clang':
      v.fmVoice(1180, 2.41, 6, t, 0.7, 0.3, d, false, 'sine');
      v.fmVoice(1770, 1.73, 4, t + 0.006, 0.5, 0.18, d, false, 'sine');
      break;
    case 'glove-save':
      v.osc('sine', 210, t, 0.16, 0.4, d, false).frequency.exponentialRampToValueAtTime(
        90,
        t + 0.14,
      );
      v.noise(t + 0.02, 0.16, 0.16, 1700, d, false, 'lowpass');
      break;
    case 'arena-horn': {
      const a = v.osc('sawtooth', v.midiToHz(52), t, 1.1, 0.24, d, false);
      v.osc('sawtooth', v.midiToHz(59), t, 1.1, 0.2, d, false);
      a.frequency.setValueAtTime(v.midiToHz(52), t + 0.9);
      break;
    }
  }
}
