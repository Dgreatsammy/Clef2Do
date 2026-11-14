import { describe, it, expect } from 'vitest';
import { caught } from './testHelpers.ts';
import { InvalidTimeSignatureError } from '../../import/errors.ts';
import { buildBeatGrid } from '../rhythm/beatGrid.ts';
import type { NoteEvent, RestEvent } from '../types.ts';

function n(ticks: number, extra: Partial<NoteEvent> = {}): NoteEvent {
  return {
    kind: 'note',
    pitch: { step: 'C', alter: 0, octave: 4 },
    durationTicks: ticks,
    durationType: 'quarter',
    dotCount: 0,
    tieStart: false,
    tieStop: false,
    lyrics: [],
    ...extra,
  };
}

function r(ticks: number): RestEvent {
  return { kind: 'rest', durationTicks: ticks, durationType: 'quarter', dotCount: 0 };
}

const T44 = { beats: 4, beatType: 4 };
const T34 = { beats: 3, beatType: 4 };
const T68 = { beats: 6, beatType: 8 };

describe('cell counts', () => {
  it('4/4 has 4 cells, one event each', () => {
    const { cells, warning } = buildBeatGrid([n(1), n(1), n(1), n(1)], T44, 1);
    expect(cells).toHaveLength(4);
    expect(warning).toBeNull();
    cells.forEach((c, i) => {
      expect(c.beatIndex).toBe(i);
      expect(c.events).toHaveLength(1);
      expect(c.isContinuation).toBe(false);
      expect(c.originBeatIndex).toBeNull();
    });
  });

  it('3/4 has 3 cells', () => {
    expect(buildBeatGrid([n(2), n(2), n(2)], T34, 2).cells).toHaveLength(3);
  });

  it('6/8 has 2 cells', () => {
    const { cells, warning } = buildBeatGrid([n(3), n(3)], T68, 2);
    expect(cells).toHaveLength(2);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toHaveLength(1);
    expect(cells[1]?.events).toHaveLength(1);
  });

  it('9/8 and 12/8 have 3 and 4 cells', () => {
    expect(buildBeatGrid([], { beats: 9, beatType: 8 }, 2).cells).toHaveLength(3);
    expect(buildBeatGrid([], { beats: 12, beatType: 8 }, 2).cells).toHaveLength(4);
  });
});

describe('sub-beat placement', () => {
  it('groups events starting inside a beat in that beat cell', () => {
    // 4/4, divisions 2: beat = 2 ticks. Four eighths then a half.
    const { cells, warning } = buildBeatGrid([n(1), n(1), n(1), n(1), n(4)], T44, 2);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toHaveLength(2);
    expect(cells[1]?.events).toHaveLength(2);
    expect(cells[2]?.events).toHaveLength(1);
    expect(cells[3]?.isContinuation).toBe(true);
    expect(cells[3]?.originBeatIndex).toBe(2);
  });
});

describe('events spanning beats', () => {
  it('stores a whole note once and marks the other cells as continuations', () => {
    const e = n(8);
    const { cells, warning } = buildBeatGrid([e], T44, 2);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toEqual([e]);
    for (const i of [1, 2, 3]) {
      expect(cells[i]?.events).toEqual([]);
      expect(cells[i]?.isContinuation).toBe(true);
      expect(cells[i]?.originBeatIndex).toBe(0);
    }
    const total = cells.reduce((s, c) => s + c.events.reduce((a, x) => a + x.durationTicks, 0), 0);
    expect(total).toBe(8);
  });

  it('two half notes', () => {
    const { cells } = buildBeatGrid([n(4), n(4)], T44, 2);
    expect(cells.map((c) => c.isContinuation)).toEqual([false, true, false, true]);
    expect(cells.map((c) => c.originBeatIndex)).toEqual([null, 0, null, 2]);
    expect(cells.map((c) => c.events.length)).toEqual([1, 0, 1, 0]);
  });

  it('an event starting mid-beat and crossing a boundary marks the covered cell', () => {
    // 3/4, divisions 2 (beat = 2 ticks): eighth, half starting at tick 1 (ends 5), eighth at 5.
    const { cells, warning } = buildBeatGrid([n(1), n(4), n(1)], T34, 2);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toHaveLength(2);
    expect(cells[1]?.events).toEqual([]);
    expect(cells[1]?.isContinuation).toBe(true);
    expect(cells[1]?.originBeatIndex).toBe(0);
    expect(cells[2]?.events).toHaveLength(1);
    expect(cells[2]?.isContinuation).toBe(false);
  });

  it('a cell where a new event starts is not a continuation cell', () => {
    // 4/4, divisions 2: eighth, quarter (ticks 1-3, crosses into beat 1), eighth at 3, half at 4.
    const { cells } = buildBeatGrid([n(1), n(2), n(1), n(4)], T44, 2);
    expect(cells[1]?.events).toHaveLength(1);
    expect(cells[1]?.isContinuation).toBe(false);
    expect(cells[1]?.originBeatIndex).toBeNull();
  });
});

