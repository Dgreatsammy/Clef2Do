// Sole entry point of the movable-do engine (D-005, D-011, D-034).
// Output is display-neutral: scale degree + chromatic alteration, never syllable strings.
// Pure and synchronous; never mutates its input.
import type { KeySignature, NoteEvent, PartTranspose, Pitch, Score } from '../types.ts';
import { majorDegree, majorTonic } from './majorKey.ts';
import { compactSyllableFor } from './syllables.ts';
import { partReferenceMedian, registerOf, referenceTonic } from './register.ts';
import type { RegisterOptions } from './register.ts';

export type SolfaResult =
  | {
      kind: 'degree';
      degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
      /** Semitones relative to the diatonic pitch of that degree (0 = diatonic). */
      alteration: number;
      /** True when the key's mode was 'unknown' and was converted as major (D-034). */
      modeAssumed: boolean;
      /** Octaves from the reference register (D-058): 0 = unmarked, +1 = d', -1 = d,. Never changes degree or alteration. */
      register: number;
    }
  | { kind: 'unsupported'; reason: 'minor-key' | 'microtonal'; register: number };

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

/** `transpose` is the part's <transpose> (D-050): the register is then that of the sounding pitch. */
export interface SolfaOptions {
  transpose?: PartTranspose | undefined;
  /** The part's reference median (partReferenceMedian, D-058). Production paths always pass it. */
  referenceMedian?: number | undefined;
}

export function solfaForPitch(pitch: Pitch, key: KeySignature, options: SolfaOptions = {}): SolfaResult {
  const letter: RegisterOptions = { ...options, spelling: 'letter' };
  if (key.mode === 'minor') return { kind: 'unsupported', reason: 'minor-key', register: registerOf(pitch, key, letter) };
  if (!Number.isInteger(pitch.alter)) return { kind: 'unsupported', reason: 'microtonal', register: registerOf(pitch, key, letter) };
  const { degree, alteration } = majorDegree(pitch, majorTonic(key.fifths));
  return { kind: 'degree', degree, alteration, modeAssumed: key.mode === 'unknown', register: registerOf(pitch, key, options) };
}

/**
 * Result for the COMPACT style (D-054). Same engine (majorDegree), different reference for minor:
 * a minor key is read Do-based on its minor tonic, so natural minor is d r moh f s loh toh d. Major and
 * unknown mode are read as major, as solfaForPitch does. The standard style never calls this.
 */
export type CompactSolfaResult =
  | { kind: 'syllable'; syllable: string; degree: number; alteration: number; modeAssumed: boolean; register: number }
  | { kind: 'not-yet-supported'; reason: 'no-approved-syllable'; degree: number; alteration: number; register: number }
  | { kind: 'microtonal'; register: number };

export function compactSolfaForPitch(pitch: Pitch, key: KeySignature, options: SolfaOptions = {}): CompactSolfaResult {
  if (!Number.isInteger(pitch.alter)) return { kind: 'microtonal', register: registerOf(pitch, key, { ...options, spelling: 'letter' }) };
  const tonic = referenceTonic(key);
  const { degree, alteration } = majorDegree(pitch, tonic);
  const syllable = compactSyllableFor(degree, alteration);
  const register = registerOf(pitch, key, options);
  if (syllable === null) return { kind: 'not-yet-supported', reason: 'no-approved-syllable', degree, alteration, register };
  return { kind: 'syllable', syllable, degree, alteration, modeAssumed: key.mode === 'unknown', register };
}

function solfaForNote(event: NoteEvent, key: KeySignature, options: SolfaOptions): SolfaNote {
  const first = solfaForPitch(event.pitch, key, options);
  if (event.chordTones === undefined || event.chordTones.length === 0) return first;
  return { ...first, chordTones: event.chordTones.map((t) => solfaForPitch(t.pitch, key, options)) };
}

export function solfaForScore(score: Score): SolfaScore {
  return {
    parts: score.parts.map((part) => {
      // Each part reads only its own notes for its reference register (D-058, Option B).
      const options: SolfaOptions = { transpose: part.transpose, referenceMedian: partReferenceMedian(part) ?? undefined };
      return {
        id: part.id,
        measures: part.measures.map((measure) => ({
          number: measure.number,
          beatCells: measure.beatCells.map((cell) => ({
            beatIndex: cell.beatIndex,
            events: cell.events.map((event): SolfaEvent =>
              event.kind === 'note' ? solfaForNote(event, measure.activeKey, options) : { kind: event.kind },
            ),
          })),
        })),
      };
    }),
  };
}
