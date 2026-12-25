// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { DEFAULT_INSTRUMENT, INSTRUMENT_IDS, INSTRUMENT_LABELS, INSTRUMENT_STORAGE_KEY, isInstrumentId, readInstrument, SELECTABLE_INSTRUMENT_IDS, selectableInstruments, setSelectableInstrumentsForTest, writeInstrument } from '../instrumentPreference.ts';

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
  it('uses its own key; the production selector offers exactly ACAPELLA, Pipe Organ and Synth, in that order (D-107)', () => {
    expect(INSTRUMENT_STORAGE_KEY).toBe('solfa-studio.instrument');
    expect([...SELECTABLE_INSTRUMENT_IDS]).toEqual(['recorded-choir-baseline', 'pipe-organ', 'default']);
    expect([...selectableInstruments()]).toEqual(['recorded-choir-baseline', 'pipe-organ', 'default']);
    expect(selectableInstruments().map((id) => INSTRUMENT_LABELS[id])).toEqual(['ACAPELLA', 'Pipe Organ', 'Synth (triangle)']);
    expect(DEFAULT_INSTRUMENT).toBe('default');
  });
  it('keeps Choir Voice known to the engine (its code and tests stay) without offering it', () => {
    expect([...INSTRUMENT_IDS]).toEqual(['default', 'pipe-organ', 'choir-voice', 'recorded-choir-baseline']);
    expect(INSTRUMENT_LABELS['choir-voice']).toBe('Choir Voice (prototype)');
    expect(selectableInstruments()).not.toContain('choir-voice');
  });
  it('defaults to the original sound when nothing is stored', () => {
    expect(readInstrument(memoryStore())).toBe('default');
    expect(readInstrument(null)).toBe('default');
  });
  it('round-trips every offered instrument', () => {
    for (const id of selectableInstruments()) {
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
  it('falls back to Synth, without error, for a stored instrument that is no longer offered', () => {
    for (const hidden of ['choir-voice', 'choir-voice-2', 'choir-samples', 'recorded-choir', 'Recorded Choir (Baseline)']) {
      expect(isInstrumentId(hidden)).toBe(false);
      expect(readInstrument(memoryStore({ [INSTRUMENT_STORAGE_KEY]: hidden }))).toBe('default');
    }
    expect(readInstrument(memoryStore({ [INSTRUMENT_STORAGE_KEY]: 'recorded-choir-baseline' }))).toBe('recorded-choir-baseline');
  });
  it('can offer a hidden instrument again for tests, and restores production', () => {
    setSelectableInstrumentsForTest([...selectableInstruments(), 'choir-voice']);
    expect(readInstrument(memoryStore({ [INSTRUMENT_STORAGE_KEY]: 'choir-voice' }))).toBe('choir-voice');
    setSelectableInstrumentsForTest(null);
    expect(readInstrument(memoryStore({ [INSTRUMENT_STORAGE_KEY]: 'choir-voice' }))).toBe('default');
  });
});
