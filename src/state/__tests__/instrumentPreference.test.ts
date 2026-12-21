// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { INSTRUMENT_IDS, INSTRUMENT_LABELS, INSTRUMENT_STORAGE_KEY, isInstrumentId, readInstrument, writeInstrument } from '../instrumentPreference.ts';

function memoryStore(initial: Record<string, string> = {}): Storage & { data: Record<string, string> } {
  const data = { ...initial };
  return {
    data,
    get length() {
      return Object.keys(data).length;
    },
    key: (i: number) => Object.keys(data)[i] ?? null,
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => {
      data[k] = v;
    },
    removeItem: (k: string) => {
      delete data[k];
    },
    clear: () => {
      for (const k of Object.keys(data)) delete data[k];
    },
  };
}

const throwing = (): Storage =>
  ({
    getItem: () => {
      throw new Error('blocked');
    },
    setItem: () => {
      throw new Error('quota');
    },
  }) as unknown as Storage;

describe('instrument preference (D-068)', () => {
  it('uses its own key and offers the four instruments (Choir Voice added by D-105, experimental Choir Voice 2 after it)', () => {
    expect(INSTRUMENT_STORAGE_KEY).toBe('solfa-studio.instrument');
    expect([...INSTRUMENT_IDS]).toEqual(['default', 'pipe-organ', 'choir-voice', 'choir-voice-2', 'choir-samples', 'recorded-choir-baseline']);
    expect(INSTRUMENT_LABELS).toEqual({ default: 'Synth (triangle)', 'pipe-organ': 'Pipe Organ', 'choir-voice': 'Choir Voice (prototype)', 'choir-voice-2': 'Choir Voice 2 (trial)', 'choir-samples': 'Choir Samples (trial)', 'recorded-choir-baseline': 'Recorded Choir (Baseline)' });
  });
  it('defaults to the original sound when nothing is stored', () => {
    expect(readInstrument(memoryStore())).toBe('default');
    expect(readInstrument(null)).toBe('default');
  });
  it('round-trips both instruments', () => {
    for (const id of INSTRUMENT_IDS) {
      const store = memoryStore();
      expect(writeInstrument(id, store)).toBe(true);
      expect(store.data[INSTRUMENT_STORAGE_KEY]).toBe(id);
      expect(readInstrument(store)).toBe(id);
    }
  });
  it('ignores values it does not know', () => {
    for (const bad of ['', 'Pipe Organ', 'pipe-organ ', 'organ', '{}', 'null']) {
      expect(readInstrument(memoryStore({ [INSTRUMENT_STORAGE_KEY]: bad }))).toBe('default');
      expect(isInstrumentId(bad)).toBe(false);
    }
  });
  it('never throws when storage is blocked, and reports a refused write', () => {
    expect(readInstrument(throwing())).toBe('default');
    expect(writeInstrument('pipe-organ', throwing())).toBe(false);
    expect(writeInstrument('pipe-organ', null)).toBe(false);
  });
});
