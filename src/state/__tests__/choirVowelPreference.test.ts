// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import {
  CHOIR_VOWEL_IDS,
  CHOIR_VOWEL_LABELS,
  CHOIR_VOWEL_STORAGE_KEY,
  DEFAULT_CHOIR_VOWEL,
  INSTRUMENT_STORAGE_KEY,
  isChoirVowel,
  readChoirVowel,
  writeChoirVowel,
} from '../instrumentPreference.ts';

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
    clear: () => undefined,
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

describe('Choir Voice vowel preference (D-105)', () => {
  it('has its own key in the solfa-studio. prefix, three vowels and Ah as the default', () => {
    expect(CHOIR_VOWEL_STORAGE_KEY).toBe('solfa-studio.choir-vowel');
    expect(CHOIR_VOWEL_STORAGE_KEY).not.toBe(INSTRUMENT_STORAGE_KEY);
    expect([...CHOIR_VOWEL_IDS]).toEqual(['ah', 'oo', 'mm']);
    expect(CHOIR_VOWEL_LABELS).toEqual({ ah: 'Ah', oo: 'Oo', mm: 'Mm' });
    expect(DEFAULT_CHOIR_VOWEL).toBe('ah');
    expect(readChoirVowel(memoryStore())).toBe('ah');
    expect(readChoirVowel(null)).toBe('ah');
  });
  it('round-trips every vowel through storage', () => {
    for (const id of CHOIR_VOWEL_IDS) {
      const store = memoryStore();
      expect(writeChoirVowel(id, store)).toBe(true);
      expect(store.data[CHOIR_VOWEL_STORAGE_KEY]).toBe(id);
      expect(readChoirVowel(store)).toBe(id);
    }
  });
  it('ignores a stored value that is not a vowel, and never throws', () => {
    expect(isChoirVowel('ee')).toBe(false);
    expect(isChoirVowel(undefined)).toBe(false);
    expect(readChoirVowel(memoryStore({ [CHOIR_VOWEL_STORAGE_KEY]: 'ee' }))).toBe('ah');
    expect(readChoirVowel(throwing())).toBe('ah');
    expect(writeChoirVowel('oo', throwing())).toBe(false);
    expect(writeChoirVowel('oo', null)).toBe(false);
  });
});
