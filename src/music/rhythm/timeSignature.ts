// Time signature parsing and classification (task 6.3; Req 10.1, 11).
import { InvalidTimeSignatureError } from '../../import/errors.ts';
import type { TimeSignature } from '../types.ts';

export type TimeClassification = 'simple' | 'compound';

const VALID_BEAT_TYPES: readonly number[] = [1, 2, 4, 8, 16, 32];

/**
 * Called only when a <time> element exists. A null or invalid child always fails with
 * TIME_SIG_INVALID; a wholly absent <time> is handled by the caller using
 * defaultTimeSignature() (Req 11.4).
 */
export function parseTimeSignature(beats: number | null, beatType: number | null): TimeSignature {
  if (beats === null || !Number.isInteger(beats) || beats < 1 || beats > 32) {
    throw new InvalidTimeSignatureError(
      beats === null
        ? 'The time signature <beats> value is missing or is not a whole number. It must be a whole number from 1 to 32.'
        : `The time signature <beats> value (${String(beats)}) is not supported. It must be a whole number from 1 to 32.`,
    );
  }
  if (beatType === null || !VALID_BEAT_TYPES.includes(beatType)) {
    throw new InvalidTimeSignatureError(
      beatType === null
        ? 'The time signature <beat-type> value is missing or is not a whole number. It must be 1, 2, 4, 8, 16 or 32.'
        : `The time signature <beat-type> value (${String(beatType)}) is not supported. It must be 1, 2, 4, 8, 16 or 32.`,
    );
  }
  return { beats, beatType };
}

export function defaultTimeSignature(): TimeSignature {
  return { beats: 4, beatType: 4 };
}

/** Throws InvalidTimeSignatureError unless exactly one flag is true (Req 10.1). */
export function resolveClassification(isSimple: boolean, isCompound: boolean): TimeClassification {
  if (isSimple && isCompound) {
    throw new InvalidTimeSignatureError('The time signature is both simple and compound, which is not possible.');
  }
  if (!isSimple && !isCompound) {
    throw new InvalidTimeSignatureError('The time signature is neither simple nor compound, which is not possible.');
  }
  return isSimple ? 'simple' : 'compound';
}

export function classifyTimeSignature(ts: TimeSignature): TimeClassification {
  const isSimple = ts.beatType < 8 || ts.beats % 3 !== 0;
  const isCompound = ts.beatType >= 8 && ts.beats % 3 === 0;
  return resolveClassification(isSimple, isCompound);
}
