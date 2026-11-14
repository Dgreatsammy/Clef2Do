// Turns one engine result into display text (Req 5.2-5.6). Pure; no React or DOM.
import type { Pitch } from '../music/types.ts';
import type { SolfaResult } from '../music/solfa/convert.ts';
import { syllableForDegree } from '../music/solfa/syllables.ts';
import type { ScaleDegree } from '../music/solfa/syllables.ts';
import type { SolfaConventions } from './conventions.ts';

export interface FormattedNote {
  text: string;
  kind: 'solfa' | 'letter';
  /** Screen-reader text; plain words, no symbols. */
  ariaLabel: string;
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

/** Text for a note whose sol-fa display is not available. Reads the convention's value. */
function fallbackText(value: 'letter-name', pitch: Pitch): string {
  switch (value) {
    case 'letter-name':
      return letterName(pitch);
  }
}

function letterResult(text: string, pitch: Pitch, explanation: string, extraAria: string): FormattedNote {
  return {
    text,
    kind: 'letter',
    ariaLabel: `${spokenLetterName(pitch)}${extraAria}`,
    title: explanation,
  };
}

export function formatNote(result: SolfaResult, pitch: Pitch, conventions: SolfaConventions): FormattedNote {
  if (result.kind === 'unsupported') {
    if (result.reason === 'minor-key') {
      return letterResult(
        fallbackText(conventions.minor.value, pitch),
        pitch,
        'Minor-key sol-fa is not available yet, so the letter name is shown.',
        ', minor key, shown as a letter name',
      );
    }
    return letterResult(
      letterName(pitch),
      pitch,
      'This pitch is not on the semitone scale, so the letter name is shown.',
      ', shown as a letter name',
    );
  }

  if (result.alteration === 0) {
    const text = syllableForDegree(result.degree);
    return { text, kind: 'solfa', ariaLabel: text };
  }

  const enharmonic = enharmonicDegree(result.degree, result.alteration);
  if (enharmonic !== null) {
    const text = syllableForDegree(enharmonic);
    return {
      text,
      kind: 'solfa',
      ariaLabel: text,
      title: `${text}, written as ${letterName(pitch)}`,
    };
  }

  return letterResult(
    fallbackText(conventions.chromatic.value, pitch),
    pitch,
    'Chromatic sol-fa syllables are not decided yet, so the letter name is shown.',
    ', chromatic note, shown as a letter name',
  );
}
