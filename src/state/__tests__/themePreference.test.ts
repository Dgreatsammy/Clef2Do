// @vitest-environment happy-dom
import { describe, it, expect } from 'vitest';
import { THEME_IDS, THEME_STORAGE_KEY, applyTheme, isThemeId, readTheme, writeTheme } from '../themePreference.ts';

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

describe('theme preference (D-064)', () => {
  it('defaults to the standard theme when nothing is stored', () => {
    expect(readTheme(memoryStore())).toBe('default');
    expect(readTheme(null)).toBe('default');
  });
  it('round-trips every theme', () => {
    for (const id of THEME_IDS) {
      const store = memoryStore();
      expect(writeTheme(id, store)).toBe(true);
      expect(store.data[THEME_STORAGE_KEY]).toBe(id);
      expect(readTheme(store)).toBe(id);
    }
  });
  it('ignores values it does not know', () => {
    for (const bad of ['', 'Christmas', 'easter ', 'spooky', '{}', 'null']) {
      expect(readTheme(memoryStore({ [THEME_STORAGE_KEY]: bad }))).toBe('default');
      expect(isThemeId(bad)).toBe(false);
    }
  });
  it('never throws when storage is blocked, and reports a refused write', () => {
    expect(readTheme(throwing())).toBe('default');
    expect(writeTheme('easter', throwing())).toBe(false);
    expect(writeTheme('easter', null)).toBe(false);
  });
  it('does not pick a theme from the date: reading twice with no choice stays on the default', () => {
    expect(readTheme(memoryStore())).toBe('default');
    expect(readTheme(memoryStore())).toBe('default');
  });
  it('sets data-theme for a seasonal theme and removes it for the standard theme', () => {
    const root = document.createElement('div');
    applyTheme('halloween', root);
    expect(root.getAttribute('data-theme')).toBe('halloween');
    applyTheme('default', root);
    expect(root.hasAttribute('data-theme')).toBe(false);
  });
});