describe('measure overrun', () => {
  it('an event running past the end warns, is not truncated and creates no extra cells', () => {
    const long = n(2);
    const { cells, warning } = buildBeatGrid([n(1), n(1), n(1), long], T44, 1);
    expect(cells).toHaveLength(4);
    expect(cells[3]?.events).toEqual([long]);
    expect(long.durationTicks).toBe(2);
    expect(warning).toEqual({ kind: 'duration_mismatch', actualTicks: 5, expectedTicks: 4 });
  });

  it('an event starting after the measure end creates no cell but still warns', () => {
    const { cells, warning } = buildBeatGrid([n(4), n(1)], T44, 1);
    expect(cells).toHaveLength(4);
    expect(warning).toEqual({ kind: 'duration_mismatch', actualTicks: 5, expectedTicks: 4 });
  });

  it('a non-implicit short measure warns', () => {
    const { cells, warning } = buildBeatGrid([n(1), n(1)], T44, 1);
    expect(cells).toHaveLength(4);
    expect(warning).toEqual({ kind: 'duration_mismatch', actualTicks: 2, expectedTicks: 4 });
  });

  it('a long non-implicit measure warns', () => {
    const { warning } = buildBeatGrid([n(1), n(1), n(1), n(1), n(1)], T44, 1);
    expect(warning).toEqual({ kind: 'duration_mismatch', actualTicks: 5, expectedTicks: 4 });
  });
});

describe('implicit measures', () => {
  it('has trailing unoccupied cells and no warning for a shortfall', () => {
    const { cells, warning } = buildBeatGrid([n(1), n(1)], T44, 1, { isImplicit: true });
    expect(warning).toBeNull();
    expect(cells).toHaveLength(4);
    for (const i of [2, 3]) {
      expect(cells[i]).toEqual({
        beatIndex: i,
        events: [],
        isContinuation: false,
        originBeatIndex: null,
        isTieContinuation: false,
        isRest: false,
      });
    }
  });

  it('a continuation cell followed by trailing unoccupied cells', () => {
    // 4/4, divisions 1: one half note covers cells 0 and 1; cells 2 and 3 stay empty.
    const { cells, warning } = buildBeatGrid([n(2)], T44, 1, { isImplicit: true });
    expect(warning).toBeNull();
    expect(cells).toHaveLength(4);
    expect(cells[0]?.events).toHaveLength(1);
    expect(cells[1]?.isContinuation).toBe(true);
    expect(cells[1]?.originBeatIndex).toBe(0);
    for (const i of [2, 3]) {
      expect(cells[i]).toEqual({
        beatIndex: i,
        events: [],
        isContinuation: false,
        originBeatIndex: null,
        isTieContinuation: false,
        isRest: false,
      });
    }
  });

  it('a full implicit measure has no warning', () => {
    expect(buildBeatGrid([n(1), n(1), n(1), n(1)], T44, 1, { isImplicit: true }).warning).toBeNull();
  });

  it('warns when an implicit measure is too long', () => {
    const { warning } = buildBeatGrid([n(1), n(1), n(1), n(1), n(1)], T44, 1, { isImplicit: true });
    expect(warning).toEqual({ kind: 'duration_mismatch', actualTicks: 5, expectedTicks: 4 });
  });

  it('isImplicit false behaves as non-implicit', () => {
    expect(buildBeatGrid([n(1)], T44, 1, { isImplicit: false }).warning).not.toBeNull();
  });
});

