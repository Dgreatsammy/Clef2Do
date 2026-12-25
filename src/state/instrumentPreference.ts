// The selectable playback instrument (D-068, D-107), stored like the theme (D-064): one localStorage key, a validated
// value, reads and writes never throw. The default is the original synthesiser voice.
import { useCallback, useState } from 'react';
import type { ChoirVowel, InstrumentId } from '../audio/types.ts';

export const INSTRUMENT_STORAGE_KEY = 'solfa-studio.instrument';

/** Every instrument id the engine knows. Choir Voice stays here (its code and tests are kept) but is not offered in production. */
export const INSTRUMENT_IDS = ['default', 'pipe-organ', 'choir-voice', 'recorded-choir-baseline'] as const satisfies readonly InstrumentId[];
export const DEFAULT_INSTRUMENT: InstrumentId = 'default';

/** The production selector, in order (D-107): ACAPELLA, Pipe Organ, Synth. A stored id outside this list falls back to the default. */
export const SELECTABLE_INSTRUMENT_IDS: readonly InstrumentId[] = ['recorded-choir-baseline', 'pipe-organ', 'default'];
let selectable: readonly InstrumentId[] = SELECTABLE_INSTRUMENT_IDS;

/** The instruments the selector offers and the stored preference may name. */
export const selectableInstruments = (): readonly InstrumentId[] => selectable;

/** For tests of the hidden instruments only (Choir Voice): offers a different list. Pass null to restore production. */
export function setSelectableInstrumentsForTest(ids: readonly InstrumentId[] | null): void {
  selectable = ids ?? SELECTABLE_INSTRUMENT_IDS;
}

export const RECORDED_CHOIR_NAME = 'ACAPELLA';

export const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  default: 'Synth (triangle)',
  'pipe-organ': 'Pipe Organ',
  'choir-voice': 'Choir Voice (prototype)',
  'recorded-choir-baseline': RECORDED_CHOIR_NAME,
};

/** True for an instrument the player may use now (known and offered). A stored hidden or unknown id is not. */
export function isInstrumentId(value: unknown): value is InstrumentId {
  return typeof value === 'string' && (selectable as readonly string[]).includes(value);
}

/** The synthesised Choir Voice: voices only, loaded lazily the first time it is chosen (not offered in production). */
export function isChoirInstrument(id: InstrumentId): boolean {
  return id === 'choir-voice';
}

/** ACAPELLA: recordings of two singers per part, planned and mixed by the approved baseline renderer. */
export function isRecordedChoir(id: InstrumentId): boolean {
  return id === 'recorded-choir-baseline';
}

/** The synthesised Choir Voice sings Ah, Oo or Mm. ACAPELLA is recordings of "ah" only, so it has no vowel control. */
export function hasVowelChoice(id: InstrumentId): boolean {
  return id === 'choir-voice';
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
