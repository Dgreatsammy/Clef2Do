// Octave / register of a pitch relative to the tonic (D-058). Pure: no display strings.
//
// Register 0 is the tonic octave that begins on the tonic LETTER in scientific octave 4 (the middle-C
// octave): in C major C4..B4, in G major G4..F#5, in B-flat major Bb4..A5, in A minor A4..G#5.
// Register +1 is the octave above (d'), -1 the octave below (d,), and so on.
// It is computed from the note's own pitch and the key in force at the note, by the same letter
// distance the degree uses (majorDegree), so degree and register cannot disagree. It never depends on
// order, direction or staff position.
import type { Pitch, KeySignature, PartTranspose } from '../types.ts';
import { LETTERS, majorDegree, majorTonic, minorTonic } from './majorKey.ts';
import type { MajorTonic } from './majorKey.ts';

/** Scientific octave in which the reference Do (the tonic letter) sits (D-058). */
export const REFERENCE_OCTAVE = 4;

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
}

/** Register of `pitch` against the tonic of `key`: 0 = unmarked, +1 = one octave up, -1 = one octave down. */
export function registerOf(pitch: Pitch, key: KeySignature, options: RegisterOptions = {}): number {
  const tonic = referenceTonic(key);
  const shift = options.transpose === undefined ? 0 : diatonicStepsOf(options.transpose);
  const tonicLetter = LETTERS.indexOf(tonic.letter);
  const referenceLetter = (((tonicLetter + shift) % 7) + 7) % 7;
  const noteIndex = 7 * pitch.octave + LETTERS.indexOf(pitch.step) + shift;
  const referenceIndex = 7 * REFERENCE_OCTAVE + referenceLetter;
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
