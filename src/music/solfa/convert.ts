// Sole entry point of the movable-do engine (D-005, D-011, D-034).
// Output is display-neutral: scale degree + chromatic alteration, never syllable strings.
// Pure and synchronous; never mutates its input.
import type { KeySignature, NoteEvent, Pitch, Score } from '../types.ts';
import { majorDegree, majorTonic, minorTonic } from './majorKey.ts';
import { compactSyllableFor } from './syllables.ts';

export type SolfaResult =
  | {
      kind: 'degree';
      degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
      /** Semitones relative to the diatonic pitch of that degree (0 = diatonic). */
      alteration: number;
      /** True when the key's mode was 'unknown' and was converted as major (D-034). */
      modeAssumed: boolean;
    }
  | { kind: 'unsupported'; reason: 'minor-key' | 'microtonal' };

export interface SolfaRest {
  kind: 'rest';
}

/** Unresolved time (D-044): no pitch, so no sol-fa, and not a rest. */
export interface SolfaUnresolved {
  kind: 'unresolved';
}

/** A note's sol-fa result; `chordTones` holds the results of the further tones of a chord, in file order (D-048). */
export type SolfaNote = SolfaResult & { chordTones?: SolfaResult[] };

export type SolfaEvent = SolfaNote | SolfaRest | SolfaUnresolved;

/** Parallel to BeatCell: events[i] corresponds to Score cell events[i]. */
export interface SolfaBeatCell {
  beatIndex: number;
  events: SolfaEvent[];
}

/** Parallel to Measure. */
export interface SolfaMeasure {
  number: string;
  beatCells: SolfaBeatCell[];
}

/** Parallel to Part. */
export interface SolfaPart {
  id: string;
  measures: SolfaMeasure[];
}

/** parts[i].measures[j].beatCells[k].events[m] corresponds to the same indices in the Score. */
export interface SolfaScore {
  parts: SolfaPart[];
}

export function solfaForPitch(pitch: Pitch, key: KeySignature): SolfaResult {
  if (key.mode === 'minor') return { kind: 'unsupported', reason: 'minor-key' };
  if (!Number.isInteger(pitch.alter)) return { kind: 'unsupported', reason: 'microtonal' };
  const { degree, alteration } = majorDegree(pitch, majorTonic(key.fifths));
  return { kind: 'degree', degree, alteration, modeAssumed: key.mode === 'unknown' };
}

/**
 * Result for the COMPACT style (D-054). Same engine (majorDegree), different reference for minor:
 * a minor key is read Do-based on its minor tonic, so natural minor is d r moh f s loh toh d. Major and
 * unknown mode are read as major, as solfaForPitch does. The standard style never calls this.
 */
export type CompactSolfaResult =
  | { kind: 'syllable'; syllable: string; degree: number; alteration: number; modeAssumed: boolean }
  | { kind: 'not-yet-supported'; reason: 'no-approved-syllable'; degree: number; alteration: number }
  | { kind: 'microtonal' };

export function compactSolfaForPitch(pitch: Pitch, key: KeySignature): CompactSolfaResult {
  if (!Number.isInteger(pitch.alter)) return { kind: 'microtonal' };
  const tonic = key.mode === 'minor' ? minorTonic(key.fifths) : majorTonic(key.fifths);
  const { degree, alteration } = majorDegree(pitch, tonic);
  const syllable = compactSyllableFor(degree, alteration);
  if (syllable === null) return { kind: 'not-yet-supported', reason: 'no-approved-syllable', degree, alteration };
  return { kind: 'syllable', syllable, degree, alteration, modeAssumed: key.mode === 'unknown' };
}

function solfaForNote(event: NoteEvent, key: KeySignature): SolfaNote {
  const first = solfaForPitch(event.pitch, key);
  if (event.chordTones === undefined || event.chordTones.length === 0) return first;
  return { ...first, chordTones: event.chordTones.map((t) => solfaForPitch(t.pitch, key)) };
}

export function solfaForScore(score: Score): SolfaScore {
  return {
    parts: score.parts.map((part) => ({
      id: part.id,
      measures: part.measures.map((measure) => ({
        number: measure.number,
        beatCells: measure.beatCells.map((cell) => ({
          beatIndex: cell.beatIndex,
          events: cell.events.map((event): SolfaEvent =>
            event.kind === 'note' ? solfaForNote(event, measure.activeKey) : { kind: event.kind },
          ),
        })),
      })),
    })),
  };
}
