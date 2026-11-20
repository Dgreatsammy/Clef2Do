// The selectable playback instrument (D-068), stored like the theme (D-064): one localStorage key, a validated
// value, reads and writes never throw. The default is the original synthesiser voice.
import { useCallback, useState } from 'react';
import type { InstrumentId } from '../audio/types.ts';

export const INSTRUMENT_STORAGE_KEY = 'solfa-studio.instrument';

export const INSTRUMENT_IDS = ['default', 'pipe-organ'] as const satisfies readonly InstrumentId[];
export const DEFAULT_INSTRUMENT: InstrumentId = 'default';

export const INSTRUMENT_LABELS: Record<InstrumentId, string> = {
  default: 'Synth (triangle)',
  'pipe-organ': 'Pipe Organ',
};

export function isInstrumentId(value: unknown): value is InstrumentId {
  return typeof value === 'string' && (INSTRUMENT_IDS as readonly string[]).includes(value);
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
