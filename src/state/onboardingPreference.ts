// Whether the first-visit guide was dismissed (D-106). Only this flag is stored, never a score.
// Reading and writing never throw (same pattern as viewModePreference.ts).
import { useCallback, useState } from 'react'

export const ONBOARDING_STORAGE_KEY = 'solfa-studio.onboarding'
const DISMISSED = 'dismissed'

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage
  } catch {
    return null
  }
}

export function readOnboardingDismissed(store: Storage | null = storage()): boolean {
  try {
    return store?.getItem(ONBOARDING_STORAGE_KEY) === DISMISSED
  } catch {
    return false
  }
}

/** Returns false when the browser refused the write; the guide then stays closed for this visit only. */
export function writeOnboardingDismissed(dismissed: boolean, store: Storage | null = storage()): boolean {
  try {
    if (store === null) return false
    if (dismissed) store.setItem(ONBOARDING_STORAGE_KEY, DISMISSED)
    else store.removeItem(ONBOARDING_STORAGE_KEY)
    return true
  } catch {
    return false
  }
}

export interface Onboarding {
  /** True while the quick-start card is shown. A first visit starts open; a returning user's visit starts closed. */
  open: boolean
  dismiss: () => void
  reopen: () => void
}

export function useOnboarding(): Onboarding {
  const [open, setOpen] = useState<boolean>(() => !readOnboardingDismissed())
  const dismiss = useCallback((): void => {
    setOpen(false)
    writeOnboardingDismissed(true)
  }, [])
  const reopen = useCallback((): void => {
    setOpen(true)
    writeOnboardingDismissed(false)
  }, [])
  return { open, dismiss, reopen }
}
