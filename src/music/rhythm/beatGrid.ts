// Beat grid builder (task 6.4; Req 10). Pure, integer arithmetic only.
import { ImportError, InvalidTimeSignatureError } from '../../import/errors.ts';
import type { BeatCell, MeasureWarning, ScoreEvent, TimeSignature } from '../types.ts';
import { beatWidths, cellStarter } from './timeSignature.ts';

export interface BeatGridResult {
  cells: BeatCell[];
  warning: MeasureWarning | null;
}

export interface BeatGridOptions {
  isImplicit?: boolean;
  /**
   * Read the measure as written (D-090): a measure whose notes do not add up to its time signature still gets
   * cells, as many as its written length needs (a longer bar has more than the time signature's beat count, a
   * shorter one fewer). The mismatch is still reported in `warning`. Without it the cell count is always the
   * time signature's.
   */
  asWritten?: boolean;
  /** No expected length (senza misura): the cells cover exactly the written length and no mismatch is reported. */
  unmetered?: boolean;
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
  events: ScoreEvent[],
  timeSig: TimeSignature,
  divisionsPerQuarter: number,
  options?: BeatGridOptions,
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
  // The beat cells are `widths` units of 1/beatType long (D5): 1 each in simple time, 3 in compound time, and the groups of
  // an additive meter. Cell i starts at cellStartUnits(i) units; in ticks that is units * dpq * 4 / beatType.
  const beatCount = beatWidths(timeSig).length;
  const startOf = cellStarter(timeSig);

  // Expected measure length E = eNum / eDen ticks (may be fractional).
  const eNum = beats * divisionsPerQuarter * 4;
  const eDen = beatType;
  const tickScale = divisionsPerQuarter * 4;

  const actual = events.reduce((sum, e) => sum + e.durationTicks, 0);
  const mismatch = options?.unmetered === true ? false : isImplicit ? actual * eDen > eNum : actual * eDen !== eNum;
  // Cells: the time signature's beat count, or for a measure read as written the count its length needs: the smallest
  // number of cells that holds `actual`, i.e. the least c with startOf(c) * dpq * 4 >= actual * beatType, in integers.
  let cellCount = beatCount;
  if ((mismatch && options?.asWritten === true) || options?.unmetered === true) {
    if (actual > 0) {
      cellCount = 1;
      while (startOf(cellCount) * tickScale < actual * beatType) cellCount++;
    }
  }

  const cells: BeatCell[] = [];
  for (let i = 0; i < cellCount; i++) cells.push(emptyCell(i));

  // A cell in which some event starts is an origin cell, never a continuation cell, so
  // continuation marking happens after placement and only for cells left empty.
  const covers: { cell: number; origin: number }[] = [];
  let start = 0;
  for (const event of events) {
    const end = start + event.durationTicks;
    // Origin cell: largest i with startOf(i) * dpq * 4 <= start * beatType.
    // The measure ends after cellCount cells (equal to the time signature's unless read as written).
    if (start * eDen < startOf(cellCount) * tickScale) {
      let origin = 0;
      while (origin + 1 < cellCount && startOf(origin + 1) * tickScale <= start * eDen) origin++;
      const cell = cells[origin];
      if (cell !== undefined) {
        cell.events.push(event);
        // Later cells j are covered while cell j starts strictly before the event ends.
        for (let j = origin + 1; j < cellCount && startOf(j) * tickScale < end * eDen; j++) {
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

  const warning: MeasureWarning | null = mismatch
    ? { kind: 'duration_mismatch', actualTicks: actual, expectedTicks: eNum / eDen }
    : null;
  return { cells, warning };
}
