// Time signature parsing and classification (task 6.3; Req 10.1, 11).
import { InvalidTimeSignatureError } from '../../import/errors.ts';
import type { AdditiveMeter, TimeSignature } from '../types.ts';

export type TimeClassification = 'simple' | 'compound';

const VALID_BEAT_TYPES: readonly number[] = [1, 2, 4, 8, 16, 32];

/** Most units of 1/beatType an additive or composite measure may hold (an ordinary one has at most 32 beats). */
const MAX_ADDITIVE_UNITS = 64;

/**
 * Called only when a <time> element exists. A null or invalid child always fails with
 * TIME_SIG_INVALID; a wholly absent <time> is handled by the caller using
 * defaultTimeSignature() (Req 11.4).
 */
export function parseTimeSignature(beats: number | null, beatType: number | null, additive?: AdditiveMeter): TimeSignature {
  if (additive !== undefined) return parseAdditive(beats, beatType, additive);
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

/**
 * An additive (3+2/8) or composite (3/4 + 2/8) meter (D5). The groups must be whole numbers of at least 1 that add
 * up to `beats`; the measure is `beats` units of 1/beatType long, which is the one fact playback and the bar check use.
 */
function parseAdditive(beats: number | null, beatType: number | null, additive: AdditiveMeter): TimeSignature {
  const { groups, label } = additive;
  const sum = groups.reduce((a, b) => a + b, 0);
  if (beatType === null || !VALID_BEAT_TYPES.includes(beatType)) {
    throw new InvalidTimeSignatureError(
      `The time signature ${label} has a beat type (${String(beatType)}) that is not supported. It must be 1, 2, 4, 8, 16 or 32.`,
    );
  }
  if (groups.length < 2 || groups.some((g) => !Number.isInteger(g) || g < 1) || beats !== sum) {
    throw new InvalidTimeSignatureError(`The time signature ${label} has beat groups that do not add up to its length.`);
  }
  if (sum > MAX_ADDITIVE_UNITS) {
    throw new InvalidTimeSignatureError(
      `The time signature ${label} adds up to ${sum} units of 1/${beatType}. At most ${MAX_ADDITIVE_UNITS} are supported.`,
    );
  }
  return { beats: sum, beatType, additive: { groups: [...groups], label } };
}

/** The time signature as written: "4/4", "3+2/8", "3/4 + 2/8". */
export function formatTimeSignature(ts: Pick<TimeSignature, 'beats' | 'beatType' | 'additive'>): string {
  return ts.additive === undefined ? `${ts.beats}/${ts.beatType}` : ts.additive.label;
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
  // An additive meter is compound only when every group is three units long (3+3/8 reads as 6/8); any other
  // grouping (3+2, 2+2+2) counts in single units of 1/beatType, as 5/8 and 7/8 do.
  if (ts.additive !== undefined) return ts.additive.groups.every((g) => g === 3) ? 'compound' : 'simple';
  const isSimple = ts.beatType < 8 || ts.beats % 3 !== 0;
  const isCompound = ts.beatType >= 8 && ts.beats % 3 === 0;
  return resolveClassification(isSimple, isCompound);
}

/**
 * The beat cells of a measure as widths in units of 1/beatType: one 3 per beat in compound time, one 1 per beat in
 * simple time, and the groups of an additive meter (3+2/8 gives [3, 2]).
 */
export function beatWidths(ts: TimeSignature): number[] {
  if (ts.additive !== undefined) return [...ts.additive.groups];
  return classifyTimeSignature(ts) === 'compound' ? Array.from({ length: ts.beats / 3 }, () => 3) : Array.from({ length: ts.beats }, () => 1);
}

/** Units of 1/beatType in one displayed (played) beat: 3 in compound time, else 1. */
export function unitsPerBeat(ts: TimeSignature): number {
  return classifyTimeSignature(ts) === 'compound' ? 3 : 1;
}

/**
 * Where each beat cell starts, in units of 1/beatType from the start of the measure: a function of the cell index. A measure
 * read as written can have more cells than the time signature gives (D-090); the pattern of widths then repeats.
 */
export function cellStarter(ts: TimeSignature): (index: number) => number {
  const widths = beatWidths(ts);
  const prefix = [0];
  for (const w of widths) prefix.push((prefix[prefix.length - 1] as number) + w);
  const sum = prefix[prefix.length - 1] as number;
  return (index) => (index <= 0 || widths.length === 0 ? 0 : Math.floor(index / widths.length) * sum + (prefix[index % widths.length] as number));
}

/** Where beat cell `index` starts, in units of 1/beatType (see `cellStarter`). */
export function cellStartUnits(ts: TimeSignature, index: number): number {
  return cellStarter(ts)(index);
}