describe('integer arithmetic', () => {
  it('6/8 with divisions 1 (beat = 1.5 ticks) places events without float error', () => {
    // Starts 0, 1, 2: tick 1 < 1.5 is beat 0; tick 2 >= 1.5 is beat 1.
    const a = n(1);
    const b = n(1);
    const c = n(1);
    const { cells, warning } = buildBeatGrid([a, b, c], T68, 1);
    expect(warning).toBeNull();
    expect(cells).toHaveLength(2);
    expect(cells[0]?.events).toEqual([a, b]);
    expect(cells[1]?.events).toEqual([c]);
  });

  it('6/8 with divisions 1: a 2-tick event from tick 0 covers the next cell', () => {
    const { cells, warning } = buildBeatGrid([n(2), n(1)], T68, 1);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toHaveLength(1);
    // The 1-tick event starts at tick 2 (>= 1.5), so beat 1 has its own event.
    expect(cells[1]?.events).toHaveLength(1);
    expect(cells[1]?.isContinuation).toBe(false);
  });

  it('6/8 with divisions 1: a whole-measure event covers beat 1 as a continuation', () => {
    const { cells, warning } = buildBeatGrid([n(3)], T68, 1);
    expect(warning).toBeNull();
    expect(cells[1]?.isContinuation).toBe(true);
    expect(cells[1]?.originBeatIndex).toBe(0);
  });

  it('3/8 style fractional beat length (beats 2, beatType 8, divisions 1)', () => {
    // E = 1 tick; beat = 0.5 tick. One event of 1 tick: cell 0 + continuation cell 1.
    const { cells, warning } = buildBeatGrid([n(1)], { beats: 2, beatType: 8 }, 1);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toHaveLength(1);
    expect(cells[1]?.isContinuation).toBe(true);
  });

  it('6/8 with divisions 2 (beat = 3 ticks): events of 1, 2, 3 ticks land in the right origin cells', () => {
    const a = n(1);
    const b = n(2);
    const c = n(3);
    const { cells, warning } = buildBeatGrid([a, b, c], T68, 2);
    expect(warning).toBeNull();
    expect(cells).toHaveLength(2);
    expect(cells[0]?.events).toEqual([a, b]);
    expect(cells[1]?.events).toEqual([c]);
    expect(cells[0]?.isContinuation).toBe(false);
    expect(cells[1]?.isContinuation).toBe(false);
    expect(cells[1]?.originBeatIndex).toBeNull();
  });

  it('6/8 with divisions 2: an off-beat event crossing the beat boundary marks a continuation', () => {
    // Events of 2 and 4 ticks: the second starts at tick 2 (cell 0) and runs to tick 6.
    const a = n(2);
    const b = n(4);
    const { cells, warning } = buildBeatGrid([a, b], T68, 2);
    expect(warning).toBeNull();
    expect(cells[0]?.events).toEqual([a, b]);
    expect(cells[1]?.events).toHaveLength(0);
    expect(cells[1]?.isContinuation).toBe(true);
    expect(cells[1]?.originBeatIndex).toBe(0);
  });

  it('compound 3/8 has a single beat cell holding every event', () => {
    const a = n(1);
    const b = n(1);
    const c = n(1);
    const { cells, warning } = buildBeatGrid([a, b, c], { beats: 3, beatType: 8 }, 2);
    expect(warning).toBeNull();
    expect(cells).toHaveLength(1);
    expect(cells[0]?.events).toEqual([a, b, c]);
    expect(cells[0]?.isContinuation).toBe(false);
  });

  it('handles large divisions exactly', () => {
    const { cells, warning } = buildBeatGrid([n(960), n(960), n(1920)], T44, 960);
    expect(warning).toBeNull();
    expect(cells.map((c) => c.events.length)).toEqual([1, 1, 1, 0]);
    expect(cells[3]?.originBeatIndex).toBe(2);
  });
});

describe('flags', () => {
  it('sets isRest only on cells that hold only rests', () => {
    const { cells } = buildBeatGrid([r(1), n(1), r(1), r(1)], T44, 1);
    expect(cells.map((c) => c.isRest)).toEqual([true, false, true, true]);
  });

  it('a cell mixing a rest and a note is not a rest cell', () => {
    const { cells } = buildBeatGrid([r(1), n(1), n(2)], T44, 2);
    expect(cells[0]?.events).toHaveLength(2);
    expect(cells[0]?.isRest).toBe(false);
  });

  it('continuation cells are not rest cells', () => {
    const { cells } = buildBeatGrid([r(4)], T44, 1);
    expect(cells[0]?.isRest).toBe(true);
    expect(cells[1]?.isRest).toBe(false);
    expect(cells[1]?.isContinuation).toBe(true);
  });

  it('sets isTieContinuation on cells with a tieStop note', () => {
    const { cells } = buildBeatGrid([n(1, { tieStart: true }), n(1, { tieStop: true }), n(1), n(1)], T44, 1);
    expect(cells.map((c) => c.isTieContinuation)).toEqual([false, true, false, false]);
  });
});

describe('invalid time signatures', () => {
  it('rejects beats below 1', () => {
    expect(() => buildBeatGrid([], { beats: 0, beatType: 4 }, 1)).toThrow(InvalidTimeSignatureError);
  });

  it('rejects non-integer or NaN beats', () => {
    expect(() => buildBeatGrid([], { beats: 2.5, beatType: 4 }, 1)).toThrow(InvalidTimeSignatureError);
    expect(() => buildBeatGrid([], { beats: Number.NaN, beatType: 4 }, 1)).toThrow(InvalidTimeSignatureError);
  });

  it('rejects a beat type that is not a power of two in 1..64', () => {
    expect(() => buildBeatGrid([], { beats: 4, beatType: 3 }, 1)).toThrow(InvalidTimeSignatureError);
    expect(caught(() => buildBeatGrid([], { beats: 4, beatType: 128 }, 1))).toMatchObject({ code: 'TIME_SIG_INVALID' });
    expect(() => buildBeatGrid([], { beats: 4, beatType: 0 }, 1)).toThrow(InvalidTimeSignatureError);
  });

  it('rejects non-positive divisions with SCORE_BUILD_ERROR', () => {
    expect(caught(() => buildBeatGrid([], T44, 0))).toMatchObject({ code: 'SCORE_BUILD_ERROR' });
  });
});
