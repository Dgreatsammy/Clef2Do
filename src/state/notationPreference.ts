// The one stored preference: the sol-fa display style (D-053, consistent with D-001).
// Scores are never stored. The style is not part of a practice link. Reading and writing never throw.
import { useCallback, useState } from 'react';
import { DEFAULT_NOTATION_STYLE, isNotationStyle } from '../presentation/compactNotation.ts';
import type { NotationStyle } from '../presentation/compactNotation.ts';

export const NOTATION_STORAGE_KEY = 'solfa-studio.notation-style';

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readNotationStyle(store: Storage | null = storage()): NotationStyle {
  try {
    const value = store?.getItem(NOTATION_STORAGE_KEY);
    return isNotationStyle(value) ? value : DEFAULT_NOTATION_STYLE;
  } catch {
    return DEFAULT_NOTATION_STYLE;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeNotationStyle(style: NotationStyle, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(NOTATION_STORAGE_KEY, style);
    return true;
  } catch {
    return false;
  }
}

export function useNotationStyle(): [NotationStyle, (style: NotationStyle) => void] {
  const [style, setStyle] = useState<NotationStyle>(() => readNotationStyle());
  const choose = useCallback((next: NotationStyle): void => {
    setStyle(next);
    writeNotationStyle(next);
  }, []);
  return [style, choose];
}
