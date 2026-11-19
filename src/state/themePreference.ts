// The selectable seasonal theme (D-064), stored like the sol-fa style (D-053): one localStorage key, a validated
// value, reads and writes never throw. The theme is only ever changed by the user's own choice, never by the date.
import { useCallback, useState } from 'react';

export const THEME_STORAGE_KEY = 'solfa-studio.theme';

export const THEME_IDS = ['default', 'christmas', 'halloween', 'easter', 'holiday'] as const;
export type ThemeId = (typeof THEME_IDS)[number];
export const DEFAULT_THEME: ThemeId = 'default';

export const THEME_LABELS: Record<ThemeId, string> = {
  default: 'Solfa Studio',
  christmas: 'Christmas',
  halloween: 'Halloween',
  easter: 'Easter',
  holiday: 'Holiday',
};

export function isThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && (THEME_IDS as readonly string[]).includes(value);
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readTheme(store: Storage | null = storage()): ThemeId {
  try {
    const value = store?.getItem(THEME_STORAGE_KEY);
    return isThemeId(value) ? value : DEFAULT_THEME;
  } catch {
    return DEFAULT_THEME;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeTheme(theme: ThemeId, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(THEME_STORAGE_KEY, theme);
    return true;
  } catch {
    return false;
  }
}

/** Sets or removes `data-theme` on the root element; the standard theme has no attribute. */
export function applyTheme(theme: ThemeId, root: HTMLElement | null = typeof document === 'undefined' ? null : document.documentElement): void {
  if (root === null) return;
  if (theme === DEFAULT_THEME) root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', theme);
}

export function useTheme(): [ThemeId, (theme: ThemeId) => void] {
  const [theme, setTheme] = useState<ThemeId>(() => readTheme());
  const choose = useCallback((next: ThemeId): void => {
    setTheme(next);
    applyTheme(next);
    writeTheme(next);
  }, []);
  return [theme, choose];
}
