// The stored view mode: sol-fa only (the default), staff and sol-fa, or staff only (D-071).
// Scores are never stored. Reading and writing never throw (same pattern as notationPreference.ts).
import { useCallback, useState } from 'react';

export type ViewMode = 'solfa' | 'both' | 'staff';

export const VIEW_MODES: readonly ViewMode[] = ['solfa', 'both', 'staff'];
export const DEFAULT_VIEW_MODE: ViewMode = 'solfa';
export const VIEW_MODE_STORAGE_KEY = 'solfa-studio.view-mode';

export function isViewMode(value: unknown): value is ViewMode {
  return typeof value === 'string' && (VIEW_MODES as readonly string[]).includes(value);
}

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readViewMode(store: Storage | null = storage()): ViewMode {
  try {
    const value = store?.getItem(VIEW_MODE_STORAGE_KEY);
    return isViewMode(value) ? value : DEFAULT_VIEW_MODE;
  } catch {
    return DEFAULT_VIEW_MODE;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeViewMode(mode: ViewMode, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(VIEW_MODE_STORAGE_KEY, mode);
    return true;
  } catch {
    return false;
  }
}

export function useViewMode(): [ViewMode, (mode: ViewMode) => void] {
  const [mode, setMode] = useState<ViewMode>(() => readViewMode());
  const choose = useCallback((next: ViewMode): void => {
    setMode(next);
    writeViewMode(next);
  }, []);
  return [mode, choose];
}
