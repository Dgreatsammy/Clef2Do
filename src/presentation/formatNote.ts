// Turns one engine result into display text (Req 5.2-5.6). Pure; no React or DOM.
import type { Pitch } from '../music/types.ts';
import type { SolfaResult } from '../music/solfa/convert.ts';
import { shortSyllableForDegree, syllableForDegree } from '../music/solfa/syllables.ts';
import type { ScaleDegree } from '../music/solfa/syllables.ts';
import { registerMarks, registerSpoken } from '../music/solfa/register.ts';
import type { SolfaConventions } from './conventions.ts';

export interface FormattedNote {
  text: string;
  /** Compact (Tonic Sol-fa) form of `text`: d r m f s l t for syllables; the letter name otherwise. */
  short: string;
  kind: 'solfa' | 'letter';
  /** Octaves from the reference register (D-058); `text` and `short` already end with its marks. */
  register: number;
  /** Screen-reader text; plain words, no symbols. */
  ariaLabel: string;
  /** Why a letter name is shown. Absent for sol-fa syllables. */
  letterReason?: 'minor' | 'microtonal' | 'chromatic';
  /** Tooltip explaining why a letter name is shown, or the written pitch of an enharmonic note. */
  title?: string;
}

const ACCIDENTAL_SYMBOL: Record<string, string> = { '-2': '𝄫', '-1': '♭', '0': '', '1': '♯', '2': '𝄪' };
const ACCIDENTAL_WORDS: Record<string, string> = {
  '-2': ' double flat',
  '-1': ' flat',
  '0': '',
  '1': ' sharp',
  '2': ' double sharp',
};

function fractionalText(alter: number): string {
  return `${alter > 0 ? '+' : ''}${alter}`;
}

/** "F♯", "B♭", "C". A non-integer alter (microtonal) is shown numerically, never rounded. */
export function letterName(pitch: Pitch): string {
  const symbol = ACCIDENTAL_SYMBOL[String(pitch.alter)];
  if (symbol !== undefined) return `${pitch.step}${symbol}`;
  return `${pitch.step}${fractionalText(pitch.alter)}`;
}

/** "F sharp", "B flat", "C". */
export function spokenLetterName(pitch: Pitch): string {
  const words = ACCIDENTAL_WORDS[String(pitch.alter)];
  if (words !== undefined) return `${pitch.step}${words}`;
  return `${pitch.step}, ${fractionalText(pitch.alter)} semitones`;
}

/**
 * Enharmonic spellings that land on a diatonic pitch (solfa-rules section 3, Req 5.3):
 * degree 3 raised = Fa, 7 raised = Do, 4 lowered = Mi, 1 lowered = Ti.
 */
function enharmonicDegree(degree: ScaleDegree, alteration: number): ScaleDegree | null {
  if (alteration === 1 && degree === 3) return 4;
  if (alteration === 1 && degree === 7) return 1;
  if (alteration === -1 && degree === 4) return 3;
  if (alteration === -1 && degree === 1) return 7;
  return null;
}

/** Register marks for the convention in force (D-058). Exhaustive on the convention value. */
export function marksFor(value: SolfaConventions['octave']['value'], register: number): string {
  switch (value) {
    case 'curwen-marks':
      return registerMarks(register);
  }
}

/** ", upper octave" (or '') to place after the name of a note in a screen-reader label. */
function spokenSuffix(register: number): string {
  const words = registerSpoken(register);
  return words === '' ? '' : `, ${words}`;
}

/** Text for a note whose sol-fa display is not available. Reads the convention's value. */
function fallbackText(value: 'letter-name', pitch: Pitch): string {
  switch (value) {
    case 'letter-name':
      return letterName(pitch);
  }
}

/** Syllable for a degree. Degree 5 is read from the conventions (D-035: Sol, never So). */
function syllableText(degree: ScaleDegree, conventions: SolfaConventions): string {
  if (degree === 5) {
    switch (conventions.fifthDegree.value) {
      case 'Sol':
        return 'Sol';
    }
  }
  return syllableForDegree(degree);
}

function letterResult(
  text: string,
  register: number,
  conventions: SolfaConventions,
  pitch: Pitch,
  reason: NonNullable<FormattedNote['letterReason']>,
  explanation: string,
  spokenReason: string,
): FormattedNote {
  const marked = text + marksFor(conventions.octave.value, register);
  return {
    text: marked,
    short: marked,
    register,
    kind: 'letter',
    letterReason: reason,
    ariaLabel: `${spokenLetterName(pitch)}${spokenSuffix(register)}, ${spokenReason}`,
    title: explanation,
  };
}

export function formatNote(result: SolfaResult, pitch: Pitch, conventions: SolfaConventions): FormattedNote {
  if (result.kind === 'unsupported') {
    if (result.reason === 'minor-key') {
      return letterResult(
        fallbackText(conventions.minor.value, pitch),
        result.register,
        conventions,
        pitch,
        'minor',
        'Minor-key sol-fa is not available yet, so the letter name is shown.',
        'minor key: sol-fa not available yet',
      );
    }
    return letterResult(
      letterName(pitch),
      result.register,
      conventions,
      pitch,
      'microtonal',
      'This pitch is not on the semitone scale, so the letter name is shown.',
      'microtonal note: no sol-fa syllable',
    );
  }

  if (result.alteration === 0) {
    const text = syllableText(result.degree, conventions);
    const marks = marksFor(conventions.octave.value, result.register);
    return {
      text: text + marks,
      short: shortSyllableForDegree(result.degree) + marks,
      register: result.register,
      kind: 'solfa',
      ariaLabel: text + spokenSuffix(result.register),
    };
  }

  const enharmonic = enharmonicDegree(result.degree, result.alteration);
  if (enharmonic !== null) {
    const text = syllableText(enharmonic, conventions);
    const marks = marksFor(conventions.octave.value, result.register);
    return {
      text: text + marks,
      short: shortSyllableForDegree(enharmonic) + marks,
      register: result.register,
      kind: 'solfa',
      ariaLabel: `${text}${spokenSuffix(result.register)}, written as ${spokenLetterName(pitch)}`,
      title: `${text}${marks}, written as ${letterName(pitch)}`,
    };
  }

  return letterResult(
    fallbackText(conventions.chromatic.value, pitch),
    result.register,
    conventions,
    pitch,
    'chromatic',
    'Chromatic sol-fa syllables are not decided yet, so the letter name is shown.',
    'chromatic note: sol-fa not decided',
  );
}
