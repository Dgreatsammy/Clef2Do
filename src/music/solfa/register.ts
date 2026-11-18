// Octave / register of a pitch relative to the tonic (D-058, amended: part-relative reference, Option B).
// Pure: no display strings.
//
// Each part (each SATB voice, split voice or staff after the importer's separation) has its own reference
// register, computed from that part alone: the median SOUNDING pitch of its sounded tones (one per attack,
// tie continuations, rests and unresolved time excluded, unweighted by duration). For the key in force, the
// unmarked register (0) is the octave of the tonic NEAREST that median (clarified 2026-11-19 by the owner, D-058);
// Do is the tonic letter and alteration of the key in the sounding frame. L is the highest tonic at or below the
// median and U is the tonic 12 semitones above it; the closer one is the unmarked Do, and an exact tie (the median
// 6 semitones above L) picks the lower tonic L. Register +1 is the octave above (d'), -1 below (d,). The register
// of a note is its octave distance from that Do by the same letter distance the degree uses (majorDegree), so
// degree and register cannot disagree. A key shift moves the median and the tonic by the same interval, so the marks do not change.
// Without a median (standalone unit calls only) the reference falls back to the tonic letter in octave 4.
import type { Pitch, KeySignature, PartTranspose, Part } from '../types.ts';
import { soundingOffset } from '../types.ts';
import { midiNumber } from '../midi.ts';
import { toneContinuesTie, tonesOf } from '../ties.ts';
import type { ScoreEvent } from '../types.ts';
import { LETTERS, NATURAL_PITCH_CLASS, majorDegree, majorTonic, minorTonic } from './majorKey.ts';
import type { MajorTonic } from './majorKey.ts';

/** Scientific octave of the reference Do when no part median is given (standalone calls only; superseded by D-058 Option B). */
export const REFERENCE_OCTAVE = 4;

/**
 * Sounding MIDI numbers (written pitch + the part's transposition, as playback computes them) of every tone the
 * part sounds anew: each note's main pitch and each chord tone once. Rests, unresolved time and tie continuations
 * (the shared rule in music/ties.ts) are not sampled. Unsorted, in score order.
 */
export function soundingSamples(part: Part): number[] {
  const offset = soundingOffset(part);
  const samples: number[] = [];
  let previous: ScoreEvent | null = null;
  for (const measure of part.measures) {
    for (const cell of measure.beatCells) {
      for (const event of cell.events) {
        if (event.kind === 'note') {
          for (const tone of tonesOf(event)) {
            if (!toneContinuesTie(previous, tone)) samples.push(midiNumber(tone.pitch) + offset);
          }
        }
        previous = event;
      }
    }
  }
  return samples;
}

