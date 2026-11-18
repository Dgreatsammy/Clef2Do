// MIDI number of a written pitch. The one formula shared by playback (src/audio/timeline.ts) and by the
// part-relative reference register (src/music/solfa/register.ts, D-058), so the two cannot drift apart.
import type { Pitch } from './types.ts';

const STEP_SEMITONES: Readonly<Record<Pitch['step'], number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** MIDI number, C4 = 60. May be fractional for microtonal alter values. */
export function midiNumber(pitch: Pitch): number {
  return (pitch.octave + 1) * 12 + STEP_SEMITONES[pitch.step] + pitch.alter;
}
