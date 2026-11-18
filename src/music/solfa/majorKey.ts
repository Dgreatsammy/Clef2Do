// Major-key tables and integer arithmetic for the movable-do engine (D-005, D-006).
// Pure: no display strings, no frequencies. Called only through convert.ts.
import type { Pitch } from '../types.ts';

export type Letter = Pitch['step'];

/** Letters in ascending diatonic order starting at C. */
export const LETTERS: readonly Letter[] = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];

/** Pitch class (0-11, C = 0) of each natural letter, indexed like LETTERS. */
export const NATURAL_PITCH_CLASS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

/** Semitone offsets of the major scale degrees 1..7 above the tonic. */
export const MAJOR_SCALE_OFFSETS: readonly number[] = [0, 2, 4, 5, 7, 9, 11];

export interface MajorTonic {
  letter: Letter;
  /** Tonic pitch class 0-11 (C = 0). */
  pitchClass: number;
  /** Alteration of the tonic letter in semitones (C# major = +1, Cb major = -1). */
  alter: number;
}

/**
 * Tonic of the major key with `fifths` sharps (+) or flats (-), -7..+7.
 * Each step round the circle of fifths moves up 4 letters and 7 semitones:
 * -7 Cb, -6 Gb, -5 Db, -4 Ab, -3 Eb, -2 Bb, -1 F, 0 C, +1 G, +2 D, +3 A,
 * +4 E, +5 B, +6 F#, +7 C#.
 * Throws RangeError for a non-integer or out-of-range value.
 */
export function majorTonic(fifths: number): MajorTonic {
  if (!Number.isInteger(fifths) || fifths < -7 || fifths > 7) {
    throw new RangeError(`fifths must be an integer from -7 to 7, got ${fifths}`);
  }
  const letterIndex = (((fifths * 4) % 7) + 7) % 7;
  const pitchClass = (((fifths * 7) % 12) + 12) % 12;
  const letter = LETTERS[letterIndex] as Letter;
  return { letter, pitchClass, alter: normaliseSemitones(pitchClass - (NATURAL_PITCH_CLASS[letterIndex] as number)) };
}

/**
 * Tonic of the minor key with `fifths` sharps (+) or flats (-), -7..+7: the 6th degree of the relative
 * major (A minor 0, E minor +1, C minor -3, A# minor +7). Used for the Do-based compact reading (D-054).
 * Throws RangeError for a non-integer or out-of-range value.
 */
export function minorTonic(fifths: number): MajorTonic {
  const major = majorTonic(fifths);
  const letterIndex = (LETTERS.indexOf(major.letter) + 5) % 7;
  const pitchClass = (major.pitchClass + 9) % 12;
  return { letter: LETTERS[letterIndex] as Letter, pitchClass, alter: normaliseSemitones(pitchClass - (NATURAL_PITCH_CLASS[letterIndex] as number)) };
}

/** Normalise a semitone difference into -6..+6 (modulo the octave). */
export function normaliseSemitones(semitones: number): number {
  const mod = ((semitones % 12) + 12) % 12; // 0..11
  return mod > 6 ? mod - 12 : mod;
}

export interface MajorDegree {
  degree: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  /** Semitones from the diatonic pitch of that degree; 0 when diatonic. Range -6..+6. */
  alteration: number;
}

/**
 * Scale degree (by letter distance from the tonic letter) and chromatic alteration
 * of `pitch` in the major key whose tonic is `tonic`. Octave is ignored.
 */
export function majorDegree(pitch: Pitch, tonic: MajorTonic): MajorDegree {
  const pitchLetter = LETTERS.indexOf(pitch.step);
  const tonicLetter = LETTERS.indexOf(tonic.letter);
  const index = (pitchLetter - tonicLetter + 7) % 7; // 0..6
  const diatonicClass = (tonic.pitchClass + (MAJOR_SCALE_OFFSETS[index] as number)) % 12;
  const actualClass = (NATURAL_PITCH_CLASS[pitchLetter] as number) + pitch.alter;
  return {
    degree: (index + 1) as MajorDegree['degree'],
    alteration: normaliseSemitones(actualClass - diatonicClass),
  };
}
