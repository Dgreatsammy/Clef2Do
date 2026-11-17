// When a tie actually joins two notes (D-036 item 3). Pure: no DOM or Web Audio.
// The playback timeline and the score view both use this rule, so a note is shown as tied exactly
// when playback holds it on from the previous note instead of sounding it again.
// A chord (D-048) ties tone by tone: each tone continues only the tone of the same pitch before it.
import type { NoteEvent, Pitch, ScoreEvent } from './types.ts';

export function samePitch(a: Pitch, b: Pitch): boolean {
  return a.step === b.step && a.alter === b.alter && a.octave === b.octave;
}

/** One sounding tone of a note event and its tie flags. */
export interface Tone {
  pitch: Pitch;
  tieStart: boolean;
  tieStop: boolean;
}

/** Every tone of the event: the first pitch, then the chord tones in file order (D-048). */
export function tonesOf(event: NoteEvent): Tone[] {
  return [{ pitch: event.pitch, tieStart: event.tieStart, tieStop: event.tieStop }, ...(event.chordTones ?? [])];
}

/**
 * True when `tone` continues a tie from `previous`, the event just before it in the same part
 * (across barlines): the tone ends a tie, and `previous` is a note with a tone at the same pitch
 * that starts a tie. A rest, unresolved time (D-044), an untied tone or a different pitch in
 * between ends the chain, and the tone is then sounded as a new note.
 */
export function toneContinuesTie(previous: ScoreEvent | null, tone: Tone): boolean {
  return (
    tone.tieStop &&
    previous !== null &&
    previous.kind === 'note' &&
    tonesOf(previous).some((p) => p.tieStart && samePitch(p.pitch, tone.pitch))
  );
}

/** True when at least one tone of `event` continues a tie from `previous` (single notes: the one tone). */
export function continuesTie(previous: ScoreEvent | null, event: NoteEvent): boolean {
  return tonesOf(event).some((t) => toneContinuesTie(previous, t));
}
