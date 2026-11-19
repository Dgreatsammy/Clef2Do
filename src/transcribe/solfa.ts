// Tonic sol-fa for a transcribed melody (D-067). No second conversion engine: every syllable comes from the
// score engine (compactSolfaForPitch, D-054) through the same token builder the score view uses, so a
// transcription reads the same on screen as after "Open in score".
//
// `Transcription` is the hand-over type for later steps (for example harmony, not implemented): the recorded
// melody, untouched, plus the key the sol-fa is read in. Changing the key never changes the melody.
import { compactSolfaForPitch, solfaForPitch } from '../music/solfa/convert.ts';
import { medianOf } from '../music/solfa/register.ts';
import { majorTonic, minorTonic } from '../music/solfa/majorKey.ts';
import { DEFAULT_CONVENTIONS } from '../presentation/conventions.ts';
import { formatNote, letterName } from '../presentation/formatNote.ts';
import { REST_MARK } from '../presentation/compactNotation.ts';
import { compactTone, keyName, keySummaryText } from '../presentation/scoreViewModel.ts';
import type { KeySignature, Pitch } from '../music/types.ts';
import type { Melody } from './melody.ts';
import { spellMidi } from './toMusicXml.ts';

/**
 * The key a transcription is read in. `mode` is absent until the user confirms it: the notes alone do not say
 * whether a melody is major or minor, so the suggested signature is only used to place Do (on the major tonic
 * of that signature, as D-034 and D-060 say for any score without a mode).
 */
export interface TranscriptionKey {
  /** Sharps (positive) or flats (negative), -7 to 7. */
  fifths: number;
  /** 'major' or 'minor' once confirmed by the user; absent while only suggested. */
  mode?: 'major' | 'minor';
}

/** A recorded melody and the key it is read in. Harmony, if added, takes this and adds parts; it must not edit `melody`. */
export interface Transcription {
  melody: Melody;
  key: TranscriptionKey;
}

/** The engine's key for a transcription key: a missing mode is 'unknown', which the engine reads as major. */
export function engineKey(key: TranscriptionKey): KeySignature {
  return { fifths: key.fifths, mode: key.mode ?? 'unknown' };
}

/** "G major · Do = G", "E minor · Do = E", or "1 sharp · mode not specified · Do = G" while only suggested. */
export function transcriptionKeyLabel(key: TranscriptionKey): string {
  const engine = engineKey(key);
  const text = keySummaryText(engine);
  if (key.mode !== 'minor') return text;
  return `${text} · Do = ${keyName(engine).split(' ')[0] ?? ''}`;
}

/** One entry per melody note, in melody order. */
export interface SolfaToken {
  /** The MelodyNote id. */
  id: number;
  kind: 'note' | 'rest';
  /** Length in sixteenths, copied from the melody. */
  steps: number;
  /** Spelled pitch name such as "C4" or "B♭3"; '' for a rest. */
  pitchName: string;
  /** Sol-fa with Curwen register marks ("d", "s,", "m'"); the letter name when no syllable is approved; '_' for a rest. */
  text: string;
  /** Screen-reader words. */
  label: string;
  /** Tooltip: the full syllable name and the written pitch for a chromatic note. */
  title?: string;
  /** True when the engine has no approved syllable for this note (D-054): `text` is its letter name. */
  unsupported: boolean;
}

export function pitchOf(midi: number, fifths: number): Pitch {
  const { step, alter, octave } = spellMidi(midi, fifths);
  return { step, alter, octave };
}

/** "C4", "B♭3", "F♯5": the note named the way the score will write it in this key. */
export function pitchName(midi: number, fifths: number): string {
  const pitch = pitchOf(midi, fifths);
  return `${letterName(pitch)}${String(pitch.octave)}`;
}

/**
 * Sol-fa for every note and rest of `melody` in `key`. Pure: the melody is only read. The unmarked octave is
 * the app's part-relative rule (D-058): the tonic nearest the median of the melody's pitches, a tie going to the
 * lower tonic. The median is taken over the sounding notes, one per note, as the score engine does after import.
 */
export function melodyToSolfa(melody: Melody, key: TranscriptionKey): SolfaToken[] {
  const engine = engineKey(key);
  const referenceMedian = medianOf(melody.notes.flatMap((n) => (n.midi === null ? [] : [n.midi]))) ?? undefined;
  return melody.notes.map((note): SolfaToken => {
    if (note.midi === null) return { id: note.id, kind: 'rest', steps: note.steps, pitchName: '', text: REST_MARK, label: 'rest', unsupported: false };
    const pitch = pitchOf(note.midi, key.fifths);
    const standard = formatNote(solfaForPitch(pitch, engine, { referenceMedian }), pitch, DEFAULT_CONVENTIONS);
    const tone = compactTone(pitch, engine, undefined, referenceMedian, standard, DEFAULT_CONVENTIONS);
    // The engine result behind compactTone, read for the flag so it does not depend on the displayed text.
    const result = compactSolfaForPitch(pitch, engine, { referenceMedian });
    return {
      id: note.id,
      kind: 'note',
      steps: note.steps,
      pitchName: pitchName(note.midi, key.fifths),
      text: tone.text,
      label: tone.label,
      ...(tone.title === undefined ? {} : { title: tone.title }),
      unsupported: result.kind !== 'syllable',
    };
  });
}

/** Value of the key selector while the key is not confirmed. */
export const UNCONFIRMED_KEY = 'unconfirmed';

/** Keys offered by the selector: major and minor with up to six sharps or flats, in order of tonic. */
export function keyChoices(): { value: string; label: string; key: TranscriptionKey }[] {
  const out: { value: string; label: string; key: TranscriptionKey; pitchClass: number }[] = [];
  for (let fifths = -6; fifths <= 6; fifths++) {
    for (const mode of ['major', 'minor'] as const) {
      const tonic = mode === 'minor' ? minorTonic(fifths) : majorTonic(fifths);
      out.push({ value: `${mode}:${String(fifths)}`, label: keyName({ fifths, mode }), key: { fifths, mode }, pitchClass: tonic.pitchClass });
    }
  }
  return out.sort((a, b) => a.pitchClass - b.pitchClass || a.label.localeCompare(b.label)).map(({ value, label, key }) => ({ value, label, key }));
}

/** The key for a selector value; null for UNCONFIRMED_KEY or anything unknown. */
export function keyFromChoice(value: string): TranscriptionKey | null {
  return keyChoices().find((c) => c.value === value)?.key ?? null;
}

export function choiceOf(key: TranscriptionKey): string {
  return key.mode === undefined ? UNCONFIRMED_KEY : `${key.mode}:${String(key.fifths)}`;
}