/** Median of numbers: the middle value, or the mean of the two middle values for an even count; null when empty. */
export function medianOf(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** The part's reference median (sounding MIDI, may end in .5); null for a part with no sounded tone. */
export function partReferenceMedian(part: Part): number | null {
  return medianOf(soundingSamples(part));
}

/** One reference median per part of the score (null for a part with no sounded tone). */
export function partReferenceMedians(parts: readonly Part[]): (number | null)[] {
  return parts.map(partReferenceMedian);
}

/**
 * Scientific octave k of the reference Do for `median`: the sounding tonic (letter and alteration of the key,
 * moved by the part's transposition) NEAREST the median. L is the highest tonic pitch with MIDI(L) <= median and
 * U = L + 12. U is chosen only when it is strictly closer (MIDI(U) - median < median - MIDI(L)); otherwise L, so
 * a median exactly between them (6 semitones above L) picks the lower tonic and a median on a tonic picks it.
 */
export function referenceOctaveFor(key: KeySignature, median: number, transpose?: PartTranspose): number {
  const tonic = referenceTonic(key);
  const shift = transpose === undefined ? 0 : diatonicStepsOf(transpose);
  const offset = transpose === undefined ? 0 : transpose.chromatic + 12 * transpose.octaveChange;
  const letter = (((LETTERS.indexOf(tonic.letter) + shift) % 7) + 7) % 7;
  const natural = NATURAL_PITCH_CLASS[letter] as number;
  // Spelled alteration of the sounding tonic, kept within a tritone of its letter.
  let alter = ((((NATURAL_PITCH_CLASS[LETTERS.indexOf(tonic.letter)] as number) + tonic.alter + offset - natural) % 12) + 12) % 12;
  if (alter > 6) alter -= 12;
  const lower = Math.floor((median - natural - alter) / 12) - 1;
  const lowerMidi = 12 * (lower + 1) + natural + alter;
  return lowerMidi + 12 - median < median - lowerMidi ? lower + 1 : lower;
}

/** The tonic that Do is read from: the minor tonic of a minor key (D-054), otherwise the major tonic. */
export function referenceTonic(key: KeySignature): MajorTonic {
  return key.mode === 'minor' ? minorTonic(key.fifths) : majorTonic(key.fifths);
}

/** Letter steps of the usual interval for 0..11 semitones (minor 2nd = 1 step, minor 3rd = 2, minor 7th = 6, tritone = augmented 4th = 3). */
const STEPS_FOR_SEMITONES = [0, 1, 1, 2, 2, 3, 3, 4, 5, 5, 6, 6];

/**
 * Diatonic steps (letters) of a part's transposition, including its octave change. Uses <diatonic> when the
 * file gives it. Otherwise the usual interval for the chromatic semitones (B-flat clarinet -2 = -1 step,
 * horn in F -7 = -4 steps); only the tritone is ambiguous, and it is read as an augmented fourth.
 */
export function diatonicStepsOf(t: PartTranspose): number {
  if (t.diatonic !== null) return t.diatonic + 7 * t.octaveChange;
  const octaves = Math.floor(t.chromatic / 12);
  const within = t.chromatic - 12 * octaves;
  return 7 * octaves + (STEPS_FOR_SEMITONES[within] as number) + 7 * t.octaveChange;
}

export interface RegisterOptions {
  /**
   * The part's <transpose> (D-050). When given, the register is that of the SOUNDING pitch against the
   * SOUNDING tonic; the degree stays in the written frame.
   */
  transpose?: PartTranspose | undefined;
  /**
   * 'syllable' (default): a B# read as Do counts in the octave above, and a Cb read as Ti in the octave below.
   * 'letter': the note is shown by its letter name, so only the letter's own position counts.
   */
  spelling?: 'syllable' | 'letter';
  /** The part's reference median (partReferenceMedian). Omitted only by standalone unit calls, which use octave 4. */
  referenceMedian?: number | undefined;
}

/** Register of `pitch` against the tonic of `key`: 0 = unmarked, +1 = one octave up, -1 = one octave down. */
export function registerOf(pitch: Pitch, key: KeySignature, options: RegisterOptions = {}): number {
  const tonic = referenceTonic(key);
  const shift = options.transpose === undefined ? 0 : diatonicStepsOf(options.transpose);
  const tonicLetter = LETTERS.indexOf(tonic.letter);
  const referenceLetter = (((tonicLetter + shift) % 7) + 7) % 7;
  const noteIndex = 7 * pitch.octave + LETTERS.indexOf(pitch.step) + shift;
  const referenceOctave =
    options.referenceMedian === undefined ? REFERENCE_OCTAVE : referenceOctaveFor(key, options.referenceMedian, options.transpose);
  const referenceIndex = 7 * referenceOctave + referenceLetter;
  let register = Math.floor((noteIndex - referenceIndex) / 7);
  if (options.spelling !== 'letter' && Number.isInteger(pitch.alter)) {
    const { degree, alteration } = majorDegree(pitch, tonic);
    if (degree === 7 && alteration === 1) register += 1;
    else if (degree === 1 && alteration === -1) register -= 1;
  }
  return register;
}

/** Curwen marks written after the syllable: ' per octave up, , per octave down; '' for the reference register. */
export function registerMarks(register: number): string {
  if (!Number.isInteger(register)) throw new RangeError(`register must be an integer, got ${register}`);
  return register > 0 ? "'".repeat(register) : ','.repeat(-register);
}

const COUNT_WORDS = ['', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'];

/** Screen-reader words for a register: '' for the reference register, else "upper octave", "two octaves down" ... */
export function registerSpoken(register: number): string {
  if (register === 0) return '';
  const n = Math.abs(register);
  if (n === 1) return register > 0 ? 'upper octave' : 'lower octave';
  return `${COUNT_WORDS[n] ?? String(n)} octaves ${register > 0 ? 'up' : 'down'}`;
}

/** Splits displayed text such as "Do'", "s,," or "F♯'" into the base text and its register marks. */
export function splitRegisterMarks(text: string): { base: string; marks: string } {
  const match = /^(.*?)([',]*)$/.exec(text);
  return { base: match?.[1] ?? text, marks: match?.[2] ?? '' };
}
