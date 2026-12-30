// "Follow written dynamics" (D-111), stored with the other playback preferences (D-064, D-107): one localStorage key, a validated
// value, reads and writes never throw. On by default: a score's p, f and wedges shape the loudness of every instrument.
import { useCallback, useState } from 'react';

export const FOLLOW_DYNAMICS_STORAGE_KEY = 'solfa-studio.follow-dynamics';
export const DEFAULT_FOLLOW_DYNAMICS = true;

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function readFollowDynamics(store: Storage | null = storage()): boolean {
  try {
    const value = store?.getItem(FOLLOW_DYNAMICS_STORAGE_KEY);
    return value === 'on' ? true : value === 'off' ? false : DEFAULT_FOLLOW_DYNAMICS;
  } catch {
    return DEFAULT_FOLLOW_DYNAMICS;
  }
}

/** Returns false when the browser refused the write; the choice then lasts for this visit only. */
export function writeFollowDynamics(on: boolean, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false;
    store.setItem(FOLLOW_DYNAMICS_STORAGE_KEY, on ? 'on' : 'off');
    return true;
  } catch {
    return false;
  }
}

export function useFollowDynamics(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState<boolean>(() => readFollowDynamics());
  const choose = useCallback((next: boolean): void => {
    setOn(next);
    writeFollowDynamics(next);
  }, []);
  return [on, choose];
}
