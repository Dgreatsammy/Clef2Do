// The step a long import is on, as plain text for the import panel ("Reading the parts (3 of 12)…"). A tiny external store
// read with useSyncExternalStore, so the import code can report a step from anywhere without a React setter.
let current: string | null = null;
const listeners = new Set<() => void>();

export function setImportProgress(text: string | null): void {
  if (text === current) return;
  current = text;
  for (const listener of listeners) listener();
}

export function getImportProgress(): string | null {
  return current;
}

export function subscribeImportProgress(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
