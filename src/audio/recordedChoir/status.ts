// What ACAPELLA (the recorded choir, internal id recorded-choir-baseline) is doing, for the playback controls. A tiny module with no audio code, so the
// controls can show the state (and the credit) without loading the instrument's chunk.
export type RecordedPhase = 'idle' | 'loading' | 'ready' | 'preparing' | 'catching-up' | 'failed';

export interface RecordedStatus {
  readonly phase: RecordedPhase;
  /** 0..1 while loading or preparing. "catching-up" (a wait inside a hymn that has sounded) has no bar. */
  readonly progress: number;
  /** Set when `phase` is 'failed': what went wrong, in words for the player. */
  readonly message: string;
  /** While loading: the recordings come from this device's cache (no download). */
  readonly local: boolean;
}

/** Thrown by the instrument when it cannot play. Nothing else plays in its place (owner rule). */
export class RecordedChoirError extends Error {}

/** A wait that was replaced by a newer one (another tempo, position or instrument). Not a failure: nothing is shown for it. */
export class RecordedCancelled extends RecordedChoirError {}

/** ACAPELLA ran out of memory (an allocation failed on the page or in the worker). Playback was stopped and the plan freed. */
export class RecordedMemoryError extends RecordedChoirError {}

/** What the player is told when memory runs out. It is the whole message: the page adds only the Try again button. */
export const RECORDED_MEMORY_MESSAGE =
  'ACAPELLA ran out of memory on this device, so playback was stopped and the choir was released. Press Try again, close other tabs or apps first, or choose Synth or Pipe Organ yourself.';

/** `navigator.deviceMemory` (GB) at or below which the page adds a note about memory. A cautious signal only; the limits on what ACAPELLA keeps are the same on every device. */
export const LOW_MEMORY_GB = 1;

/** True when the browser reports `deviceMemory` of LOW_MEMORY_GB or less (browsers without the signal: false). */
export function isLowMemoryDevice(deviceMemory: number | undefined): boolean {
  return typeof deviceMemory === 'number' && Number.isFinite(deviceMemory) && deviceMemory > 0 && deviceMemory <= LOW_MEMORY_GB;
}

/** What the browser reports as `navigator.deviceMemory` (GB), or undefined where it has no such signal. */
export const readDeviceMemory = (): number | undefined => (globalThis.navigator as { deviceMemory?: number } | undefined)?.deviceMemory;

/** Shown under the credit on such a device. */
export const RECORDED_LOW_MEMORY_NOTE =
  'This device reports very little memory. If ACAPELLA runs out of memory, playback stops with a message: close other tabs or apps first, or choose Synth or Pipe Organ.';

// What the engines say when an allocation fails: Chromium "Array buffer allocation failed" / "Failed to allocate ...", Firefox "allocation size overflow" /
// "out of memory", WebKit "Out of memory". Deliberately NOT the bare words "memory" or "invalid ... length": those also appear in ordinary bugs
// ("Invalid typed array length: -5", "reading 'memory'"), and Chromium throws "Invalid array buffer length" for a length that is merely too large
// (new ArrayBuffer(2 ** 40)), which is a sizing bug and not an allocation that failed.
const ALLOCATION_WORDS = /array buffer allocation failed|(?:failed|unable) to allocate|allocation size overflow|out of memory|could not be allocated/i;
// Chromium's createBuffer with valid arguments (which ACAPELLA always passes) that could not be allocated: NotSupportedError "createBuffer(1, 4410, 22050) failed."
// Invalid arguments say what is wrong instead ("The number of frames provided (0) is less than or equal to the minimum bound (0).").
const CREATE_BUFFER_FAILED = /createBuffer\(\d+, \d+, \d+\) failed\.?$/;

/**
 * True for a genuine failed allocation: a RangeError whose message names the allocation, a DOMException QuotaExceededError (or a NotSupportedError that
 * names the allocation), or the message of one relayed from the worker (a string; the worker sends the message without the error's name).
 * A TypeError, or any other error, is never one.
 */
export function isMemoryFailure(error: unknown): boolean {
  if (error instanceof RecordedMemoryError) return true;
  if (typeof error === 'string') return ALLOCATION_WORDS.test(error);
  if (typeof error !== 'object' || error === null) return false;
  const name = 'name' in error ? String((error as { name: unknown }).name) : '';
  const message = 'message' in error ? String((error as { message: unknown }).message) : '';
  if (name === 'QuotaExceededError') return true;
  if (name === 'RangeError') return ALLOCATION_WORDS.test(message);
  if (name === 'NotSupportedError') return ALLOCATION_WORDS.test(message) || CREATE_BUFFER_FAILED.test(message);
  return false;
}

let current: RecordedStatus = { phase: 'idle', progress: 0, message: '', local: false };
const listeners = new Set<() => void>();

export const getRecordedStatus = (): RecordedStatus => current;

export function setRecordedStatus(next: Partial<RecordedStatus> & { phase: RecordedPhase }): void {
  current = { phase: next.phase, progress: next.progress ?? 0, message: next.message ?? '', local: next.local ?? false };
  for (const listener of [...listeners]) listener();
}

export function subscribeRecordedStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Download size shown to the player and used for the progress bar when the server sends no length (bytes). */
export const RECORDED_BANK_BYTES = 8_257_334;
/** SHA-256 of the released bank file (public/audio/recorded-choir/recorded-choir-baseline.bin). Update with RECORDED_BANK_BYTES when the bank is rebuilt. */
export const RECORDED_BANK_SHA256 = '5377ea50c418b4a7c646e570991701985b3dbdb7841301034a726f37f6388dcb';

export const RECORDED_CHOIR_LABEL = 'ACAPELLA';
/** CC BY 4.0 attribution with a note of changes, shown whenever the instrument is selected (see the report, section 13). */
export const RECORDED_CHOIR_CREDIT_TEXT =
  'ACAPELLA uses recordings from VocalSet by J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo (ISMIR 2018), licensed CC BY 4.0. ' +
  'Changes: the recordings were cut, resampled to 22.05 kHz, pitch-shifted, joined with cross-fades, lengthened by repeating pitch periods and mixed. Vowel "ah" only. ' +
  'Each part is two solo singers, not a choir; low alto and low bass notes rely on large pitch shifts.';
export const VOCALSET_URL = 'https://doi.org/10.5281/zenodo.1193957';
export const CC_BY_4_URL = 'https://creativecommons.org/licenses/by/4.0/';

/** What a screen reader is told of a progress fraction: only every 25% (a tick of progress is not an event). The page shows the exact figure. */
export const announcedPercent = (fraction: number): number => Math.min(100, Math.floor(Math.max(0, fraction) * 4) * 25);
