// What the Recorded Choir (Baseline) is doing, for the playback controls. A tiny module with no audio code, so the
// controls can show the state (and the credit) without loading the instrument's chunk.
export type RecordedPhase = 'idle' | 'loading' | 'ready' | 'preparing' | 'failed';

export interface RecordedStatus {
  readonly phase: RecordedPhase;
  /** 0..1 while loading or preparing. */
  readonly progress: number;
  /** Set when `phase` is 'failed': what went wrong, in words for the player. */
  readonly message: string;
}

/** Thrown by the instrument when it cannot play. Nothing else plays in its place (owner rule). */
export class RecordedChoirError extends Error {}

let current: RecordedStatus = { phase: 'idle', progress: 0, message: '' };
const listeners = new Set<() => void>();

export const getRecordedStatus = (): RecordedStatus => current;

export function setRecordedStatus(next: Partial<RecordedStatus> & { phase: RecordedPhase }): void {
  current = { phase: next.phase, progress: next.progress ?? 0, message: next.message ?? '' };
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

export const RECORDED_CHOIR_LABEL = 'Recorded Choir (Baseline)';
/** CC BY 4.0 attribution with a note of changes, shown whenever the instrument is selected (see the report, section 13). */
export const RECORDED_CHOIR_CREDIT_TEXT =
  'Recorded Choir (Baseline) uses recordings from VocalSet by J. Wilkins, P. Seetharaman, A. Wahl and B. Pardo (ISMIR 2018), licensed CC BY 4.0. ' +
  'Changes: the recordings were cut, resampled to 22.05 kHz, pitch-shifted, joined with cross-fades, lengthened by repeating pitch periods and mixed. Vowel "ah" only. ' +
  'Each part is two solo singers, not a choir; low alto and low bass notes rely on large pitch shifts.';
export { VOCALSET_URL, CC_BY_4_URL } from '../choirSamplesCredit.ts';
