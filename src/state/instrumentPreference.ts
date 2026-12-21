// The selectable playback instrument (D-068), stored like the theme (D-064): one localStorage key, a validated
// value, reads and writes never throw. The default is the original synthesiser voice.
import { useCallback, useState } from 'react';
import type { ChoirVowel, InstrumentId } from '../audio/types.ts';

export const INSTRUMENT_STORAGE_KEY = 'solfa-studio.instrument';

export const INSTRUMENT_IDS = ['default', 'pipe-organ', 'choir-voice', 'choir-voice-2', 'choir-samples', 'recorded-choir-baseline'] as const satisfies readonly InstrumentId[];
export const DEFAULT_INSTRUMENT: InstrumentId = 'default';

export const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  default: 'Synth (triangle)',
  'pipe-organ': 'Pipe Organ',
  'choir-voice': 'Choir Voice (prototype)',
  'choir-voice-2': 'Choir Voice 2 (trial)',
  'choir-samples': 'Choir Samples (trial)',
  'recorded-choir-baseline': 'Recorded Choir (Baseline)',
};

export function isInstrumentId(value: unknown): value is InstrumentId {
  return typeof value === 'string' && (INSTRUMENT_IDS as readonly string[]).includes(value);
}

/** The three choir instruments: voices only, each loaded lazily the first time it is chosen. */
export function isChoirInstrument(id: InstrumentId): boolean {
  return id === 'choir-voice' || id === 'choir-voice-2' || id === 'choir-samples';
}

/** Recorded Choir (Baseline): recordings of two singers per part, planned and mixed by the approved baseline renderer. */
export function isRecordedChoir(id: InstrumentId): boolean {
  return id === 'recorded-choir-baseline';
}

/** The synthesised Choir Voices sing Ah, Oo or Mm. Choir Samples are recordings of "ah" only, so they have no vowel control. */
export function hasVowelChoice(id: InstrumentId): boolean {
  return id === 'choir-voice' || id === 'choir-voice-2';
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readInstrument(store: Storage | null = storage()): InstrumentId {
  try {
    const value = store?.getItem(INSTRUMENT_STORAGE_KEY);
    return isInstrumentId(value) ? value : DEFAULT_INSTRUMENT;
  } catch {
    return DEFAULT_INSTRUMENT;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeInstrument(instrument: InstrumentId, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(INSTRUMENT_STORAGE_KEY, instrument);
    return true;
  } catch {
    return false;
  }
}

export function useInstrument(): [InstrumentId, (instrument: InstrumentId) => void] {
  const [instrument, setInstrument] = useState<InstrumentId>(() => readInstrument());
  const choose = useCallback((next: InstrumentId): void => {
    setInstrument(next);
    writeInstrument(next);
  }, []);
  return [instrument, choose];
}

// Vowel of the Choir Voice instrument (D-105): same storage rules as the instrument, its own key.
export const CHOIR_VOWEL_STORAGE_KEY = 'solfa-studio.choir-vowel';

export const CHOIR_VOWEL_IDS = ['ah', 'oo', 'mm'] as const satisfies readonly ChoirVowel[];
export const DEFAULT_CHOIR_VOWEL: ChoirVowel = 'ah';

export const CHOIR_VOWEL_LABELS: Record<ChoirVowel, string> = { ah: 'Ah', oo: 'Oo', mm: 'Mm' };

export function isChoirVowel(value: unknown): value is ChoirVowel {
  return typeof value === 'string' && (CHOIR_VOWEL_IDS as readonly string[]).includes(value);
}

export function readChoirVowel(store: Storage | null = storage()): ChoirVowel {
  try {
    const value = store?.getItem(CHOIR_VOWEL_STORAGE_KEY);
    return isChoirVowel(value) ? value : DEFAULT_CHOIR_VOWEL;
  } catch {
    return DEFAULT_CHOIR_VOWEL;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeChoirVowel(vowel: ChoirVowel, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(CHOIR_VOWEL_STORAGE_KEY, vowel);
    return true;
  } catch {
    return false;
  }
}

export function useChoirVowel(): [ChoirVowel, (vowel: ChoirVowel) => void] {
  const [vowel, setVowel] = useState<ChoirVowel>(() => readChoirVowel());
  const choose = useCallback((next: ChoirVowel): void => {
    setVowel(next);
    writeChoirVowel(next);
  }, []);
  return [vowel, choose];
}
