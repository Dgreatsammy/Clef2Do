// Recorded Choir (Baseline): which notes of a score lie outside what its singers recorded. Information only.
//
// The approved baseline plays every note: a note that no singer recorded is made from the nearest recorded note by
// resampling (a larger pitch shift, so the voice sounds higher- or lower-formanted than the singer). This module does not
// change that. It counts, per part, the notes that are more than RANGE_LIMIT semitones from every scale or arpeggio note one
// of the part's two singers recorded, so the player can be told that those notes rely on a large pitch shift.
//
// RANGE_LIMIT is the baseline's own MAX_SHIFT: the limit it applies to the first note of a recorded run (and ignores for
// isolated notes). The count needs only the score and the bank header, so it is known before Play and costs no audio work.
import { chooseVoiceType } from '../choirVoice.ts';
import type { PartVoice, Timeline } from '../types.ts';
import { MAX_SHIFT, SINGERS, type PartName } from './baseline.ts';
import { midiOfFrequency } from './plan.ts';

export const RANGE_LIMIT = MAX_SHIFT;

export interface PartRange {
  readonly partIndex: number;
  /** The recorded voice type that plays the part. */
  readonly voiceType: PartName;
  /** Notes in the part. */
  readonly notes: number;
  /** Notes more than RANGE_LIMIT semitones from every recorded note of at least one of the part's singers. */
  readonly beyond: number;
  /** The largest such distance in semitones (0 if none): about the largest pitch shift the part needs. */
  readonly maxDistance: number;
  /** Lowest and highest note of the part beyond the range (MIDI), or null. */
  readonly lowest: number | null;
  readonly highest: number | null;
}

/** Semitones from `midi` to the nearest recorded pitch (Infinity if the singer has none). */
function distance(midi: number, recorded: readonly number[]): number {
  let best = Number.POSITIVE_INFINITY;
  for (const r of recorded) best = Math.min(best, Math.abs(midi - r));
  return best;
}

export function rangeReport(timeline: Timeline, partVoices: readonly PartVoice[], singerMidis: Readonly<Record<string, readonly number[]>>): PartRange[] {
  return timeline.parts.map((part, partIndex) => {
    const voiceType = chooseVoiceType(partVoices[partIndex], part.notes.map((n) => n.frequency)) as PartName;
    const singers = SINGERS[voiceType];
    let beyond = 0;
    let maxDistance = 0;
    let lowest: number | null = null;
    let highest: number | null = null;
    for (const note of part.notes) {
      const midi = midiOfFrequency(note.frequency);
      const d = Math.max(...singers.map((id) => distance(midi, singerMidis[id] ?? [])));
      if (d > RANGE_LIMIT + 1e-9) {
        beyond += 1;
        maxDistance = Math.max(maxDistance, d);
        lowest = lowest === null ? midi : Math.min(lowest, midi);
        highest = highest === null ? midi : Math.max(highest, midi);
      }
    }
    return { partIndex, voiceType, notes: part.notes.length, beyond, maxDistance, lowest, highest };
  });
}

const NAMES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
/** Scientific pitch name of a MIDI note (60 = C4), with the flats and sharps used in the report. */
export const pitchName = (midi: number): string => `${NAMES[((midi % 12) + 12) % 12] ?? '?'}${Math.floor(midi / 12) - 1}`;
