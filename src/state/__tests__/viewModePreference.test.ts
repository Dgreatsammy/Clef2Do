import { describe, it, expect } from 'vitest';
import { DEFAULT_VIEW_MODE, VIEW_MODE_STORAGE_KEY, readViewMode, writeViewMode } from '../viewModePreference.ts';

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

describe('view mode preference', () => {
  it('defaults to sol-fa only with empty storage or no storage', () => {
    expect(DEFAULT_VIEW_MODE).toBe('solfa');
    expect(readViewMode(memoryStore())).toBe('solfa');
    expect(readViewMode(null)).toBe('solfa');
  });

  it('stores each mode under one key and reads it back', () => {
    for (const mode of ['solfa', 'both', 'staff'] as const) {
      const store = memoryStore();
      expect(writeViewMode(mode, store)).toBe(true);
      expect(Object.keys(store.data)).toEqual([VIEW_MODE_STORAGE_KEY]);
      expect(readViewMode(store)).toBe(mode);
    }
  });

  it('ignores an invalid stored value', () => {
    for (const bad of ['', 'staves', 'BOTH', '{"mode":"both"}']) {
      expect(readViewMode(memoryStore({ [VIEW_MODE_STORAGE_KEY]: bad }))).toBe('solfa');
    }
  });

  it('never throws when storage refuses to read or write', () => {
    expect(readViewMode(throwing())).toBe('solfa');
    expect(writeViewMode('both', throwing())).toBe(false);
    expect(writeViewMode('both', null)).toBe(false);
  });
});
