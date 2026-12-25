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
