import { describe, expect, it } from 'vitest';
import { ONBOARDING_STORAGE_KEY, readOnboardingDismissed, writeOnboardingDismissed } from '../onboardingPreference.ts';

function fakeStore(initial: Record<string, string> = {}): Storage {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => void data.set(k, v),
    removeItem: (k: string) => void data.delete(k),
  } as unknown as Storage;
}

describe('onboarding preference (D-106)', () => {
  it('uses the solfa-studio. prefix', () => {
    expect(ONBOARDING_STORAGE_KEY.startsWith('solfa-studio.')).toBe(true);
  });

  it('is not dismissed by default, and stays dismissed after a dismissal', () => {
    const store = fakeStore();
    expect(readOnboardingDismissed(store)).toBe(false);
    expect(writeOnboardingDismissed(true, store)).toBe(true);
    expect(readOnboardingDismissed(store)).toBe(true);
  });

  it('can be reopened', () => {
    const store = fakeStore({ [ONBOARDING_STORAGE_KEY]: 'dismissed' });
    writeOnboardingDismissed(false, store);
    expect(readOnboardingDismissed(store)).toBe(false);
  });

  it('ignores any other stored value', () => {
    expect(readOnboardingDismissed(fakeStore({ [ONBOARDING_STORAGE_KEY]: 'yes' }))).toBe(false);
  });

  it('never throws when storage is missing or refuses', () => {
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => { throw new Error('no'); } } as unknown as Storage;
    expect(readOnboardingDismissed(null)).toBe(false);
    expect(readOnboardingDismissed(broken)).toBe(false);
    expect(writeOnboardingDismissed(true, null)).toBe(false);
    expect(writeOnboardingDismissed(true, broken)).toBe(false);
  });
});
