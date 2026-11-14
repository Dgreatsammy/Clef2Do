// Beat grid builder (task 6.4; Req 10). Pure, integer arithmetic only.
import { ImportError, InvalidTimeSignatureError } from '../../import/errors.ts';
import type { BeatCell, MeasureWarning, NoteEvent, RestEvent, TimeSignature } from '../types.ts';
import { classifyTimeSignature } from './timeSignature.ts';

export interface BeatGridResult {
  cells: BeatCell[];
  warning: MeasureWarning | null;
}

const VALID_BEAT_TYPES: readonly number[] = [1, 2, 4, 8, 16, 32, 64];

function emptyCell(beatIndex: number): BeatCell {
  return {
    beatIndex,
    events: [],
    isContinuation: false,
    originBeatIndex: null,
    isTieContinuation: false,
    isRest: false,
  };
}

/**
 * Distributes one measure's events into beat cells. Reports a duration_mismatch warning
 * instead of throwing. An event starting at or after the measure end has no cell to live
 * in (cells are never created beyond beatCount); it still counts towards the warning total.
 */
export function buildBeatGrid(
  events: (NoteEvent | RestEvent)[],
  timeSig: TimeSignature,
  divisionsPerQuarter: number,
  options?: { isImplicit: boolean },
): BeatGridResult {
  const { beats, beatType } = timeSig;
  if (!Number.isInteger(beats) || beats < 1) {
    throw new InvalidTimeSignatureError(`The time signature beats value (${String(beats)}) is invalid. It must be at least 1.`);
  }
  if (!VALID_BEAT_TYPES.includes(beatType)) {
    throw new InvalidTimeSignatureError(
      `The time signature beat type (${String(beatType)}) is invalid. It must be a power of 2 from 1 to 64.`,
    );
  }
  if (!Number.isInteger(divisionsPerQuarter) || divisionsPerQuarter < 1) {
    throw new ImportError('SCORE_BUILD_ERROR', `Divisions per quarter note (${String(divisionsPerQuarter)}) must be a positive whole number.`);
  }
  const isImplicit = options?.isImplicit === true;
  const classification = classifyTimeSignature(timeSig);
  const beatCount = classification === 'compound' ? beats / 3 : beats;

  // Expected measure length E = eNum / eDen ticks (may be fractional).
  const eNum = beats * divisionsPerQuarter * 4;
  const eDen = beatType;

  const cells: BeatCell[] = [];
  for (let i = 0; i < beatCount; i++) cells.push(emptyCell(i));

  // A cell in which some event starts is an origin cell, never a continuation cell, so
  // continuation marking happens after placement and only for cells left empty.
  const covers: { cell: number; origin: number }[] = [];
  let start = 0;
  for (const event of events) {
    const end = start + event.durationTicks;
    // Origin cell: largest i with i * E <= start * beatCount.
    // i * eNum / eDen <= start * beatCount  <=>  i * eNum <= start * beatCount * eDen
    if (start * eDen < eNum) {
      let origin = 0;
      while (origin + 1 < beatCount && (origin + 1) * eNum <= start * beatCount * eDen) origin++;
      const cell = cells[origin];
      if (cell !== undefined) {
        cell.events.push(event);
        // Later cells j are covered while cell j starts strictly before the event ends.
        for (let j = origin + 1; j < beatCount && j * eNum < end * beatCount * eDen; j++) {
          covers.push({ cell: j, origin });
        }
      }
    }
    start = end;
  }

  for (const { cell: j, origin } of covers) {
    const covered = cells[j];
    if (covered !== undefined && covered.events.length === 0 && !covered.isContinuation) {
      covered.isContinuation = true;
      covered.originBeatIndex = origin;
    }
  }

  for (const cell of cells) {
    if (cell.events.length === 0) continue;
    cell.isTieContinuation = cell.events.some((e) => e.kind === 'note' && e.tieStop);
    cell.isRest = cell.events.every((e) => e.kind === 'rest');
  }

  const actual = start;
  const mismatch = isImplicit ? actual * eDen > eNum : actual * eDen !== eNum;
  const warning: MeasureWarning | null = mismatch
    ? { kind: 'duration_mismatch', actualTicks: actual, expectedTicks: eNum / eDen }
    : null;
  return { cells, warning };
}
