import { describe, it, expect } from 'vitest';
import { NOTATION_STORAGE_KEY, readNotationStyle, writeNotationStyle } from '../notationPreference.ts';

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
      throw new Error('full');
    },
  }) as unknown as Storage;

describe('notation style preference', () => {
  it('defaults to compact with empty storage', () => {
    expect(readNotationStyle(memoryStore())).toBe('compact');
  });

  it('stores compact under one key and a fresh read returns it', () => {
    const store = memoryStore();
    expect(writeNotationStyle('compact', store)).toBe(true);
    expect(store.data).toEqual({ 'solfa-studio.notation-style': 'compact' });
    expect(NOTATION_STORAGE_KEY).toBe('solfa-studio.notation-style');
    expect(readNotationStyle(store)).toBe('compact');
    writeNotationStyle('standard', store);
    expect(readNotationStyle(store)).toBe('standard'); // a stored standard choice is kept
    expect(Object.keys(store.data)).toEqual([NOTATION_STORAGE_KEY]);
  });

  it('ignores invalid stored values', () => {
    for (const bad of ['', 'Compact', 'tiny', 'null', '{"a":1}']) {
      expect(readNotationStyle(memoryStore({ [NOTATION_STORAGE_KEY]: bad }))).toBe('compact');
    }
  });

  it('never throws when storage is missing, blocked or full', () => {
    expect(readNotationStyle(null)).toBe('compact');
    expect(writeNotationStyle('compact', null)).toBe(false);
    expect(readNotationStyle(throwing())).toBe('compact');
    expect(writeNotationStyle('compact', throwing())).toBe(false);
  });

  it('reading never writes', () => {
    const store = memoryStore();
    readNotationStyle(store);
    expect(store.data).toEqual({});
  });
});
